"""Audit a pair of synthetic receipts. No model imports or real documents."""
import argparse
import hashlib
import json
import math
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent
CORPUS = "fd0ae05f4060cc8561a1409a49ac325c1c8766f104093b01e32d957984ea4056"


def require(value, message):
    if not value:
        raise ValueError(message)


def read(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def index(rows, fields):
    result = {tuple(row[k] for k in fields): row for row in rows}
    require(len(result) == len(rows), "duplicate observation")
    return result


def counts(entries):
    totals = dict(n=0, offered=0, first=0, top3=0, anyRank=0, fullFirstSuffix=0)
    for following, primary, words in entries:
        totals["n"] += 1
        totals["offered"] += bool(words)
        totals["first"] += primary[:1] == following[0]
        totals["top3"] += any(w[0] == following[0] for w in words[:3])
        totals["anyRank"] += any(w[0] == following[0] for w in words)
        totals["fullFirstSuffix"] += bool(primary and following.startswith(primary))
    return totals


def stats(times):
    values = sorted(t for t in times if t is not None)
    if not values:
        return {"n": 0}
    return {"n": len(values), "p50": median(values),
            "p95": values[math.ceil(len(values) * .95)-1], "max": values[-1]}


def score(rules, raw, worker_digest):
    corpus = (HERE / "continuation-cases.json").read_bytes()
    require(hashlib.sha256(corpus).hexdigest() == CORPUS, "reference text changed")
    cases = json.loads(corpus)
    keys = {(i, p) for i in range(len(cases)) for p in range(5, 9)}
    modes = ("full", "kv")
    header, usage = raw[0], raw[-1]
    require(header["corpus"] == CORPUS and header["worker"] == worker_digest and
            header["runtime"] == "MLX" and type(header["metal"]) is bool, "wrong model receipt")
    require(len(keys) == 64 and len(raw) == 136, "missing or extra results")
    local = index(rules, ("case", "pos"))
    probes = index(raw[1:129], ("case", "pos", "mode"))
    require(set(local) == keys, "incomplete rules")
    require(set(probes) == {(*k, m) for k in keys for m in modes}, "incomplete model pairs")
    scopes = ["original", "erase", "replace", "newDraft", "newField", "newLanguage"]
    require([r["scopeTest"] for r in raw[129:-1]] == scopes and
            [bool(r["kept"]) for r in raw[129:-1]] == [False, True, True, False, False, False],
            "scope mismatch")
    groups = {name: [] for name in ("rules", "full", "kv", "combinedEstimate")}
    for i, pos in sorted(keys):
        kind, sentence = cases[i]
        rec = local[i, pos]
        require(kind == rec["category"] and rec["eligible"] is True, "wrong category or eligibility")
        tail = sentence[pos:]
        primary = rec["primary"]
        baseline = rec["alternatives"] or ([primary] if primary else [])
        groups["rules"].append((tail, primary, baseline))
        for mode in modes:
            row = probes[i, pos, mode]
            words = row["choices"]
            require(isinstance(words, list) and len(set(words)) == len(words) <= 4 and
                    all(isinstance(word, str) and 1 <= len(word) <= 10 for word in words),
                    "invalid model choices")
            require(0 <= row["kept"] < row["tokens"] and
                    (not row["kept"] or (mode == "kv" and pos > 5)), "invalid cache reuse")
            require(0 <= row["tokenUs"] <= row["elapsedUs"] and
                    ((not words and row["firstUs"] is None) or
                     (words and row["tokenUs"] <= row["firstUs"] <= row["elapsedUs"])),
                    "invalid timing")
            groups[mode].append((tail, (words or [""])[0], words))
        require(probes[i, pos, "full"]["choices"] == probes[i, pos, "kv"]["choices"],
                "cached choices differ at case %d position %d" % (i, pos))
        # Mirror FormOffer ordering only. Not a claim about display latency,
        # Swift acceptance, the user choosing a suggestion, or text quality.
        combined = list(dict.fromkeys(baseline + [w for w in words if w != primary]))[:9]
        tab = primary if baseline else (combined or [""])[0]
        groups["combinedEstimate"].append((tail, tab, combined))
    metrics = {}
    for m in modes:
        rows = [probes[i, p, m] for i, p in sorted(keys)]
        metrics[m] = {key: stats(r[key] for r in rows) for key in ("firstUs", "elapsedUs", "tokenUs")}
        metrics[m]["reusePositions"] = sum(bool(r["kept"]) for r in rows)
        metrics[m]["reuseTokens"] = sum(r["kept"] for r in rows)
    return {"source": header, "process": {k: usage[k] for k in ("maxRSSBytes", "cpuUserS", "cpuSysS")},
            "sameOrderedChoices": len(keys), "scopeChecks": len(scopes),
            "nextCharacter": {label: counts(samples) for label, samples in groups.items()},
            "modelOnly": metrics}


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("rules", type=Path)
    args.add_argument("probe", type=Path)
    files = args.parse_args()
    worker = HERE.parents[2] / "local_ai" / "continuation.py"
    print(json.dumps(score(read(files.rules), read(files.probe),
                           hashlib.sha256(worker.read_bytes()).hexdigest()), indent=2))
