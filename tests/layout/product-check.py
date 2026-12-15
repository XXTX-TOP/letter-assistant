"""One synthetic layout to guard the independent product comparison denominators."""

from copy import deepcopy
import sqlite3

import analyze as lab


def main():
    v = lab.samples.specification(1)[-1]
    draft = lab.samples.letter(v)
    body = draft["body"]
    panels = [
        dict(body=body[:108], lineEnds=[36, 72, 108], signature=[], closing="", attachment="", footer="第1页共2页"),
        dict(body=body[108:], lineEnds=[36, 72], signature=[draft["org"], draft["branch"], "2026年4月6日"],
             closing=draft["closing"], attachment="附件："+draft["attachment"], footer="第2页共2页"),
    ]
    signature = {key: [2, 2] for key in ("issuer", "branch", "date", "closing", "attachment")}
    sample = dict(variables=v, id="a", inputSha256="fixture")
    measured = dict(pages=2, matchedBodyChars=len(body), signature=signature, missing=[], notes=[],
                    signatureSplit=False, closingSeparated=False)
    item = dict(measurement=measured, measurementId=1, dataset="calibration", variants=["a", "b"])
    previews = {sid: dict(pages=deepcopy(panels), inputSha256="fixture") for sid in item["variants"]}
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE characters (measurement, page, glyph, body_offset, y)")
    db.executemany("INSERT INTO characters VALUES(1, ?, ?, ?, ?)",
                   ((1 if i < 108 else 2, c, i, 26*(i//36)) for i, c in enumerate(body)))

    def compare():
        result = deepcopy(item)
        lab.compare_original(db, result, sample, previews)
        return result, lab.product_stats([result], "calibration")

    result, stats = compare()
    assert stats["selected"] == 2 and stats["unique"] == stats["comparable"] == 1
    assert stats["equalWraps"] == stats["equalLineBreaks"] == stats["equalSignatures"] == 1
    assert lab.product_stats([result], "holdout")["comparable"] == 0

    previews["a"]["pages"][0]["lineEnds"][0] = 35
    result, stats = compare()
    assert stats["unstable"] == 1 and stats["comparable"] == 0
    previews["b"]["pages"][0]["lineEnds"][0] = 35
    result, stats = compare()
    assert stats["equalPageCounts"] == stats["equalBodyPages"] == stats["equalLineCounts"] == 1
    assert stats["equalLineBreaks"] == stats["equalWraps"] == 0 and result["lines"]["firstDifferentLine"] == 1

    measured["signature"]["issuer"] = [1, 1]
    measured["signatureSplit"] = True
    _, stats = compare()
    assert stats["signatureSplit"] == 1 and stats["equalSignatures"] == 0
    measured["signature"]["date"] = None
    measured["signatureSplit"] = None
    measured["missing"] = ["date"]
    _, stats = compare()
    assert stats["missingTail"] == 1 and stats["signaturesCompared"] == 0
    db.close()
    print("Synthetic comparison logic checked. No renderer started.")


if __name__ == "__main__":
    main()
