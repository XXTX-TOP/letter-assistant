"""Check the privacy boundary of the saved synthetic downloads. No Office host."""
import argparse
import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from pack import PANE_REPORTS, digest, insist, pane_records


def run(pane):
    with TemporaryDirectory(prefix="la01-proof-") as private:
        root = Path(private)
        for key in PANE_REPORTS:
            dest = root/("pane-"+key)
            dest.mkdir()
            for name in ("hidden.json","withText.json","receipt.json"):
                src = pane/key/name
                insist(not src.is_symlink() and src.is_file() and src.stat().st_size<500_000,
                       "Expected small synthetic reports")
                (dest/name).write_bytes(src.read_bytes())
        pane_records(root,root/"original")
        folder = root/"pane-one"
        report, receipt = folder/"withText.json", folder/"receipt.json"

        def update(raw):
            info = json.loads(receipt.read_bytes())
            info["hashes"]["withText"] = digest(raw)
            report.write_bytes(raw)
            receipt.write_text(json.dumps(info),encoding="utf-8")

        # Recapturing the same sample is expected to change its timestamp.
        original = report.read_bytes()
        retimed = re.sub(rb'"capturedAt":"[^"]+"',b'"capturedAt":"2026-12-16T02:00:00.000Z"',original)
        update(retimed)
        pane_records(root,root/"retimed")
        # A different input must not be copied even if its own receipt agrees.
        update(retimed[:-1]+b',"additional":"unexpected synthetic annotation"}')
        rejected = root/"unexpected"
        try:
            pane_records(root,rejected)
        except ValueError as e:
            insist(str(e)=="Use only the matching synthetic reports" and not rejected.exists(),
                   "Incorrect reason or extra content copied")
        else:
            raise AssertionError("Unexpected annotation reached package")
        print("Verified original and timestamp-only changes. Extra metadata with matching receipt rejected.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pane",type=Path)
    run(parser.parse_args().pane)
