"""Production LetterPeer children on disposable LANs without an uplink."""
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
    def __init__(self, stack, work, ns, name, draft=None, *, display=None):
        self.name = display or name
        self.history = None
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
            self.send("host", name=self.name, draft=draft)
        else:
            self.send("browse", name=self.name)

    def cleanup(self):
        self.proc.stdin.close()
        self.proc.wait(timeout=5)

    def read(self):
        for line in self.proc.stdout:
            self.events.put(line)
        self.events.put(None)

    def send(self, cmd, **data):
        print(json.dumps(dict(cmd=cmd, **data)), file=self.proc.stdin, flush=True)

    def wait(self, description, condition, timeout=12, *, expected_conflict=None):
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
                if msg["conflicts"]:
                    assert msg["conflicts"] == [expected_conflict]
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


def join(host, guest):
    guest.wait("multicast", lambda: guest.state.get("rooms"))
    room, = guest.state["rooms"]
    assert room["code"] == host.state["room"]
    guest.send("join", key=room["key"])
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
