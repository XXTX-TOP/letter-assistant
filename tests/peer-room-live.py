"""Production LetterPeer children on disposable LANs without an uplink."""
import base64
import hashlib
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


def network(stack, count=3):
    prefix = "letter-" + secrets.token_hex(4)
    switch, *clients = [prefix + str(i) for i in range(count + 1)]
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
    def __init__(self, stack, work, ns, name, draft=None, *, display=None, overlay=None, internet=False):
        assert not (internet and overlay is not None)
        self.internet = internet
        self.overlay = bool(overlay)
        self.name = display or name
        self.history = None
        self.last_error = None
        self.doc = draft
        self.seen = ""
        self.serial = 0
        self.state = {}
        self.authorized = draft is not None
        self.closed = False
        self.events = queue.Queue()
        self.storage = work / name / "Peers.noindex"
        self.proc = subprocess.Popen([
            "sudo", "-n", "ip", "netns", "exec", ns, "setpriv",
            "--reuid", str(os.getuid()), "--regid", str(os.getgid()), "--clear-groups",
            "--no-new-privs", str(work / "LetterPeer"), "--storage",
            str(self.storage),
        ], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8")
        stack.callback(self.cleanup)
        threading.Thread(target=self.read, daemon=True).start()
        # Omit the option on the default path, as both real desktop clients do.
        options = {} if overlay is None else {"overlay": overlay}
        if internet:
            options = {"internet": True, "directName": self.name}
        else:
            options["name"] = self.name
        if draft:
            self.send("host", draft=draft, **options)
        else:
            self.send("browse", **options)

    def cleanup(self):
        self.proc.stdin.close()
        self.proc.wait(timeout=5)
        # Never echo a captured diagnostic or a draft into runner logs.
        assert not self.proc.stderr.read(), "peer wrote unexpected diagnostic output"
        assert [item.name for item in self.storage.iterdir()] == ["identity-v1"], "unexpected room file"

    def read(self):
        for line in self.proc.stdout:
            self.events.put(line)
        self.events.put(None)

    def send(self, cmd, **data):
        print(json.dumps(dict(cmd=cmd, **data)), file=self.proc.stdin, flush=True)

    def wait(self, description, condition, timeout=12, *, expected_conflict=None, expected_error=None):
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
                if not expected_error or expected_error not in msg["message"]:
                    raise RuntimeError(f"{self.name}: unexpected response during {description}")
                self.last_error = expected_error
            if not self.authorized and (event in ("draft", "change", "chunk") or msg.get("entries")
                                        or any(k in msg for k in ("draft", "entry", "bytes", "subject", "body"))):
                raise AssertionError("content before mutual confirmation")
            if event == "status":
                assert msg["overlay"] is self.overlay, "network scope changed during the session"
                assert msg.get("internet", False) is self.internet, "network scope changed during the session"
                if self.internet:
                    assert not msg.get("rooms") and not msg.get("invite") and msg.get("inviteOnly")
                    if msg.get("exchangeCode"):
                        assert msg.get("exchange") in ("offer", "reply")
                        assert msg["exchangeCode"].startswith("LA3-" if msg["mode"]=="host" else "LR3-")
                else:
                    assert not msg.get("exchangeCode") and not msg.get("exchange")
                if not self.authorized and self.doc is None:
                    assert not (msg["rev"] or msg["kind"] or msg["conflicts"]), "document metadata before consent"
                self.state = msg
                if msg["mode"] != "host":
                    assert not msg.get("invite")
                if msg.get("overlay"):
                    assert not msg["rooms"]
                if msg["conflicts"]:
                    # During another edit, an older comparison can still be queued.
                    allowed = expected_conflict if isinstance(expected_conflict, tuple) else (expected_conflict,)
                    assert len(msg["conflicts"]) == 1 and msg["conflicts"][0] in allowed
                    assert msg["self"]["applied"] == 0
            elif event == "history":
                self.history = msg["entries"]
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

    def ended(self, expected):
        self.wait("sharing ended", lambda: self.state["phase"] == "ended")
        assert self.doc == expected
        notice = json.loads(self.events.get(timeout=3))
        assert notice["event"] == "error" and "已结束共享" in notice["message"]
        self.authorized = False


def join(host, guest, *, direct=False, refuse=False):
    if direct:
        guest.wait("ready for invitation", lambda: guest.state.get("phase") == "browse")
        assert not guest.state["rooms"]
        assert host.state["invite"].startswith("LA2-")
        guest.send("direct", code=host.state["invite"])
    else:
        guest.wait("multicast", lambda: guest.state.get("rooms"))
        room, = guest.state["rooms"]
        assert room["code"] == host.state["room"]
        guest.send("join", key=room["key"])
    authorize(host, guest, refuse=refuse)


def authorize(host, guest, *, refuse=False):
    host.wait("host challenge", lambda: any(p["peer"]["id"] == guest.state["self"]["id"] for p in host.state["pending"]))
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
    # Drain the guest pipe up to this command before granting host consent.
    guest.history = None
    guest.send("history")
    guest.wait("private history", lambda: guest.history is not None)
    assert guest.history == [] and guest.state["phase"] == "waiting"
    if refuse:
        host.send("deny", key=h["key"])
        host.wait("refusal", lambda: not host.state["pending"])
        guest.wait("not admitted", lambda: guest.state["phase"] == "browse" and guest.last_error == "未完成双方确认",
                   expected_error="未完成双方确认")
        assert guest.doc is None and guest.state["rev"] == 0
        return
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


def rejected(peer, code, message):
    peer.last_error = None
    peer.send("direct", code=code)
    peer.wait("invitation rejected", lambda: peer.last_error == message, expected_error=message)


def different_session(code):
    raw = bytearray(base64.urlsafe_b64decode(code[4:] + "=="))
    raw[1] ^= 1
    raw[-4:] = hashlib.sha256(raw[:-4]).digest()[:4]
    return "LA2-" + base64.urlsafe_b64encode(raw).decode().strip("=")


def pair_changes(host, guest):
    baseline = host.state["rev"]
    host.edit(subject="联测标题")
    guest.edit(body="联测正文")
    merged = host.doc | dict(body="联测正文")
    converge([host, guest], merged, baseline + 2)

    host.edit(body="甲的意见")
    host.wait("host edit", lambda: host.state["rev"] == baseline + 3)
    guest.edit(body="乙的意见")
    conflict = dict(field="正文", local="乙的意见", remote="甲的意见")
    guest.wait("conflict", lambda: guest.state["conflicts"], expected_conflict=conflict)
    previous = guest.state["choiceKey"]
    revised = conflict | {"local": "乙的补充意见"}
    guest.edit(body=revised["local"])
    guest.wait("updated conflict", lambda: (guest.state["serial"] == guest.serial
               and guest.state["conflicts"] == [revised]), expected_conflict=(conflict, revised))
    current = guest.state["choiceKey"]
    assert previous and current and previous != current
    guest.last_error = None
    guest.send("resolve", key=previous, choice="remote")
    guest.wait("outdated decision", lambda: guest.last_error == "冲突已发生变化",
               expected_conflict=revised, expected_error="冲突已发生变化")
    # Ask for the resulting state instead of rechecking the cached pre-error view.
    guest.state = {}
    guest.send("status")
    guest.wait("conflict still pending", lambda: bool(guest.state), expected_conflict=revised)
    assert guest.state["rev"] == baseline + 3 and guest.state["conflicts"] == [revised]
    assert guest.doc["body"] == revised["local"] and guest.state["choiceKey"] == current
    guest.send("resolve", key=current, choice="local")
    guest.wait("resolved", lambda: not guest.state["conflicts"], expected_conflict=revised)
    final = merged | dict(body=revised["local"])
    converge([host, guest], final, baseline + 4)
    print("Independent fields merged. A stale conflict decision was rejected before resolving the latest text.")
    return final


def unavailable_overlay(stack, work, clients, seed):
    # A usable physical LAN must not silently take over a cross-network request.
    for ns, name, draft in zip(clients, ("NoTunnelOwner", "NoTunnelGuest"), (seed, None), strict=True):
        peer = Desktop(stack, work, ns, name, draft, overlay=True)
        peer.wait("missing tunnel", lambda: peer.closed, expected_error="未找到已连接的 Tailscale")
        assert peer.last_error and not peer.state and peer.proc.wait(timeout=5) == 0
    # Now lose the virtual interface during a running session, leaving lan0
    # intact. This dummy exists only in the test host's isolated namespace.
    ns = clients[0]
    ip("-n", ns, "link", "add", "tailscale0", "type", "dummy")
    ip("-n", ns, "addr", "add", "100.73.0.1/32", "dev", "tailscale0")
    ip("-n", ns, "link", "set", "tailscale0", "up")
    owner = Desktop(stack, work, ns, "LostTunnel", seed, overlay=True)
    owner.wait("overlay ready", lambda: owner.state.get("phase") == "host")
    assert owner.state["invite"]
    ip("-n", ns, "link", "del", "tailscale0")
    owner.send("refresh")
    owner.wait("overlay gone", lambda: owner.state["phase"] == "offline" and owner.last_error,
               expected_error="未找到已连接的 Tailscale")
    assert not owner.state["invite"] and owner.state["self"]["applied"] == 0
    assert owner.doc == seed and owner.state["rev"] == 1
    owner.stop()
    print("Missing and disconnected overlays never offered a LAN room.")


def check_scopes(stack, work, clients, host, guest, seed):
    # The clients have both an ordinary LAN and a synthetic overlay. Omitting
    # overlay keeps the room local, even while another room uses the tunnel.
    local = Desktop(stack, work, clients[0], "ParallelLocalOwner", seed)
    other = Desktop(stack, work, clients[1], "ParallelLocalGuest")
    local.wait("parallel LAN ready", lambda: local.state.get("phase") == "host")
    other.wait("parallel LAN browse", lambda: other.state.get("phase") == "browse")
    rejected(other, host.state["invite"], "这是跨网邀请")
    rejected(guest, local.state["invite"], "这是局域网邀请")
    for p in (other, guest):
        assert p.doc is None and not p.state["pending"] and p.state["phase"] == "browse"
    join(local, other, direct=True)
    converge([local, other], seed, 1)
    local.stop()
    other.ended(seed)
    other.stop()
    print("Parallel LAN and overlay rooms rejected each other's invitations. Default LAN remained usable.")


def exercise_direct(stack, work, overlay):
    switch, clients = network(stack)
    suffix = "Overlay" if overlay else "LAN"
    for i, ns in enumerate(clients, 1):
        ip("-n", ns, "link", "set", "lan0", "multicast", "off")
        if overlay:
            ip("-n", ns, "link", "add", "tailscale0", "type", "dummy")
            ip("-n", ns, "link", "set", "tailscale0", "up")
            ip("-n", ns, "addr", "add", f"100.73.0.{i}/32", "dev", "tailscale0")
            for j in range(1, len(clients) + 1):
                if i != j:
                    ip("-n", ns, "route", "add", f"100.73.0.{j}/32", "via", f"192.168.74.{j}",
                       "dev", "lan0", "src", f"100.73.0.{i}")
    seed = dict(version=1, subject="演示", body="仅供合成测试", to="测试组", date="2026-01-02")
    if not overlay:
        unavailable_overlay(stack, work, clients[:2], seed)
    host = Desktop(stack, work, clients[0], "Host"+suffix, seed, overlay=overlay)
    guest = Desktop(stack, work, clients[1], "Guest"+suffix, overlay=overlay)
    denied = Desktop(stack, work, clients[2], "Denied"+suffix, overlay=overlay)
    host.wait("ready", lambda: host.state.get("phase") == "host")
    guest.wait("ready", lambda: guest.state.get("phase") == "browse")
    code = host.state["invite"]
    assert bool(host.state["overlay"]) == overlay
    if overlay:
        check_scopes(stack, work, clients, host, guest, seed)
    assert guest.state["inviteOnly"] and host.state["inviteOnly"]
    host.state = {}
    host.send("refresh")
    host.wait("refreshed", lambda: host.state.get("phase") == "host")
    assert host.state["invite"] == code
    rejected(guest, code[:-4], "邀请不完整")
    rejected(guest, different_session(code), "共享设备与邀请不匹配")
    guest.wait("retry", lambda: guest.state.get("phase") == "browse")
    join(host, denied, direct=True, refuse=True)
    denied.stop()
    join(host, guest, direct=True)
    converge([host, guest], seed, 1)
    print("Invitation survived refresh. Corrupted, wrong-session and rejected requests received no document.")
    final = pair_changes(host, guest)
    if overlay:
        ip("-n", switch, "link", "set", "port2", "down")
        guest.wait("offline", lambda: guest.state["phase"] == "offline", timeout=40)
        host.wait("guest offline", lambda: len(host.state["people"]) == 1, timeout=35)
        rejected(guest, different_session(code), "邀请与当前文稿不匹配")
        guest.edit(body="离线补记")
        guest.wait("offline edit", lambda: guest.state["dirty"] and guest.state["serial"] == guest.serial)
        host.edit(to="联测组")
        converge([host], final | dict(to="联测组"), 6)
        ip("-n", switch, "link", "set", "port2", "up")
        final = final | dict(to="联测组", body="离线补记")
        converge([host, guest], final, 7)
        print("Pinned invitation resumed without multicast and retained offline changes (synthetic overlay).")
    host.stop()
    guest.ended(final)
    guest.stop()
    print(f"{suffix} synthetic invitation path passed, no discovery beacons or public route.")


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
    # Reconnect a room chosen via automatic discovery, even when the same
    # LAN later stops carrying multicast. A refresh discards cached beacons.
    ip("-n", clients[2], "link", "set", "lan0", "multicast", "off")
    b.send("refresh")
    ip("-n", switch, "link", "set", "port3", "up")
    final = online | dict(body="已复核 🌲，离线补记")
    converge(peers, final, 5)
    print("A discovered room resumed over its confirmed address after multicast became unavailable.")

    b.stop()
    converge([host, a], final, 5)
    host.stop()
    a.ended(final)
    a.stop()
    print("Guest departure and host termination preserved the final draft")


def exercise_team(stack, work):
    # One author per form field. Two names coincide, just like an office
    # where a display name alone cannot identify who edited a document.
    updates = {
        "subject": ("主题", "初稿", "交接安排"),
        "body": ("正文", "待查", "按清单逐项核对。"),
        "to": ("收文对象", "甲组", "乙组"),
        "seq": ("编号", "002", "003"),
        "date": ("日期", "2026-01-02", "2026-01-03"),
        "closing": ("结语", "请查收", "请回复"),
        "attachment": ("附件说明", "附表", "交接表"),
        "org": ("公司", "示例单位", "测试单位"),
        "branch": ("分公司", "东区", "西区"),
        "agent": ("经办人", "甲", "乙"),
        "receiver": ("收件人", "丙", "丁"),
        "signDate": ("落款日期", "2026-01-02", "2026-01-04"),
    }
    _, clients = network(stack, len(updates))
    seed = dict(version=1, **{k: v[1] for k, v in updates.items()})
    peers = [Desktop(stack, work, ns, f"team{i}", seed if i == 0 else None,
                     display="同名测试" if i in (1, 9) else f"合成组员{i}")
             for i, ns in enumerate(clients)]
    host = peers[0]
    host.wait("hosting", lambda: host.state.get("phase") == "host")
    for p in peers[1:]:
        join(host, p)
    converge(peers, seed, 1)
    owners = {p.state["self"]["id"]: key for p, key in zip(peers, updates, strict=True)}
    focus = {uid: updates[key][0] for uid, key in owners.items()}
    for p, label in zip(peers, focus.values(), strict=True):
        p.send("focus", field=label)
    for p in peers:
        p.wait("all editor fields", lambda: {a["id"]: a.get("field") for a in p.state["people"]} == focus)
    # Submit from a single visible base. No editor consumes other changes
    # until all twelve have sent their own independently modified copies.
    started = time.monotonic()
    for p, (key, (_, _, new)) in zip(peers, updates.items(), strict=True):
        p.edit(**{key: new})
    final = seed | {k: v[2] for k, v in updates.items()}
    converge(peers, final, 13)
    print(f"12 simultaneous edits through all editor receipts in {time.monotonic()-started:.3f}s on the isolated bridge")
    for p in peers:
        p.send("history")
        p.wait("all authors", lambda: p.history is not None)
        assert len(p.history) == 12 and {e["actor"]["id"] for e in p.history} == set(owners)
        for entry in p.history:
            uid = entry["actor"]["id"]
            assert entry["own"] == (uid == p.state["self"]["id"])
            label, old, new = updates[owners[uid]]
            assert entry["changes"] == [dict(name=label, before=old, after=new)]
    # A duplicate display name must never give ownership of the other's change.
    editor = peers[1]
    mine, = (e for e in editor.history if e["own"])
    editor.send("restore", key=mine["token"])
    restored = final | {"body": seed["body"]}
    converge(peers, restored, 14)
    print("All 12 histories have exact before/after values. Undo preserved the namesake's changes.")

    # Let the host commit a replacement while another editor still sees r14.
    # Neither the host nor the slow editor may mark a conflict as delivered.
    host.edit(body="周一核对")
    host.wait("first replacement", lambda: host.state["rev"] == 15)
    editor.edit(body="周二复查")
    expected = dict(field="正文", local="周二复查", remote="周一核对")
    editor.wait("overlap", lambda: editor.state["conflicts"], expected_conflict=expected)
    assert editor.doc["body"] == "周二复查"
    editor.send("resolve", key=editor.state["choiceKey"], choice="local")
    editor.wait("choice accepted", lambda: not editor.state["conflicts"], expected_conflict=expected)
    resolved = restored | {"body": "周二复查"}
    converge(peers, resolved, 16)
    print("Same-field conflict withheld acknowledgement until the editor made a choice.")

    # Removing one of two namesakes must leave the other able to edit.
    removed = peers.pop(9)
    host.send("remove", key=removed.state["self"]["id"])
    removed.ended(resolved)
    converge(peers, resolved, 16)
    editor.edit(closing="请确认时间。")
    converge(peers, resolved | {"closing": "请确认时间。"}, 17)
    removed.stop()
    assert removed.doc == resolved
    print("Only the selected device left. It retained the prior draft but received no later edits.")
    for p in reversed(peers):
        p.stop()


if __name__ == "__main__":
    if (os.getenv("GITHUB_ACTIONS"), os.getenv("RUNNER_ENVIRONMENT"), os.getenv("RUNNER_OS")) != (
        "true", "github-hosted", "Linux"
    ) or os.getuid() == 0 or not __debug__:
        sys.exit("Requires a non-root GitHub-hosted Linux runner with assertions enabled")
    with ExitStack() as stack:
        exercise(stack, Path(sys.argv[1]).resolve())
    with ExitStack() as stack:
        exercise_team(stack, Path(sys.argv[1]).resolve())
    for overlay in (False, True):
        with ExitStack() as stack:
            exercise_direct(stack, Path(sys.argv[1]).resolve(), overlay)
