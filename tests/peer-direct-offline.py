"""Small, non-network smoke probe. Never generates or submits a valid ticket."""
import argparse
import hashlib
import json
import runpy
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory


def probe(binary, commands):
    with TemporaryDirectory(prefix="letter-invite-") as directory:
        tmp = Path(directory)
        result = subprocess.run(
            [str(binary.resolve()), "--storage", str(tmp / "Peers.noindex")],
            input="".join(json.dumps(c) + "\n" for c in [*commands, {"cmd": "stop"}]),
            cwd=tmp, text=True, encoding="utf-8", capture_output=True, check=True, timeout=5,
        )
        if result.stderr or "synthetic-private" in result.stdout:
            raise RuntimeError("Diagnostics exposed user input or unexpected stderr")
        events = [json.loads(line) for line in result.stdout.splitlines()]
        if not events or events[-1] != {"event": "closed"}:
            raise RuntimeError("No session teardown")
        return events[:-1]


def rejected(path, start):
    if [event["event"] for event in probe(path, [start])] != ["error"]:
        raise RuntimeError("Ambiguous or unsupported network selection was not rejected")


def check_copies(expected_digest=None):
    """Check the desktop draft reader and export independently of any connection."""
    if not __debug__:
        raise RuntimeError("Draft checks require assertions")
    scripts = Path(__file__).resolve().parent
    checks = runpy.run_path(str(scripts / "peer-direct-nat.py"))
    sample = json.loads(subprocess.check_output(["node", str(scripts / "peer-recovery.cjs"), "--sample"], timeout=8))
    fixture = scripts.parent / "collab/internal/direct/testdata/letter.json"
    if sample != json.loads(fixture.read_text(encoding="utf-8")):
        raise RuntimeError("Loopback input differs from the desktop's synthetic draft")
    common = sample | dict(subject="联测标题", to="终审组")
    local = common | dict(body="离线重新起草", date="2026-01-05", signDate="2026-01-05")
    remote = common | dict(body="主持方确认稿")
    with TemporaryDirectory(prefix="peer-synthetic-") as stage:
        saved = []
        for name, doc in (("owner", remote), ("author", local)):
            path = Path(stage) / (name + ".草稿.json")
            path.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
            saved.append((path, doc))
        selected = local | dict(body=remote["body"])
        # Compare this digest only to the synthetic TestDraftOverReopenedMapping
        # output. No editor data or network traces enter the receipt.
        wire = json.dumps(selected, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")
        digest = hashlib.sha256(wire).hexdigest()
        if expected_digest is not None and digest != expected_digest:
            raise RuntimeError("Synthetic snapshot differs between transport and export")
        result = checks["export"](selected, excluded_body=local["body"])
        for path, original in saved:
            if checks["reopen"](path) != original:
                raise RuntimeError("Local draft changed during export")
        bad = Path(stage) / "bad.草稿.json"
        bad.write_text(json.dumps(local | dict(exchangeCode="synthetic-private")), encoding="utf-8")
        try:
            checks["reopen"](bad)
        except subprocess.CalledProcessError as exc:
            if b"synthetic-private" in exc.stderr or b"synthetic-private" in exc.stdout:
                raise RuntimeError("Draft data in diagnostics") from None
        else:
            raise RuntimeError("Connection metadata accepted in a draft")
        print("PASS two copies reopened, foreign metadata rejected, unselected body absent, "
              f"DOCX {len(result)} bytes synthetic_sha256={digest}")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("helper", type=Path, nargs="?", help="omit for --drafts alone")
    p.add_argument("--previous", type=Path)
    p.add_argument("--drafts", action="store_true", help="also check two synthetic saved drafts and a DOCX (Node)")
    p.add_argument("--expect-draft-sha256", help="synthetic digest from TestDraftOverReopenedMapping")
    args=p.parse_args()
    if not args.helper and (not args.drafts or args.previous):
        p.error("provide the helper or use --drafts alone")
    if args.expect_draft_sha256 is not None and not args.drafts:
        p.error("--expect-draft-sha256 requires --drafts")
    if args.drafts:
        check_copies(args.expect_draft_sha256)
    if not args.helper:
        return
    start={"cmd":"browse","internet":True,"directName":"模拟使用者"}
    if args.previous:
        rejected(args.previous, start)
        print("PASS previous helper rejected the new mode before discovery")
    rejected(args.helper,dict(start, overlay=True))
    rejected(args.helper,dict(start, name="ambiguous"))
    rejected(args.helper,dict(start, internet=False))
    commands=[start, {"cmd":"direct","code":"LA3-synthetic-private"},
              {"cmd":"direct","code":"LA2-synthetic-private"},{"cmd":"refresh"},{"cmd":"status"}]
    events=probe(args.helper,commands)
    if [e["event"] for e in events]!=["status","error","error","error","status"]:
        raise RuntimeError("Unexpected guest session transition")
    for e in [events[0], events[-1]]:
        if e.get("internet") is not True or e["overlay"] or not e["inviteOnly"] or e["mode"]!="browse" or any(
            e.get(k) for k in ("invite","exchange","exchangeCode","rooms","pending","room","kind","rev","in","out")
        ):
            raise RuntimeError("Guest began discovery or exposed content")
    print("PASS guest idle, mixed startup rejected, bad invitation, wrong transport, refresh denied, no echoed codes")


if __name__=="__main__":
    main()
