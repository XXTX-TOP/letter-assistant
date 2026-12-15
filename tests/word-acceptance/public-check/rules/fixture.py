"""Map one sealed synthetic LA-01 record to the portable inspector. No Office host."""
import argparse
import base64
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE.parent.parent)]
from documents import compare
from word_parts import digest, insist, snapshot


# Pinned inventory of the d43d7d9 handoff, not filenames supplied by the document.
MANIFEST = "cfe4c5af07ff59c7f71586ec3140dfc477c482b6364515fd526bfe25752357c0"
# Pinned footer transcriptions from the saved Word PDFs, keyed by PDF hash.
WORD_LABELS = {"db346e74f561bc3a6b0b90beec588e0eb89155b85eed38e0dc989a37e0859606":
               ["第 1 页 共 2 页", "第 2 页 共 2 页"],
               "78d29c451592a77e19c9b38db62b4fa42dfcbefd83b27cec9644067e943b7242": ["第 1 页 共 1 页"]}


class Reference:
    def __init__(self, root):
        self.root = root.resolve()
        data = (self.root / "SHA256SUMS").read_bytes()
        insist(digest(data) == MANIFEST, "Use the matching d43d7d9 reference set")
        self.hashes = {s[66:]: s[:64] for s in data.decode().splitlines()}

    def read(self, name):
        path = self.root / name
        insist(name in self.hashes and path.resolve() == path and path.stat().st_size <= 2_000_000,
               "Unlisted or unexpected input")
        data = path.read_bytes()
        insist(self.hashes[name] == digest(data), "Reference changed: " + name)
        return data

    def record(self, name):
        return json.loads(self.read(name + ".json"))


def slot(ps, index, text=None, **where):
    return dict(paragraph=index, text=ps[index-1]["text"] if text is None else text, **where)


def ordinary(root):
    # A captured export, never a general-purpose signer detector. The inventory
    # is small enough to pin all 12 paragraphs and rule out alternate text boxes.
    raw = (root / "letter.docx").read_bytes()
    draft = (root / "draft.json").read_bytes()
    insist(digest(raw) == "de8dde28d6517e7dba0d5a0b9f2f930980138da0d984cc732d64eb7f0b60291d"
           and digest(draft) == "3f2c454451f9cd9e0c549eae3bdfd7fafef72294914f075ca6c3c0b8a7507cae",
           "Use the paired synthetic request in the review package")
    d = json.loads(draft)
    doc = snapshot(raw)
    ps = doc["paragraphs"]
    insist(len(ps)==12 and doc["partCount"]==7 and not doc["tables"] and not any(p["pictures"] for p in ps)
           and not any(re.search(r"签\s*发\s*人",p["text"]) for p in ps), "Different signer layout")
    issuer, date = ps[-1]["text"].split("\n",1)
    return dict(profile="official", kind="请示", docxSHA256=doc["sha256"], footer=doc["page"],
                fields=dict(number=slot(ps,2), title=slot(ps,3), recipient=slot(ps,4),
                            closing=slot(ps,9), issuer=slot(ps,12,issuer), date=slot(ps,12,date,line=2)),
                body=[slot(ps,i) for i in range(5,9)], signers=[],
                annexes=dict(listed=[slot(ps,10),slot(ps,11)]),
                expected=dict(body=d["body"].splitlines(),fields={"number":d["number"], "issuer":d["issuer"],
                      "title":d["title"], "recipient":d["to"]+"：", "closing":d["closing"]}))


def letter(doc):
    """Only the known company fixtures. These positions are not a general importer."""
    ps = doc["paragraphs"]
    insist(len(ps) in (21, 30, 41) and doc["tables"] == 1 and ps[10]["text"] == "收文部门",
           "Different company document")
    plain = len(ps) == 21
    no, _, issue = ps[2]["text"].split("\t")
    sign = ps[-1]["text"].split("\n", 2)
    fields = dict(number=slot(ps, 3, no.removeprefix("文件编号:")),
                  issueDate=slot(ps, 3, issue.removeprefix("发文时间")),
                  recipient=slot(ps, 12), greeting=slot(ps, 18), title=slot(ps, 17),
                  issuer=slot(ps, len(ps), "\n".join(sign[:2])),
                  date=slot(ps, len(ps), sign[2], line=3), closing=slot(ps, len(ps)-(1 if plain else 2)))
    photos = [dict(paragraph=p["index"], captionParagraph=p["index"]+1,
                   caption=ps[p["index"]]["text"], sha256=pic["sha256"])
              for p in ps[1:] for pic in p["pictures"]]
    insist(len(photos) == (0 if plain else 4), "Unexpected photo count")
    return dict(profile="company", kind="工作联系函", fields=fields,
                body=[slot(ps, n) for n in range(19, 20 if plain else photos[0]["paragraph"])],
                photos=photos, docxSHA256=doc["sha256"], footer=doc["page"],
                # These are inline pictures. Do not fabricate a separately delivered file.
                annexes=dict(listed=[],actual=[],complete=True) if plain else {"listed": [slot(ps, len(ps)-1)]})


def date_only(ref, key):
    before = ref.read(f"samples/{key}-original.docx")
    after = ref.read(f"samples/{key}-edited.docx")
    old = letter(snapshot(before))
    doc = letter(snapshot(after))
    pair = compare(key, before, after)
    doc["expected"] = dict(onlyDate=True, sourceSHA256=old["docxSHA256"], oldDate=pair["from"],
                           fields=dict(old["fields"], date=pair["to"]),
                           body=old["body"], photos=old["photos"], annexes=old["annexes"]["listed"])
    doc["comparison"] = {k:pair[k] for k in ("beforeSHA256", "afterSHA256", "from", "to", "unchangedParts")}
    doc["comparison"].update(checked="document-xml-and-other-parts", onlyDate=True)
    rec = ref.record(f"word-pdf/{key}-edited-word")
    observed = ref.record(f"word-pdf/{key}-evidence")
    pdf = digest(ref.read(f"word-pdf/{key}-edited.pdf"))
    insist(rec["docxSHA256"] == doc["docxSHA256"] and rec["pdfSHA256"] == pdf
           and observed["wordVersion"] == rec["version"] and observed["pdfPages"][-1] == rec["wordPages"],
           "Mixed Word evidence")
    captions = [(i, text) for i, labels in enumerate(observed["captionsByPage"], 1) for text in labels]
    insist([caption for _, caption in captions] == [row["caption"] for row in doc["photos"]],
           "Caption mapping changed")
    pages = rec["inlineShapeOffsetPages"][1:]
    insist(len(pages) == len(captions), "Unexpected Word inline shape count")
    start, end = rec["signStartEndPages"]
    doc["evidence"] = dict(source="word-pdf", version=rec["version"], count=rec["wordPages"],
                           docxSHA256=doc["docxSHA256"], pdfSHA256=pdf,
                           signature={"from":start, "to":end, "paragraph":doc["fields"]["date"]["paragraph"]},
                           labels=[dict(page=i, text=t) for i,t in enumerate(WORD_LABELS[pdf],1)],
                           photos=[dict(image=page, caption=place) for (_,page),(place,_) in zip(pages,captions)])
    prior = ref.record(f"word-pdf/{key}-original-word")
    pre_pdf = digest(ref.read(f"word-pdf/{key}-original.pdf"))
    insist(prior["docxSHA256"] == old["docxSHA256"] and prior["pdfSHA256"] == pre_pdf
           and observed["pdfPages"][0] == prior["wordPages"] and prior["version"] == rec["version"]
           and prior["engine"] == rec["engine"] == "Microsoft Word for Mac",
           "Mixed Word baseline")
    first, last = prior["signStartEndPages"]
    prior_images = prior["inlineShapeOffsetPages"][1:]
    insist(len(prior_images)==len(captions), "Unexpected original image count")
    doc["evidence"]["before"] = dict(source="word-pdf", version=prior["version"], count=prior["wordPages"],
        docxSHA256=old["docxSHA256"], pdfSHA256=pre_pdf, signature={"from":first,"to":last},
        photos=[dict(image=p,caption=q) for (_,p),(q,_) in zip(prior_images,captions)])
    return doc


def preview(ref, case):
    doc = snapshot(ref.read(case+"/"+case+".docx"))
    draft = ref.record(case+"/"+case)
    peek = ref.record(case+"/preview")
    report = ref.record(case+"/report")
    observed = ref.record(case+"/pdf-readback")
    pdf = digest(ref.read(case+"/"+case+"-preview.pdf"))
    ps = doc["paragraphs"]
    insist(doc["sha256"] == peek["docxSHA256"] == report["docxSHA256"] == observed["docxSHA256"]
           and observed["pdfSHA256"] == pdf == peek["previewPDFSHA256"], "Mixed preview evidence")
    start, end = report["signaturePage"]
    pages = observed["pages"]
    evidence = dict(source="preview", version=peek["version"], count=len(pages), pdfSHA256=pdf,
                    docxSHA256=doc["sha256"], signature={"from":start, "to":end, "paragraph":len(ps)},
                    labels=[dict(page=p["page"], text=p["text"].splitlines()[-1],
                                 align=p.get("footerAlign")) for p in pages])
    if case == "long":
        result = letter(doc)
        expected = [dict(caption=pic["caption"],
                         sha256=digest(base64.b64decode(pic["pics"][0]["url"].split(",",1)[1], validate=True)))
                    for pic in draft["blocks"]]
        result["expected"] = dict(photos=expected, body=draft["body"].splitlines(),
                                  fields={"number":report["number"], "recipient":draft["to"],
                                          "title":"主题："+draft["subject"], "closing":draft["closing"]})
        caption_pages = [p["page"] for p in pages for _ in p["charts"]]
        insist(len(report["picturePages"]) == len(caption_pages) == len(expected), "Missing chart page")
        evidence["photos"] = [dict(image=p, caption=q) for p,q in zip(report["picturePages"],caption_pages)]
    else:
        insist(len(ps)==23 and not doc["tables"] and draft["standard"]=="official", "Different notice")
        issuer, date = ps[-1]["text"].split("\n", 1)
        result = dict(profile="official", kind=draft["kind"], docxSHA256=doc["sha256"], footer=doc["page"],
                      fields=dict(number=slot(ps,2), title=slot(ps,3), recipient=slot(ps,4), closing=slot(ps,22),
                                  issuer=slot(ps,23,issuer), date=slot(ps,23,date,line=2)),
                      body=[slot(ps,i) for i in range(5,22)], annexes=dict(listed=[],actual=[],complete=True),
                      expected=dict(body=draft["body"].splitlines(),fields={"number":draft["number"],
                          "title":draft["title"],"recipient":draft["to"]+"：","closing":draft["closing"]}))
        by_para = {n:p["number"] for p in report["pages"] for n in range(p["start"],p["end"]+1)}
        evidence["flow"] = [{"paragraph":n, "text":ps[n-1]["text"], "keepNext":ps[n-1]["keepNext"],
                             "from":by_para[n], "to":by_para[n]} for n in range(5,23)]
        evidence["lastContentPage"] = by_para[22]
    result["evidence"] = evidence
    return result


def load(root, case):
    if case == "request":
        return ordinary(root)
    ref = Reference(root)
    if case in ("date", "one"):
        return date_only(ref, "one" if case == "one" else "four")
    return preview(ref, case)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root",type=Path, help="Unpacked d43d7d9 root or captured request directory")
    parser.add_argument("case",choices=("date","one","long","notice","request"))
    args = parser.parse_args()
    print(json.dumps(load(args.root,args.case), ensure_ascii=False, indent=2))
