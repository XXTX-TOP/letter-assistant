"""Three production LetterPeer children on a disposable LAN without an uplink."""
import json
import os
import queue
import secrets
import subprocess
import sys
import threading
import time
from contextlib import ExitStack
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


def ip(*args):
    subprocess.run(["sudo", "-n", "ip", *args], check=True)


def network(stack):
    prefix = "letter-" + secrets.token_hex(4)
    switch, *clients = [prefix + str(i) for i in range(4)]
    for ns in [switch, *clients]:
        ip("netns", "add", ns)
        stack.callback(ip, "netns", "del", ns)
    # Even the bridge and both ends of every veth are created off the runner LAN.
    ip("-n", switch, "link", "add", "br0", "type", "bridge", "mcast_snooping", "0")
    ip("-n", switch, "link", "set", "br0", "up")
    for i, ns in enumerate(clients, 1):
        port = f"port{i}"
        ip("-n", switch, "link", "add", port, "type", "veth", "peer", "name", "lan0")
        ip("-n", switch, "link", "set", "lan0", "netns", ns)
        ip("-n", switch, "link", "set", port, "master", "br0")
        ip("-n", switch, "link", "set", port, "up")
        ip("-n", ns, "addr", "add", f"192.168.74.{i}/24", "dev", "lan0")
        ip("-n", ns, "link", "set", "lan0", "up")
        ip("-n", ns, "route", "add", "224.0.0.0/4", "dev", "lan0")
    return switch, clients


class Desktop:
    def __init__(self, stack, work, ns, name, draft=None):
        self.name = name
        self.doc = draft
        self.seen = ""
        self.serial = 0
        self.state = {}
        self.authorized = draft is not None
        self.closed = False
        self.events = queue.Queue()
        self.proc = subprocess.Popen([
            "sudo", "-n", "ip", "netns", "exec", ns, "setpriv",
            "--reuid", str(os.getuid()), "--regid", str(os.getgid()), "--clear-groups",
            "--no-new-privs", str(work / "LetterPeer"), "--storage",
            str(work / name / "Peers.noindex"),
        ], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
        stack.callback(self.cleanup)
        threading.Thread(target=self.read, daemon=True).start()
        if draft:
            self.send("host", name=name, draft=draft)
        else:
            self.send("browse", name=name)

    def cleanup(self):
        self.proc.stdin.close()
        self.proc.wait(timeout=5)

    def read(self):
        for line in self.proc.stdout:
            self.events.put(line)
        self.events.put(None)

    def send(self, cmd, **data):
        print(json.dumps(dict(cmd=cmd, **data)), file=self.proc.stdin, flush=True)

    def wait(self, description, condition, timeout=12):
        deadline = time.monotonic() + timeout
        while not condition():
            try:
                line = self.events.get(timeout=max(0, deadline - time.monotonic()))
            except queue.Empty:
                state = {k: self.state.get(k) for k in ("phase", "rev", "dirty", "serial")}
                raise TimeoutError(f"{self.name}: {description}, last status {state}") from None
            if line is None:
                raise RuntimeError(f"{self.name} exited during {description}")
            msg = json.loads(line)
            event = msg["event"]
            if event == "error":
                raise RuntimeError(f"{self.name}: {msg['message']}")
            if not self.authorized and event in ("draft", "change", "chunk"):
                raise AssertionError("content before mutual confirmation")
            if event == "status":
                self.state = msg
                assert not msg["conflicts"]
            elif event == "draft" and msg["serial"] == self.serial:
                self.doc, self.seen = msg["draft"], msg["seen"]
                self.send("seen", seen=self.seen, serial=self.serial)
            elif event == "closed":
                self.closed = True
                assert condition(), f"{self.name} closed during {description}"

    def edit(self, **changes):
        self.doc = self.doc | changes
        self.serial += 1
        self.send("edit", draft=self.doc, serial=self.serial, seen=self.seen)

    def stop(self):
        self.send("stop")
        self.wait("closed", lambda: self.closed)
        assert self.proc.wait(timeout=5) == 0


def join(host, guest):
    guest.wait("multicast", lambda: guest.state.get("rooms"))
    room, = guest.state["rooms"]
    assert room["code"] == host.state["room"]
    guest.send("join", key=room["key"])
    host.wait("host challenge", lambda: any(p["peer"]["name"] == guest.name for p in host.state["pending"]))
    guest.wait("guest challenge", lambda: guest.state["pending"])
    h, = host.state["pending"]
    g, = guest.state["pending"]
    for challenge, participant in ((h, guest), (g, host)):
        for field in ("name", "id", "host"):
            assert challenge["peer"].get(field) == participant.state["self"].get(field)
    assert h["code"] and h["code"] == g["code"]
    guest.send("confirm", key=g["key"], code=g["code"])
    guest.wait("one-sided approval", lambda: guest.state["phase"] == "waiting")
    assert guest.doc is None and guest.state["rev"] == 0
    guest.authorized = True
    host.send("confirm", key=h["key"], code=h["code"])
    guest.wait("initial snapshot", lambda: guest.doc == host.doc and guest.state["phase"] == "online")


def converge(peers, expected, rev):
    ids = {p.state["self"]["id"] for p in peers}
    assert len(ids) == len(peers)
    def check_peer(p):
        p.wait(f"convergence at r{rev}", lambda: (
            p.state["rev"] == rev and p.doc == expected and not p.state["dirty"]
            and p.state["serial"] == p.serial and not p.state["pending"]
            and {person["id"] for person in p.state["people"]} == ids
            and all(person["applied"] == rev for person in p.state["people"])
            and p.state["phase"] == ("host" if p is peers[0] else "online")
        ))
    # Every child needs its own editor to acknowledge views before the
    # host can announce that all replicas reached this revision.
    with ThreadPoolExecutor(max_workers=len(peers)) as editors:
        list(editors.map(check_peer, peers))
    print(f"{len(peers)} peers agree on membership, editor receipts and complete text at r{rev}")


def exercise(stack, work):
    switch, clients = network(stack)
    seed = dict(version=1, subject="合成测试", body="初稿", to="测试组", date="2026-01-02")
    host = Desktop(stack, work, clients[0], "Host", seed)
    a = Desktop(stack, work, clients[1], "Alice")
    b = Desktop(stack, work, clients[2], "Bob")
    peers = [host, a, b]
    host.wait("hosting", lambda: host.state.get("phase") == "host")
    for guest in (a, b):
        join(host, guest)
    converge(peers, seed, 1)

    # Both editors use the same acknowledged snapshot, without reading each other's edits.
    a.edit(subject="联合复核")
    b.edit(body="已复核 🌲")
    merged = seed | dict(subject="联合复核", body="已复核 🌲")
    converge(peers, merged, 3)

    print("Partitioning Bob until production heartbeat expires")
    ip("-n", switch, "link", "set", "port3", "down")
    b.wait("disconnected", lambda: b.state["phase"] == "offline", timeout=40)
    host.wait("partition", lambda: len(host.state["people"]) == 2, timeout=35)
    b.edit(body="已复核 🌲，离线补记")
    b.wait("offline draft", lambda: b.state["dirty"] and b.state["serial"] == b.serial)
    host.edit(to="联测组")
    online = merged | dict(to="联测组")
    converge([host, a], online, 4)
    ip("-n", switch, "link", "set", "port3", "up")
    final = online | dict(body="已复核 🌲，离线补记")
    converge(peers, final, 5)

    b.stop()
    converge([host, a], final, 5)
    host.stop()
    a.wait("host ended", lambda: a.state["phase"] == "ended")
    assert a.doc == final
    # The production guest emits a user-facing notice immediately after ended.
    notice = json.loads(a.events.get(timeout=3))
    assert notice["event"] == "error" and "已结束共享" in notice["message"]
    a.stop()
    print("Guest departure and host termination preserved the final draft")


if __name__ == "__main__":
    if (os.getenv("GITHUB_ACTIONS"), os.getenv("RUNNER_ENVIRONMENT"), os.getenv("RUNNER_OS")) != (
        "true", "github-hosted", "Linux"
    ) or os.getuid() == 0 or not __debug__:
        sys.exit("Requires a non-root GitHub-hosted Linux runner with assertions enabled")
    with ExitStack() as stack:
        exercise(stack, Path(sys.argv[1]).resolve())
