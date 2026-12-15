"""Hosted-only direct collaboration, behind two NATs with no uplink.

Uses the existing isolated room topology. Only the addresses for STUN and
remote endpoints are replaced for this disposable build. No installed VPN,
external DNS, relay, account, host network changes or customer documents.
"""
import base64
from contextlib import ExitStack
import hashlib
import io
import json
import os
from pathlib import Path
import runpy
import select
import subprocess
import sys
import time
from xml.etree import ElementTree as ET
from zipfile import ZipFile

TESTS = Path(__file__).resolve().parent
nat = runpy.run_path(str(TESTS / "peer-tailnet.py"))
room = nat["room"]
Desktop, converge, ip = (room[k] for k in ("Desktop", "converge", "ip"))

# A build-time overlay is confined to the temporary check. Production has no
# configurable discovery host, private address override or test environment flag.
POLICY = """package direct

import "net/netip"

const discoveryHost = "192.168.74.3"

func publicIP(ip netip.Addr) bool {
    return ip == netip.MustParseAddr("192.168.74.1") ||
           ip == netip.MustParseAddr("192.168.74.2") ||
           ip == netip.MustParseAddr(discoveryHost)
}
"""

# A Binding Success Response containing only the requester's IPv4 mapping.
# Even malformed inputs cannot supply a destination or a relayed payload.
STUN = """
import socket, struct
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.bind(("192.168.74.3", 3478))
print("ready",flush=True)
cookie = bytes.fromhex("2112a442")
while True:
    data, (ip, port) = s.recvfrom(512)
    if ip not in ("192.168.74.1","192.168.74.2") or len(data)<20 or data[:2]!=b"\\x00\\x01" or data[4:8]!=cookie:
        continue
    mapped = struct.pack("!HHHH",32,8,1,port ^ 0x2112) + bytes(x^y for x,y in zip(cookie,socket.inet_aton(ip)))
    s.sendto(struct.pack("!HH",257,len(mapped)) + data[4:20] + mapped, (ip,port))
"""


def build(work):
    folder = TESTS.parent / "collab"
    policy = work / "policy.go"
    policy.write_text(POLICY, encoding="utf-8")
    original = folder / "internal/direct/policy.go"
    config = work / "overlay.json"
    config.write_text(json.dumps({"Replace": {str(original): str(policy)}}), encoding="utf-8")
    subprocess.run(["go", "build", "-trimpath", "-buildvcs=false", "-overlay", str(config),
                    "-o", str(work / "LetterPeer"), "."], cwd=folder, check=True,
                   env=dict(os.environ, GOTOOLCHAIN="local", GOWORK="off", CGO_ENABLED="0", GOPROXY="off"))


def fixture(stack, ns, work):
    # This service is launched only inside the isolated third namespace.
    args = nat["isolated"](ns, work) + [sys.executable, "-I", "-B", "-u", "-c", STUN]
    process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                               stderr=subprocess.DEVNULL, text=True)

    def close():
        if process.poll() is None:
            process.terminate()
        process.wait(timeout=5)

    stack.callback(close)
    if not select.select([process.stdout], [], [], 5)[0] or process.stdout.readline().strip() != "ready":
        raise RuntimeError("Synthetic address service did not start")


def mapping(code, side):
    data = base64.urlsafe_b64decode(code[4:] + "==")
    assert len(data) == 144 and hashlib.sha256(data[:-8]).digest()[:8] == data[-8:]
    assert data[68:72] == bytes([192,168,74,side]), "wrong translated address"
    assert int.from_bytes(data[72:74],"big") >= 1024
    return data


def exchange(host, guest, *, stale_reply=None):
    host.wait("fresh offer", lambda: host.state.get("exchange") == "offer")
    offer = host.state["exchangeCode"]
    mapping(offer, 1)
    if stale_reply:
        room["rejected"](host, stale_reply, "回码与本次邀请不符")
    guest.wait("ready for code", lambda: guest.state.get("phase") in ("browse","offline"))
    guest.send("direct", code=offer)
    guest.wait("return code", lambda: guest.state.get("exchange") == "reply")
    reply = guest.state["exchangeCode"]
    mapped = mapping(reply, 2)
    assert mapped[48:64] == hashlib.sha256(offer.encode()).digest()[:16]
    host.send("direct", code=reply)
    return offer, reply


def reopen(path):
    result = subprocess.run(["node", str(TESTS / "peer-recovery.cjs"), "--reopen"],
                            input=path.read_bytes(), timeout=8,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    return json.loads(result.stdout)


def export(draft, *, excluded_body=None):
    docx = subprocess.run(["node", str(TESTS / "peer-recovery.cjs")], input=json.dumps(draft).encode(),
                          timeout=12, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True).stdout
    with ZipFile(io.BytesIO(docx)) as package:
        assert package.testzip() is None and not any("word/fonts/" in n for n in package.namelist())
        root = ET.fromstring(package.read("word/document.xml"))
        text = "".join(e.text or "" for e in root.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t"))
        yyyy, mm, dd = map(int, draft["date"].split("-"))
        assert text.count("主题：" + draft["subject"]) == 1 and text.count(draft["to"]) == 2
        assert text.count(draft["body"]) == 1 and text.count(draft["closing"]) == 1
        if excluded_body is not None:
            assert excluded_body not in text, "unselected body in exported letter"
        assert text.index(draft["body"]) < text.index(draft["closing"])
        assert "DEMO-2025-12-013" in text and f"发文时间{yyyy}.{mm}.{dd}" in text
        assert text.endswith(draft["org"] + draft["branch"] + f"{yyyy}年{mm}月{dd}日")
        assert not any(s in text for s in ("LA3-", "LR3-", "choiceKey"))
    return docx


def recovery(work, switch, host, guest, initial, previous):
    rev = host.state["rev"]
    ip("-n", switch, "link", "set", "port2", "down")
    guest.wait("lost peer", lambda: guest.state["phase"] == "offline", timeout=42)
    host.wait("left room", lambda: len(host.state["people"]) == 1, timeout=36)
    guest.edit(body="离线重新起草", date="2026-01-05", signDate="2026-01-05")
    guest.wait("offline edit", lambda: guest.state["dirty"] and guest.state["serial"] == guest.serial)
    assert guest.state["self"]["applied"] == 0
    host.edit(body="主持方确认稿", to="终审组")
    confirmed = initial | dict(body="主持方确认稿", to="终审组")
    converge([host], confirmed, rev+1)
    host.send("refresh")
    host.wait("new mapping", lambda: host.state.get("exchange") == "offer")
    bad = bytearray(mapping(host.state["exchangeCode"], 1))
    bad[0] ^= 1
    bad[-8:] = hashlib.sha256(bad[:-8]).digest()[:8]
    room["rejected"](guest, "LA3-"+base64.urlsafe_b64encode(bad).decode(), "邀请与当前文稿不匹配")
    assert guest.doc["body"] == "离线重新起草" and guest.state["phase"] == "offline"
    start = time.monotonic()
    ip("-n", switch, "link", "set", "port2", "up")
    exchange(host,guest,stale_reply=previous)
    conflict = dict(field="正文",local="离线重新起草",remote="主持方确认稿")
    guest.wait("rejoined conflict",lambda: (guest.state.get("phase")=="online" and guest.state["conflicts"] and
               guest.doc["to"] == "终审组"),expected_conflict=conflict)
    ms = round((time.monotonic()-start)*1000)
    assert host.doc==confirmed and guest.doc["body"]==conflict["local"]
    assert guest.state["self"]["applied"]==0 and guest.state["rev"]==rev+1
    # Mirror the two independent Save Draft payloads, never reuse a filename.
    copies=[]
    for party, client in (("owner",host),("author",guest)):
        path = work / (party+".draft.json")
        snapshot = dict(client.doc)
        with path.open("x",encoding="utf-8") as f:
            json.dump(snapshot,f,ensure_ascii=False)
        copies.append((path,snapshot))
    guest.send("resolve",key=guest.state["choiceKey"],choice="remote")
    guest.wait("resolved",lambda:not guest.state["conflicts"],expected_conflict=conflict)
    selected = confirmed | dict(date="2026-01-05",signDate="2026-01-05")
    converge([host,guest],selected,rev+2)
    ready = round((time.monotonic()-start)*1000)
    for path, original in copies:
        assert reopen(path) == original, "saved copy changed during resolution"
    out = work/"confirmed.docx"
    out.write_bytes(export(guest.doc, excluded_body=conflict["local"]))
    with ZipFile(out) as package:
        assert package.testzip() is None
    print(f"Simulated NAT rejoin: conflict={ms}ms acknowledged={ready}ms, copies and DOCX verified")
    return selected


def exercise(stack, work):
    switch, routers = room["network"](stack)
    a, b = [nat["behind_router"](stack, r, i) for i,r in enumerate(routers[:2],81)]
    for ns in [switch,*routers]:
        routes=subprocess.check_output(["sudo","-n","ip","-n",ns,"route","show","default"])
        if routes.strip():
            raise RuntimeError("Isolated network unexpectedly has a default route")
    fixture(stack,routers[2],work)
    seed=json.loads(subprocess.check_output(["node",str(TESTS/"peer-recovery.cjs"),"--sample"]))
    h=Desktop(stack,work,a,"Owner",seed,internet=True)
    denied=Desktop(stack,work,b,"Denied",internet=True)
    _,previous=exchange(h,denied)
    room["authorize"](h,denied,refuse=True)
    denied.stop()
    h.send("refresh")
    g=Desktop(stack,work,b,"Guest",internet=True)
    _,reply=exchange(h,g,stale_reply=previous)
    room["authorize"](h,g)
    converge([h,g],seed,1)
    active=room["pair_changes"](h,g)
    selected=recovery(work,switch,h,g,active,reply)
    h.stop()
    g.ended(selected)
    g.stop()
    print("Built-in: two isolated NATs, no VPN, no relay. Rejection, expiry binding, recovery and export passed.")


if __name__ == "__main__":
    if (os.getenv("GITHUB_ACTIONS"),os.getenv("RUNNER_ENVIRONMENT"),os.getenv("RUNNER_OS"))!=(
        "true","github-hosted","Linux"
    ) or not __debug__ or os.getuid()==0:
        sys.exit("Requires a non-root GitHub-hosted Linux runner with assertions enabled")
    workspace=Path(sys.argv[1]).resolve()/"direct"
    if not workspace.is_relative_to(Path(os.environ["RUNNER_TEMP"]).resolve()):
        sys.exit("Requires a temporary runner folder")
    workspace.mkdir(mode=0o700)
    build(workspace)
    with ExitStack() as stack:
        exercise(stack,workspace)
