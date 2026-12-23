"""Gate the 100-page synchronous render P95 without changing its 15% limit."""
from pathlib import Path
from statistics import median
import json
import math
import sys
import unittest

PAIRS, SAMPLES, WARMUP, LIMIT = 5, 120, 16, .15


def require(condition, message):
    if not condition:
        raise ValueError(message)


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def p95(samples):
    require(isinstance(samples, list) and len(samples) == SAMPLES,
            "invalid render sample count")
    require(all(number(s) and s > 0 for s in samples), "invalid render sample")
    return sorted(samples)[math.ceil(len(samples) * .95) - 1]


def ratio(old, new):
    return (new - old) / max(old, .001)


def summarize(data):
    """Validate complete evidence, then calculate the original ratio of P95 medians."""
    require(data.get("schema") == 1 and data.get("samples") == SAMPLES
            and data.get("warmup") == WARMUP and isinstance(data.get("browser"), str)
            and bool(data["browser"]), "wrong benchmark schema")
    pairs = data.get("pairs")
    require(isinstance(pairs, list) and len(pairs) == PAIRS, "invalid paired count")
    observed = []
    for i, pair in enumerate(pairs):
        order = ["new", "old"] if i % 2 else ["old", "new"]
        require(pair.get("order") == order, "incorrect interleaving")
        values = []
        for side in ("old", "new"):
            item = pair[side]
            clock = item.get("clockMinMs")
            require(number(clock) and 0 < clock <= .025,
                    "high-resolution timer unavailable")
            require(item.get("pages") == 100 and item.get("warmup") == WARMUP,
                    "invalid 100-page fixture")
            require(isinstance(item.get("retained"), int) and
                    1 <= item["retained"] <= 100, "invalid page retention")
            values.append(p95(item.get("samples")))
        observed.append(tuple(values))
    old, new = (median(v[i] for v in observed) for i in range(2))
    return old, new, observed


def read(path, browser=None):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if browser is not None:
        require(data.get("browser") == browser, "browser version mismatch")
    return summarize(data)


def controls(normal_path, slower_path):
    old, new, observed = read(normal_path)
    print(f"同一产物对照 {old:.4f} → {new:.4f} ms ({ratio(old,new):+.1%}), {observed}")
    require(ratio(old, new) <= LIMIT and ratio(new, old) <= LIMIT,
            "same artifact control exceeds 15% in either direction")
    old, new, observed = read(slower_path)
    print(f"注入慢路径对照 {old:.4f} → {new:.4f} ms ({ratio(old,new):+.1%}), {observed}")
    require(ratio(old, new) > LIMIT, "intentional slowdown escaped 15% gate")


class GateTests(unittest.TestCase):
    def fixture(self, old=.4, new=.4):
        def entry(value):
            return dict(pages=100, retained=100, warmup=WARMUP, clockMinMs=.005,
                        samples=[value] * SAMPLES)
        return dict(schema=1, browser="synthetic", samples=SAMPLES, warmup=WARMUP,
                    pairs=[{"order": ["new", "old"] if i % 2 else ["old", "new"],
                            "old": entry(old), "new": entry(new)} for i in range(PAIRS)])

    def test_equal(self):
        old, new, _ = summarize(self.fixture())
        self.assertLessEqual(ratio(old, new), LIMIT)

    def test_real_regression(self):
        for candidate in (.464, .6, 1.0):
            with self.subTest(candidate=candidate):
                old, new, _ = summarize(self.fixture(new=candidate))
                self.assertGreater(ratio(old, new), LIMIT)

    def test_below_limit(self):
        old, new, _ = summarize(self.fixture(new=.456))
        self.assertLessEqual(ratio(old, new), LIMIT)

    def test_faults_fail_closed(self):
        for key, value in (("pages", 99), ("clockMinMs", .1), ("samples", [.4]),
                           ("samples", [float("nan")] * SAMPLES)):
            data = self.fixture()
            data["pairs"][0]["new"][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                summarize(data)
        data = self.fixture()
        data["pairs"][1]["order"] = ["old", "new"]
        with self.assertRaises(ValueError):
            summarize(data)

    def test_p95_is_not_mean(self):
        samples = [.4] * (SAMPLES-7) + [.8] * 7
        self.assertEqual(p95(samples), .8)


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        unittest.main(argv=[sys.argv[0]])
    elif len(sys.argv) == 4 and sys.argv[1] == "--controls":
        controls(*sys.argv[2:])
    else:
        raise SystemExit("usage: layout_paired_gate.py --self-test | --controls SAME SLOW")
