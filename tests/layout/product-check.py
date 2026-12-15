"""One synthetic layout to guard the independent product comparison denominators."""

from copy import deepcopy
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

import analyze as lab


def check_physical_pages():
    # The document has synthetic anchors but deliberately lacks an alignable body.
    v = lab.samples.specification(1)[-1]
    draft = lab.samples.letter(v)
    sample = dict(id="layout-00001", dataset="calibration", sha256="fixture", variables=v)
    db = sqlite3.connect(":memory:")
    db.executescript(lab.SCHEMA)
    with TemporaryDirectory() as temp, lab.fitz.open() as pdf, patch.object(lab.samples, "record", return_value=sample):
        folder = Path(temp)
        path = folder/"layout-00001.pdf"
        args = SimpleNamespace(manifest=folder/"manifest.json", pdf_dir=folder, engine="wps", version="fixture",
                               baseline="word", baseline_version=None, smoke=False)
        p = pdf.new_page(width=580, height=720)
        p.insert_text((20, 50), "工作联系函LAB-2026-04-007"+draft["subject"]+draft["to"], fontname="china-s")
        p.set_rotation(90)
        pdf.new_page()
        path.write_bytes(pdf.tobytes())
        _, base, _ = lab.save(db, sample, "word", "fixture", path)
        assert base["pageEvidence"][0]["visiblePt"] == [720, 580]
        assert not base["matchedBodyChars"] and base["pageEvidence"][1]["textSha256"] is None
        duplicate = lab.collect(db, args, sample)
        assert duplicate["duplicatePdf"] and duplicate["comparison"] is None
        assert lab.statistics([duplicate], "calibration")["pageCountMatch"] is None
        pdf[0].insert_text((20, 700), "Changed footer")
        pdf.new_page()
        path.write_bytes(pdf.tobytes())
        result = lab.collect(db, args, sample)
        pages = result["pageComparison"]
        assert result["comparison"] is None and pages["pageDelta"] == 1
        assert pages["extraPages"] == [3] and pages["unverifiedPages"] == [2]
        assert pages["textDifferences"] == [1] and pages["differentPages"] == [1, 3]
        assert "Changed footer" not in str(result)
        stats = lab.statistics([duplicate, result], "calibration")
        assert stats["duplicatePdfs"] == stats["pageCountsCompared"] == 1
        assert stats["matched"] == 0 and stats["pageCountMatch"] == 0
        old = dict(base)
        del old["pageEvidence"]
        reverse = lab.compare_pages(old, result["measurement"])
        assert reverse["missingPages"] == [3] and reverse["unverifiedPages"] == [1, 2]
    db.close()

    # A paragraph may move internally while its first and last glyph stay on the same pages.
    def rows(numbers):
        return [(page, 1, 0, 0, 0, 10, "Test", 14) for page in numbers]

    result = lab.compare(rows([1, 1, 2]), rows([1, 2, 2]), base, base, ["abc"])
    assert result["matchingParagraphs"] == 0 and result["differentPages"] == [1, 2]


def main():
    check_physical_pages()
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

    measured.update(matchedBodyChars=0, pages=3)
    result, stats = compare()
    assert result["preview"]["pageCountEqual"] is False and stats["comparable"] == 0
    measured.update(matchedBodyChars=len(body), pages=2)

    previews["b"]["inputSha256"] = "another-input"
    _, stats = compare()
    assert stats["unstable"] == 1 and stats["comparable"] == 0
    previews["b"]["inputSha256"] = "fixture"

    db.execute("UPDATE characters SET page=2 WHERE body_offset>=72")
    result, stats = compare()
    assert result["lines"]["sameBreaks"] and not result["lines"]["sameLinesByPage"]
    assert result["preview"]["differentBodyPages"] == [1, 2] and stats["equalBodyPages"] == 0
    db.execute("UPDATE characters SET page=1 WHERE body_offset<108")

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
