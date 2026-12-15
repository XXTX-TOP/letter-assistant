"""Two real Tailscale clients in a disposable, disconnected test LAN on GitHub."""
from contextlib import ExitStack
from pathlib import Path
import ipaddress
import json
import os
import runpy
import subprocess
import sys
import time

room = runpy.run_path(str(Path(__file__).with_name("peer-room-live.py")))
Desktop, converge, join, ip = (room[key] for key in ("Desktop", "converge", "join", "ip"))
CONTROL = "http://192.168.74.3:18371"


def isolated(ns, home, *, tunnel=False, operator=False):
    # No public network, auth token, user state, DNS setup, or runner sockets.
    cmd = ["sudo", "-n", "ip", "netns", "exec", ns, "setpriv"]
    if not operator:
        cmd += ["--reuid", str(os.getuid()), "--regid", str(os.getgid()), "--clear-groups"]
    if tunnel:
        cmd += ["--bounding-set=-all,+net_admin", "--inh-caps=+net_admin", "--ambient-caps=+net_admin"]
    elif operator:
        cmd += ["--bounding-set=-all,+dac_override"]
    else:
        cmd += ["--bounding-set=-all"]
    return cmd + ["--no-new-privs", "env", "-i", "PATH=/usr/sbin:/usr/bin:/sbin:/bin",
                  "HOME=" + str(home), "TMPDIR=" + str(home), "TS_LOGS_DIR=" + str(home),
                  "TS_ASSUME_NETWORK_UP_FOR_TEST=1", "TS_DISABLE_PORTMAPPER=1",
                  "TS_NETCHECK_GENERATE_204_URL=" + CONTROL + "/generate_204"]


def start(stack, ns, work, *, tunnel=False):
    folder = work / ns
    folder.mkdir(mode=0o700)
    command = isolated(ns, folder, tunnel=tunnel)
    if tunnel:
        command += ["TS_PARENT_DEATH_FD=3", "sh", "-c", 'exec "$@" 3<&0', "daemon", str(work / "tailscaled"), "--socket=" + str(folder / "ts.sock"),
                    "--tun=tailscale0", "--state=mem:", "--statedir=" + str(folder),
                    "--no-logs-no-support"]
    else:
        command += ["LETTER_TEST_NET=disposable", str(work / "fixture"),
                    "-test.run=^TestIsolatedTailnet$", "-test.timeout=185s"]
    process = subprocess.Popen(command, cwd=folder, stdin=subprocess.PIPE,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def stop():
        # The fixture and each client observe their own lifetime pipe. No
        # process enumeration is needed, including abnormal test exits.
        process.stdin.close()
        process.wait(timeout=12)

    stack.callback(stop)
    return process


def cli(ns, work, *args, timeout=18):
    folder = work / ns
    command = isolated(ns, folder, operator=True) + [str(work / "tailscale"),
                "--socket=" + str(folder / "ts.sock"), *args]
    result = subprocess.run(command, cwd=folder, text=True, capture_output=True, timeout=timeout)
    if args[0] == "netcheck":
        markers = ("UDP test failure", "operation not permitted", "unreachable", "sent to",
                   "received STUN", "HTTP-only", "UDP is blocked", "no IPv4")
        print("Network test stages", [m for m in markers if m in result.stderr])
    if result.returncode:
        # Report a bounded category. Do not print client logs or enrollment material.
        detail = next((s for s in ("access denied", "permission denied", "failed to connect",
                       "timed out", "connection refused", "not running", "not found",
                       "unknown flag") if s in (result.stderr + result.stdout).lower()), "client failed")
        raise RuntimeError(f"isolated Tailscale {args[0]}: {detail} ({result.returncode})")
    return result.stdout.strip()


def await_path(ns, work, peer_ip, *, relay, external="192.168.74."):
    observed = set()
    limit = time.monotonic() + 35
    while time.monotonic() < limit:
        try:
            pong = cli(ns, work, "ping", "--c=1", "--until-direct=false", "--timeout=2s", peer_ip)
            observed.add("relay" if " via DERP(" in pong else "other endpoint")
            if (" via DERP(test) " if relay else " via " + external) in pong:
                print("Tailscale path confirmed:", "isolated test DERP" if relay else "direct UDP")
                return
        except RuntimeError:
            observed.add("no pong")
        time.sleep(.6)
    raise RuntimeError(f"Tailscale did not establish the requested test path, observed {sorted(observed)}")


def isolate(switch, enabled):
    for n in (1, 2):
        subprocess.run(["sudo", "-n", "ip", "netns", "exec", switch, "bridge", "link",
                        "set", "dev", f"port{n}", "isolated", "on" if enabled else "off"], check=True)


def enroll(tail, work, clients, coordinator):
    ctrl = start(tail, coordinator, work)
    services = [start(tail, ns, work, tunnel=True) for ns in clients]
    for ns, service in zip(clients, services):
        for _ in range(100):
            if ctrl.poll() is not None or service.poll() is not None:
                raise RuntimeError("the disposable client or test fixture failed to start")
            if (work / ns / "ts.sock").exists():
                break
            time.sleep(.1)
        cli(ns, work, "up", "--login-server=" + CONTROL, "--hostname=" + ns,
            "--accept-dns=false", "--accept-routes=false", "--netfilter-mode=off", "--timeout=12s")
    peer_ip = cli(clients[0], work, "ip", "-4")
    assert ipaddress.ip_address(peer_ip) in ipaddress.ip_network("100.64.0.0/10")
    return peer_ip


def behind_router(stack, router, n):
    # Only the inner client has a default route, ending at its closed router.
    # The simulated WAN, both routers and the coordinator have no uplink.
    ns = router + "edge"
    ip("netns", "add", ns)
    stack.callback(ip, "netns", "del", ns)
    ip("-n", router, "link", "set", "lo", "up")
    ip("-n", router, "link", "add", "inside", "type", "veth", "peer", "name", "desk")
    ip("-n", router, "link", "set", "desk", "netns", ns)
    ip("-n", router, "addr", "add", f"192.168.{n}.1/24", "dev", "inside")
    ip("-n", router, "link", "set", "inside", "up")
    ip("-n", ns, "addr", "add", f"192.168.{n}.2/24", "dev", "desk")
    ip("-n", ns, "link", "set", "desk", "up")
    ip("-n", ns, "link", "set", "lo", "up")
    ip("-n", ns, "route", "add", "default", "via", f"192.168.{n}.1")
    ip("netns", "exec", router, "sysctl", "-qw", "net.ipv4.ip_forward=1")
    ip("netns", "exec", router, "iptables", "-t", "nat", "-A", "POSTROUTING",
       "-o", "lan0", "-s", f"192.168.{n}.2/32", "-d", "192.168.74.0/24", "-j", "MASQUERADE")
    # Model a home router that silently discards unsolicited incoming UDP
    # addressed to the router itself. Forwarded connections still need a
    # valid dynamic NAT mapping on each side. No port forwarding is set.
    ip("netns", "exec", router, "iptables", "-A", "INPUT", "-i", "lan0", "-p", "udp", "-j", "DROP")
    return ns


def check_stun(ns, work, router, control):
    expected = f"192.168.74.{router}:"
    port = int((work / control / "stun-port").read_text())
    assert 1 <= port <= 65535
    command = isolated(ns, work / ns) + [
        "LETTER_TEST_NET=disposable", f"LETTER_TEST_PORT={port}", "LETTER_TEST_ADDRESS=" + expected[:-1],
        str(work / "fixture"), "-test.run=^TestMappedAddress$", "-test.timeout=8s"]
    probe = subprocess.run(command, cwd=work / ns, text=True, capture_output=True, timeout=10)
    if probe.returncode:
        stage = next((s for s in ("unreachable", "cannot send", "no response", "did not translate")
                      if s in probe.stdout), "fixture failure")
        raise RuntimeError(f"Isolated router {router} UDP: {stage}")
    print("Translated endpoint independently verified for private router", router)
    report = json.loads(cli(ns, work, "netcheck", "--verbose", "--format=json"))
    print("Netcheck can send IPv4", bool(report.get("IPv4CanSend")))
    mapped = str(report.get("GlobalV4", "")).startswith(expected)
    print("Isolated network check", router, "UDP reply", bool(report.get("UDP")),
          "STUN observed the intended router", mapped)
    # Strip names, keys and addresses from all diagnostics.
    status = json.loads(cli(ns, work, "status", "--json"))
    addresses = status.get("Self", {}).get("Addrs") or []
    print("Client has advertised the translated endpoint", any(a.startswith(expected) for a in addresses))
    assert mapped and report.get("UDP"), "no translated endpoint seen by test STUN"


def exercise_nat(stack, work):
    switch, (left, right, control) = room["network"](stack)
    clients = [behind_router(stack, left, 21), behind_router(stack, right, 42)]
    ip("-n", control, "link", "set", "lo", "up")
    for ns in [switch, left, right, control]:
        assert not subprocess.check_output(["sudo", "-n", "ip", "-n", ns, "route", "show", "default"])
    with ExitStack() as tail:
        peer = enroll(tail, work, clients, control)
        for i, ns in enumerate(clients, 1):
            check_stun(ns, work, i, control)
        # Only the two translated (outside) addresses are mutually routable.
        # A direct ping to the peer must name the translated router endpoint.
        await_path(clients[1], work, peer, relay=False, external="192.168.74.1:")
        seed = dict(version=1, subject="跨网复核", body="隔离样稿", to="测试组", date="2026-01-03")
        host = Desktop(tail, work, clients[0], "NatOwner", seed, overlay=True)
        guest = Desktop(tail, work, clients[1], "NatGuest", overlay=True)
        host.wait("NAT room ready", lambda: host.state.get("phase") == "host")
        join(host, guest, direct=True)
        converge([host, guest], seed, 1)
        final = room["pair_changes"](host, guest)
        await_path(clients[1], work, peer, relay=False, external="192.168.74.1:")
        print("Two private subnets behind distinct synthetic NATs used a verified direct Tailscale path.")
        # Prevent the direct path on the disposable switch while keeping the
        # test relay reachable. The document and participant IDs must stay put.
        isolate(switch, True)
        await_path(clients[1], work, peer, relay=True)
        host.edit(to="中继联测组")
        final = final | dict(to="中继联测组")
        converge([host, guest], final, 6)
        await_path(clients[1], work, peer, relay=True)
        print("Disabling direct forwarding switched the same document to the test relay.")
        host.stop()
        guest.ended(final)
        guest.stop()


def exercise(stack, work):
    switch, clients = room["network"](stack)
    for ns in clients:
        ip("-n", ns, "link", "set", "lo", "up")
        assert not subprocess.check_output(["sudo", "-n", "ip", "-n", ns, "route", "show", "default"])
    # Both endpoints can reach the in-memory control fixture. The switch
    # does not forward traffic between them until isolation is lifted.
    isolate(switch, True)
    seed = dict(version=1, subject="测试文稿", body="仅供合成联测", to="测试组", date="2026-01-02")
    with ExitStack() as tail:
        peer_ip = enroll(tail, work, clients[:2], clients[2])
        await_path(clients[1], work, peer_ip, relay=True)
        host = Desktop(tail, work, clients[0], "Owner", seed, overlay=True)
        guest = Desktop(tail, work, clients[1], "Member", overlay=True)
        host.wait("overlay ready", lambda: host.state.get("phase") == "host")
        assert host.state["overlay"]
        join(host, guest, direct=True)
        converge([host, guest], seed, 1)
        final = room["pair_changes"](host, guest)
        await_path(clients[1], work, peer_ip, relay=True)
        print("Application TLS, two-sided approval, merge and conflict resolution used Tailscale relay.")
        isolate(switch, False)
        await_path(clients[1], work, peer_ip, relay=False)
        guest.edit(to="直连复核")
        final = final | dict(to="直连复核")
        converge([host, guest], final, 6)
        print("The same room remained writable after Tailscale changed from relay to direct.")
        prior_code = host.state["invite"]
        identities = [p.state["self"]["id"] for p in (host, guest)]
        host.stop()
        guest.ended(final)
        guest.stop()
    # No daemon, relay or control fixture remains. Reuse both application
    # identities and the same LAN without opting in to an overlay.
    for ns in clients[:2]:
        devices = subprocess.check_output(["sudo", "-n", "ip", "-n", ns, "-br", "link"])
        assert b"tailscale0" not in devices
    # The editor supplies the last confirmed draft, not the original seed.
    # Network selection and consent must not carry over with the identities.
    local = Desktop(stack, work, clients[0], "Owner", final)
    other = Desktop(stack, work, clients[1], "Member")
    local.wait("LAN ready", lambda: local.state.get("phase") == "host")
    other.wait("LAN browse", lambda: other.state.get("phase") == "browse")
    assert not local.state["overlay"] and not other.state["overlay"]
    assert [p.state["self"]["id"] for p in (local, other)] == identities
    assert prior_code and local.state["invite"] and local.state["invite"] != prior_code
    room["rejected"](other, prior_code, "这是跨网邀请")
    assert other.doc is None and not other.state["rev"] and not other.state["pending"]
    join(local, other)
    converge([local, other], final, 1)
    other.edit(subject="同网继续复核")
    continued = final | dict(subject="同网继续复核")
    converge([local, other], continued, 2)
    local.stop()
    other.ended(continued)
    other.stop()
    print("Same identities re-approved the latest draft on a fresh LAN room and continued editing.")


if __name__ == "__main__":
    if (os.getenv("GITHUB_ACTIONS"), os.getenv("RUNNER_ENVIRONMENT"), os.getenv("RUNNER_OS")) != (
        "true", "github-hosted", "Linux"
    ) or os.getuid() == 0 or not __debug__:
        sys.exit("Requires a non-root GitHub-hosted Linux runner with assertions enabled")
    for check in (exercise, exercise_nat):
        with ExitStack() as stack:
            check(stack, Path(sys.argv[1]).resolve())
