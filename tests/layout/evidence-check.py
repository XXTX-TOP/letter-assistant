"""Synthetic evidence checks. Use only in-memory data and the standard library."""
from copy import deepcopy
import json

import evidence


SECRET = "SECRET https://private.invalid/example /home/private/data"


def report():
    m = dict(pages=1, matchedBodyChars=4, pageEvidence=[dict(textSha256="a"*64)], notes=[SECRET],
             signatureSplit=False, closingSeparated=False, missing=[])
    row = dict(id="layout-00001", dataset="calibration", measurement=m, pdfSha256="b"*64,
               docxSha256="c"*64, comparison=None, reason=SECRET)
    return dict(engine="libreoffice", version=SECRET, baseline="word", baselineVersion=None, pymupdf="fixture",
                requested=1, measured=1, matched=0, samples=[row],
                datasets=dict(calibration=dict(requested=1, measured=1, matched=0),
                              holdout=dict(requested=0, measured=0, matched=0)))


def rejected(value):
    try:
        evidence.summarize(evidence.parse(value if isinstance(value, str) else json.dumps(value)))
    except (ValueError, TypeError, KeyError):
        return
    raise AssertionError("Invalid input accepted")


def check_smoke():
    data = report()
    summary = evidence.summarize(evidence.parse(json.dumps(data)))
    assert summary["pdf"]["calibration"]["missingBaseline"] == 1 and summary["product"] is None
    assert summary["pdf"]["holdout"]["compared"] == 0
    assert summary["realHosts"] == dict(word="unverified", wps="unverified")
    rendered = evidence.markdown(summary) + json.dumps(summary)
    assert all(token not in rendered for token in ("SECRET", "https:", "/home", "layout-00001", "c"*64))
    data["engine"] = "word"
    assert evidence.summarize(data)["pdf"]["calibration"]["skipped"] == 1
    missing = data["samples"][0]
    del missing["measurement"], missing["pdfSha256"]
    data["measured"] = data["datasets"]["calibration"]["measured"] = 0
    assert evidence.summarize(data)["pdf"]["calibration"]["missingPdf"] == 1


def check_pdf():
    data = report()
    row = data["samples"][0]
    row["baselinePdfSha256"] = "d"*64
    row["measurement"]["matchedBodyChars"] = 0
    row["pageComparison"] = dict(currentPages=1, baselinePages=2, pageDelta=-1, pageCountEqual=False,
                                 extraPages=[], missingPages=[2], unverifiedPages=[1], textDifferences=[],
                                 geometryDifferences=[], textAvailabilityChanges=[], differentPages=[2], firstDifferencePage=2)
    c = evidence.summarize(data)["pdf"]["calibration"]
    assert c["compared"] == c["different"] == c["undetermined"] == 1 and not c["bodyCompared"]
    row["pageComparison"]["pageCountEqual"] = True
    rejected(data)
    del row["measurement"]["pageEvidence"], row["pageComparison"]
    row["measurement"]["matchedBodyChars"] = 4
    row["comparison"] = dict(pageDelta=0, pageCountEqual=True, firstDifferencePage=None)
    data["matched"] = data["datasets"]["calibration"]["matched"] = 1
    c = evidence.summarize(data)["pdf"]["calibration"]
    assert c["bodyCompared"] == c["undetermined"] == 1
    row["baselinePdfSha256"] = row["pdfSha256"]
    c = evidence.summarize(data)["pdf"]["calibration"]
    assert c["duplicatePdf"] == 1 and c["compared"] == c["bodyCompared"] == 0


def check_product():
    data = report()
    row = data["samples"][0]
    row["draftDiagnostic"] = dict(inputSha256="e"*64)
    original = dict(id=row["id"], dataset="calibration", variants=[row["id"]], inputSha256="e"*64, file=SECRET,
                    measurement=row["measurement"], pdfSha256="f"*64, stablePreview=True,
                    preview=dict(comparable=True, complete=True, draftPages=1, pageCountEqual=True, inputSha256="e"*64,
                                 firstBodyDifferencePage=None, datePageEqual=True),
                    lines=dict(previewEndsByPage=[[2, 4]], pdfEndsByPage=[[1, 4]], sameBreaks=False, sameCount=True),
                    tail=dict(samePages=dict(closing=None, attachment=True, issuer=True, branch=True, date=True)))
    data.update(structuralCount=100, pdfOffset=0, draftDiagnostics={},
                product=dict(scope="unchanged-export-vs-same-draft", originals=[original], datasets=dict(
                    calibration=dict(selected=1, unique=1, measured=1, comparable=1),
                    holdout=dict(selected=0, unique=0, measured=0, comparable=0))))
    summary = evidence.summarize(data)
    c = summary["product"]["calibration"]
    assert c["compared"] == c["different"] == c["undetermined"] == 1
    assert "SECRET" not in evidence.markdown(summary)+json.dumps(summary)
    original["partsSha256"] = "7"*64
    prior = deepcopy(data)
    original["pdfSha256"] = "6"*64
    env_text = "\n".join(["a"*40, "v22", "Python 3.11", "Google Chrome 140", "LibreOffice 25",
                           *(name+" -> "+SECRET+"\n"+"1"*64 for name in evidence.FACES)])
    env = evidence.environment_key(env_text)
    matched_env = dict(previous_environment=env, current_environment=env)
    for other_env in ({}, dict(matched_env, current_environment=evidence.environment_key(
            env_text.replace("1"*64, "2"*64, 1))), dict(matched_env, current_environment=evidence.environment_key(
            env_text.replace("Chrome 140", "Chrome 141")))):
        try:
            evidence.compare(prior, data, **other_env)
        except ValueError:
            continue
        raise AssertionError("missing or changed environment accepted")
    change = evidence.compare(prior, data, **matched_env)["delta"]
    assert change["comparable"] == 1 and change["pageMismatches"] == 0
    assert change["changedOriginalLayout"] == change["changedOriginalParts"] == 0
    assert "SECRET" not in evidence.markdown(dict(summary, delta=change))
    changed = deepcopy(prior)
    changed["product"]["originals"][0]["partsSha256"] = "3"*64
    changed["product"]["originals"][0]["measurement"]["closingSeparated"] = True
    outcome = evidence.compare(data, changed, **matched_env)["delta"]
    assert outcome["changedOriginalLayout"] == outcome["changedOriginalParts"] == 1
    different = deepcopy(data)
    different["samples"][0]["docxSha256"] = "9"*64
    for other in (dict(data, version="other"), dict(data, pdfOffset=100), different):
        try:
            evidence.compare(prior, other, **matched_env)
        except ValueError:
            continue
        raise AssertionError("incompatible measurements accepted")
    original["lines"]["sameBreaks"] = True
    rejected(data)
    original["lines"]["sameBreaks"] = False
    original["preview"].update(comparable=False, draftPages=2, pageCountEqual=False)
    original["measurement"]["matchedBodyChars"] = 0
    data["product"]["datasets"]["calibration"]["comparable"] = 0
    counts = evidence.summarize(data)["product"]["calibration"]
    assert counts["different"] == counts["undetermined"] == 1 and counts["bodyCompared"] == 0
    original["variants"].append(row["id"])
    rejected(data)


def check_invalid():
    for token in ("Infinity", "-Infinity", "NaN", "1e999"):
        try:
            evidence.parse('{"v":'+token+'}')
        except ValueError:
            continue
        raise AssertionError("Non-finite value accepted")
    rejected(dict(report(), status="all passed"))
    rejected(dict(report(), measured=True))
    rejected(dict(report(), matched=1))
    rejected(dict(report(), samples=[]))
    repeated = report()
    repeated["samples"].append(deepcopy(repeated["samples"][0]))
    repeated["requested"] = repeated["measured"] = 2
    repeated["datasets"]["calibration"].update(requested=2, measured=2)
    rejected(repeated)
    rejected('{"matched":1,'+json.dumps(report())[1:])


if __name__ == "__main__":
    check_smoke()
    check_pdf()
    check_product()
    check_invalid()
    print("Synthetic evidence logic checked without opening source documents.")
