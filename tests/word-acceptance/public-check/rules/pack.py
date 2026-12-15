"""Package only pinned synthetic references, the isolated inspector and its replay scripts."""
import argparse
import json
import re
from pathlib import Path
from shutil import copyfile

from fixture import Reference, digest, insist
from record import recording
from review_build import HERE, render


def copy(src, dest):
    insist(src.is_file() and not src.is_symlink() and not dest.exists(), "Unexpected input or output")
    dest.parent.mkdir(parents=True,exist_ok=True)
    copyfile(src,dest)
    insist(digest(src.read_bytes()) == digest(dest.read_bytes()), "Copy changed")


# A receipt alone cannot establish that a report contains only the approved
# synthetic text. Permit a new capture timestamp but pin every other byte.
PANE_REPORTS = {
    "one": {"hidden":"44cb15747abc07d83cc6d4345823808efbd935441a447ba9267ddcb851422618",
            "withText":"3dff230ae330276d5420b77099e388fd61b2e4e5de2f786eab18ad22c31de501"},
    "four":{"hidden":"07473e3d1be4f7f3bc92fd77b77ea6681b8aa18246f0e6f7fed46f69aebc58ee",
            "withText":"5130551c5e1130716bb1236b40312532d0a698248f6408e1138078d7eb555abc"}
}
PANE_MANIFEST = "36bfb6297e40e9e27e114048f01ae6981a6752a012b0e640aae412e6c935edb9"


def pane_records(captures, dest):
    reference = json.loads((HERE/"recordings.json").read_bytes())
    for key,expected in PANE_REPORTS.items():
        folder = captures/("pane-"+key)
        record = json.loads((folder/"receipt.json").read_bytes())
        sample = reference["date" if key=="four" else "one"]
        insist(record["source"]=="simulated Office.js" and record["hostVerified"] is False
               and record["key"]==key and record["writes"]==record["selectionWrites"]==0
               and record["cleared"] is True and record["manifest"]==PANE_MANIFEST
               and set(record["hashes"])=={"docx","hidden","withText"}
               and record["hashes"]["docx"]==sample["docxSHA256"], "Different pane capture")
        blobs = {}
        for name,stamp in expected.items():
            path = folder/(name+".json")
            insist(not path.is_symlink() and path.stat().st_size<500_000,"Unexpected report path")
            raw = path.read_bytes()
            fixed,n = re.subn(rb'"capturedAt":"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z"',b'"capturedAt":null',raw)
            insist(n==1 and digest(fixed)==stamp and digest(raw)==record["hashes"][name],
                   "Use only the matching synthetic reports")
            blobs[name] = raw
        (dest/"pane"/key).mkdir(parents=True)
        for name,raw in blobs.items():
            (dest/"pane"/key/(name+".json")).write_bytes(raw)
        # Save the acquisition facts. The current reader recomputes its own
        # conclusions, not stale verdicts from an earlier version of the test.
        fields = ("source","hostVerified","manifest","key","hashes","writes","selectionWrites","cleared")
        result = {k:record[k] for k in fields}
        (dest/"pane"/key/"receipt.json").write_text(json.dumps(result,indent=2),encoding="utf-8")


def package(reference,request,dest,captures=None):
    insist(not dest.exists(), "Use a fresh private output directory")
    pinned = Reference(reference)
    insist(recording(reference,request)==json.loads((HERE/"recordings.json").read_bytes()), "Record mismatch")
    dest.mkdir()
    for name,expected in pinned.hashes.items():
        source = reference / name
        insist(source.resolve().is_relative_to(reference.resolve()) and digest(source.read_bytes())==expected,
               "Unexpected file in reference")
        copy(source,dest/"reference"/name)
    copy(reference/"SHA256SUMS",dest/"reference/SHA256SUMS")
    for name in ("draft.json","letter.docx"):
        copy(request/name,dest/"request"/name)
    summary = json.loads((request.parent/"request-check.json").read_bytes())["review"]
    check = summary["data"]
    insist(Path(check["file"]).resolve()==(request/"letter.docx").resolve()
           and summary["success"] and not check["issues"] and check["details"]["bodyParagraphs"]==12,
           "Missing structural check")
    info = {"scope":"structure only", "docxSHA256":digest((request/"letter.docx").read_bytes()),
            "details":check["details"],"issues":check["issues"],"profile":check["profile"]}
    (dest/"request/structure.json").write_text(json.dumps(info,indent=2),encoding="utf-8")
    root = HERE.parents[3]
    for name in ("common.js","fields.js","body.js","annexes.js","pages.js","index.js","examples.js",
                 "cases.js","prepared.js","review.cjs","review.html","review-page.js","review_build.py",
                 "unit.cjs","check.cjs","fixture.py","record.py","recordings.json","review-smoke.cjs",
                 "request-sample.cjs","hosted.cjs","README.md","pack.py","pane.js","pane-pair.cjs",
                 "pane-smoke.cjs","pane-unit.cjs","pane-package.py"):
        copy(HERE/name, dest/HERE.relative_to(root)/name)
    for path in (HERE.parent/"word_parts.py",HERE.parents[1]/"documents.py",
                 HERE.parents[1]/"pinned_docx.py",HERE.parents[2]/"hosted-only.cjs"):
        copy(path,dest/path.relative_to(root))
    if captures:
        pane_records(captures,dest)
    copy(HERE/"README.md",dest/"复跑说明.md")
    (dest/"公文预检.html").write_bytes(render())
    print("Review entry",digest((dest/"公文预检.html").read_bytes()))


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ("reference","request","dest"):
        parser.add_argument(key,type=Path)
    parser.add_argument("--captures",type=Path,help="Isolated parent of the one/four mock report captures")
    args=parser.parse_args()
    package(args.reference,args.request,args.dest,args.captures)
