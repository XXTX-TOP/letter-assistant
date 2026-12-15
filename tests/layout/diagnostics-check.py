"""One synthetic letter. Supply text-layer coordinates directly without a renderer."""

from contextlib import nullcontext
import json
from types import SimpleNamespace
import sqlite3
from unittest.mock import patch

import analyze as lab


def page(number, text):
    rect = SimpleNamespace(width=595, height=842)
    chars = [dict(c=c, origin=(i, 20), bbox=(i, 10, i+1, 20)) for i, c in enumerate(text)]
    row = dict(spans=[dict(font="Test", size=14, chars=chars)], bbox=(0, 10, len(text), 20))
    return SimpleNamespace(number=number-1, cropbox=rect, rect=rect, rotation=0,
                           get_text=lambda *_args, **_kwargs: dict(blocks=[dict(lines=[row])]))


class TextLayer(list):
    is_pdf = True
    needs_pass = False


def main():
    v = lab.samples.specification(1)[-1]
    d = lab.samples.letter(v)
    body = d["body"]
    sign = [d["org"], d["branch"], "2026年4月6日"]
    attachment = "附件："+d["attachment"]
    pdf = TextLayer([page(1, "工作联系函LAB-2026-04-007"+d["subject"]+d["to"]+"："),
                     page(2, body), page(3, d["closing"]+attachment),
                     page(4, "".join(sign)+"第4页共4页")])
    with patch.object(lab.fitz, "open", return_value=nullcontext(pdf)):
        measured, _, _, rows = lab.read_pdf(None, d, v)
    sample = dict(variables=v, id="a", inputSha256="fixture")
    panel = dict(body=body, lineEnds=[len(body)], signature=sign, closing=d["closing"],
                 attachment=attachment, footer="第1页共1页")
    previews = {sid: dict(pages=[panel], inputSha256="fixture") for sid in ("a", "b")}
    item = dict(measurement=measured, measurementId=1, dataset="calibration", variants=["a", "b"])
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE characters (measurement, page, glyph, body_offset, y)")
    db.executemany("INSERT INTO characters VALUES(1, ?, ?, ?, ?)",
                   ((r[1], r[-1], r[-2], r[4]) for r in rows))
    lab.compare_original(db, item, sample, previews)
    stats = lab.product_stats([item], "calibration")
    assert stats["repeatedPreviews"] == stats["bodyStartsLater"] == stats["closingAfterBodyPage"] == 1
    assert stats["signatureOnlyLastPage"] == stats["comparable"] == 1
    assert item["preview"]["pdfFirstBodyPage"] == 2 and not stats["incomparableReasons"]

    assert item["preview"]["pageCountEqual"] is False
    assert item["preview"]["differentBodyPages"] == [1, 2]
    # The body now stays on page 1. Pages 2–4 have no body text and
    # must still be counted by pagination, closing and signature checks.
    db.execute("UPDATE characters SET page=1 WHERE body_offset IS NOT NULL")
    aligned = lab.draft_diagnostic(db, item, sample, previews["a"])
    assert aligned["differentBodyPages"] == [] and aligned["firstBodyDifferencePage"] is None
    assert aligned["pageCountEqual"] is False and aligned["datePageEqual"] is False
    db.execute("UPDATE characters SET page=2 WHERE body_offset IS NOT NULL")
    assert measured["pageEvidence"][0]["visiblePt"] == [595, 842]
    assert measured["pageEvidence"][0]["textSha256"] != measured["pageEvidence"][1]["textSha256"]

    # A missing glyph must exclude the same input from the comparison. Only
    # offsets and a fixed reason, never the extracted characters, go into JSON.
    damaged = body[1:] + d["closing"]
    info = lab.alignment_detail(damaged, 0, body, d["closing"], range(len(damaged)), [(2,)]*len(damaged))
    assert info["firstDifference"] == 1 and info["pdfPage"] == 2 and info["charsBeforeAnchor"] == len(body)-1
    bad = dict(measurement=dict(pages=4, matchedBodyChars=0, alignment=info, notes=[], missing=[],
                                signatureSplit=None, closingSeparated=None), dataset="calibration", variants=["a"])
    lab.compare_original(db, bad, sample, previews)
    stats = lab.product_stats([bad], "calibration")
    assert stats["incomparable"] == 1 and stats["incomparableReasons"] == {info["reason"]: 1}
    assert stats["comparable"] == stats["repeatedPreviews"] == 0
    assert bad["preview"]["pageCountEqual"] is False
    assert body[1:] not in json.dumps(bad, ensure_ascii=False)
    db.close()
    print("Synthetic text-layer diagnostics passed. No renderer started.")


if __name__ == "__main__":
    main()
