"""Independent synthetic fixture scoring and deterministic Core ML wire checks (no runtime claim)."""
import importlib.util
from pathlib import Path
import struct

base = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("doc_kind_model", base / "packaging/doc_kind_model.py")
model = importlib.util.module_from_spec(spec)
spec.loader.exec_module(model)
data = model.load()
wire = model.encode(data)
assert wire == model.encode(model.load()) and 300 < len(wire) < 2000


def fields(blob):
    def var():
        nonlocal i
        n = shift = 0
        while True:
            b = blob[i]
            i += 1
            n |= (b & 127) << shift
            if b < 128:
                return n
            shift += 7
    i = 0
    out = []
    while i < len(blob):
        k = var()
        tag, kind = k >> 3, k & 7
        if kind == 0:
            value = var()
        elif kind == 2:
            size = var()
            value = blob[i:i+size]
            i += size
        else:
            raise AssertionError("unexpected wire type")
        out.append((tag, value))
    return dict(out)


outer = fields(wire)
assert outer[1] == 4 and set(outer) == {1, 2, 500}
desc = fields(outer[2])
assert fields(desc[1])[1] == b"features" and fields(desc[10])[1] == b"scores"
assert fields(fields(fields(desc[1])[3])[5])[1] == bytes([19])
assert fields(fields(fields(desc[10])[3])[5])[1] == bytes([4])
net = fields(outer[500])
layer = fields(net[1])
assert net[5] == 1 and layer[2] == b"features" and layer[3] == b"scores"
inner = fields(layer[140])
assert inner[1] == 19 and inner[2] == 4
weights = struct.unpack("<76f", fields(inner[20])[1])
assert weights == tuple(v for row in data["weights"] for v in row)


def predict(text, relation):
    x = [int(any(p in text for p in g)) for g in data["groups"]] + [int(relation == n) for n in range(1, 4)]
    scores = [sum(v * w for v, w in zip(x, row)) for row in data["weights"]]
    order = sorted(range(4), key=lambda i: scores[i], reverse=True)
    top, second = order[:2]
    allowed = {0: range(4), 1: [0, 1], 2: [2], 3: [3]}
    if scores[top] < data["minimumScore"] or scores[top] - scores[second] < data["minimumMargin"] or not any(x[top*4:(top+1)*4]) or top not in allowed[relation]:
        return None
    return data["labels"][top]


fixtures = [
    ("拟申请增加专项经费，请予批准。", 1, "请示"),
    ("汇报工作进展、存在问题和下一步安排。", 1, "报告"),
    ("定于周五召开会议，请各部门按时参加。", 2, "通知"),
    ("商请贵单位协助提供资料，盼复。", 3, "函"),
    ("请予批准，同时汇报。", 1, None),
    ("请予批准", 3, None),
    ("今天天气很好", 0, None),
    ("", 1, None),
]
for text, relation, expected in fixtures:
    assert predict(text, relation) == expected, (text, predict(text, relation), expected)
print(f"Core ML model wire {len(wire)} bytes, 76 reviewed weights and {len(fixtures)} synthetic scoring cases passed; native inference not executed here")
