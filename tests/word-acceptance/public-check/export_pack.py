"""Bundle just LA-01 synthetic samples, earlier records, proof readers and references."""
import argparse
import json
import sys
from pathlib import Path

import long_evidence
import notice_evidence
from word_parts import digest, insist

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from offline_verify import checked_evidence, files_for


def add(dest, name, payload):
    path = dest / name
    path.parent.mkdir(exist_ok=True, parents=True)
    with path.open("xb") as f:
        f.write(payload)


def package(previous, notice, long_letter, dest):
    dest.mkdir(exist_ok=False, parents=True)
    metadata = {"source": "0867b5ff980c16d70e519787e9dc433287adbb84", "liveAddIn": False,
                "wps": False, "cases": {}}
    for key in ("one", "four"):
        earlier = notice_evidence.read(previous, f"results/{key}.json")
        pdf = checked_evidence(previous, key, earlier)
        for name in files_for(key):
            add(dest, name, (previous / name).read_bytes())
        metadata["cases"][key] = {"source": "earlier Word for Mac read-only PDF export",
                                  "version": pdf["wordVersion"], "pageCounts": pdf["pdfPages"],
                                  "changedParagraph": earlier["changedParagraph"]}
    for key, root, tool in (("notice", notice, notice_evidence), ("long", long_letter, long_evidence)):
        result = tool.check(root)
        capture = notice_evidence.read(root, "preview.json")
        insist(capture["htmlSHA256"] == "38309d68c1e313da65bfcd087560d6743f1dd27bf84bc9c666fe88645b174f4c",
               "Different desktop build")
        if key == "notice":
            insist(result["brokenKeepNext"] == [{"paragraph": 11, "page": 1, "nextParagraph": 12, "nextPage": 2}]
                   and len(result["footerDifferences"]) == 2
                   and all(r["fontPt"] == [9] and r["align"] == "center" for r in result["footerDifferences"]),
                   "Known observations changed. Review the handoff text before sharing.")
        count = len(capture["pages"])
        for name in [key+".json", key+".docx", key+"-preview.pdf", "preview.json", "pdf-readback.json",
                     *[f"page-{n}.png" for n in range(1, count+1)]]:
            add(dest, key+"/"+name, (root/name).read_bytes())
        record = notice_evidence.read(root, "structure.json")["review"]
        details = record["data"]["details"]
        insist(record["success"] and not record["data"]["issues"]
               and details["bodyParagraphs"] == (41 if key == "long" else 23)
               and details["bodyDrawings"] == (5 if key == "long" else 0), "Mismatched file check")
        notice_evidence.write(dest/key, "structure.json",
                              {"file": key+".docx", "docxSHA256": result["docxSHA256"], "details": details,
                               "scope": "structure only", "profile": record["data"]["profile"], "issues": []})
        notice_evidence.write(dest/key, "report.json", result)
        metadata["cases"][key] = {"source": capture["source"], "version": capture["version"],
                                  "pageCount": count, "docxSHA256": result["docxSHA256"],
                                  "htmlSHA256": capture["htmlSHA256"], "pdfSHA256": capture["previewPDFSHA256"]}
    notice_evidence.write(dest, "evidence.json", metadata)
    test = "tests/word-acceptance/"
    for name in ("pinned_docx.py", "documents.py", "page_map.py", "pdf_pages.py"):
        add(dest, test+name, (HERE.parent/name).read_bytes())
    for name in ("notice.json", "notice_entry.cjs", "long_entry.cjs", "capture.cjs", "word_parts.py",
                 "long_input.py", "long_evidence.py", "notice_evidence.py"):
        add(dest, test+"public-check/"+name, (HERE/name).read_bytes())
    add(dest, "逐页对照.html", (HERE/"exports.html").read_bytes())
    add(dest, "复跑说明.md", (HERE/"EXPORTS.md").read_bytes())
    print(json.dumps({k: v.get("pageCounts",v.get("pageCount")) for k,v in metadata["cases"].items()}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("previous", "notice", "long", "dest"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    package(args.previous, args.notice, args.long, args.dest)
