"""Build the reviewed tiny linear Core ML scoring model without external dependencies.

Only the documented Core ML protobuf fields necessary for a rank-1 float32
input/output and one fixed InnerProduct layer are encoded. The sole source of
weights is DocKindModel.json; no downloads, training data, custom operators,
or model executables. Format reference:
https://apple.github.io/coremltools/mlmodel/Format/Model.html
https://apple.github.io/coremltools/mlmodel/Format/FeatureTypes.html
https://apple.github.io/coremltools/mlmodel/Format/NeuralNetwork.html
"""
import argparse
import json
from pathlib import Path
import struct


SOURCE = Path(__file__).with_name("DocKindModel.json")


def load(source=SOURCE):
    data = json.loads(Path(source).read_text(encoding="utf-8"))
    assert data["version"] == 1 and data["labels"] == ["请示", "报告", "通知", "函"]
    assert len(data["groups"]) == 16 and all(g and all(isinstance(p, str) and p for p in g) for g in data["groups"])
    assert len(data["weights"]) == 4 and all(len(row) == 19 and all(type(x) is int and -8 <= x <= 8 for x in row) for row in data["weights"])
    assert data["minimumScore"] == 3 and data["minimumMargin"] == 2
    return data


def varint(number):
    assert number >= 0
    result = bytearray()
    while number >= 128:
        result.append((number & 127) | 128)
        number >>= 7
    result.append(number)
    return bytes(result)


def integer(tag, number):
    return varint(tag << 3) + varint(number)


def field(tag, payload):
    return varint((tag << 3) | 2) + varint(len(payload)) + payload


def string(tag, value):
    return field(tag, value.encode("utf-8"))


def feature(name, size):
    # FeatureDescription.type -> FeatureType.multiArrayType ->
    # ArrayFeatureType.shape (packed), dataType = FLOAT32.
    array_type = field(1, varint(size)) + integer(2, 65568)
    return string(1, name) + field(3, field(5, array_type))


def encode(data):
    description = field(1, feature("features", 19)) + field(10, feature("scores", 4))
    weights = b"".join(struct.pack("<f", value) for row in data["weights"] for value in row)
    # Core ML specification 4, exact rank mapping. WeightParams.floatValue
    # is the packed float32 vector, row-major [outputChannels,inputChannels].
    inner = integer(1, 19) + integer(2, 4) + field(20, field(1, weights))
    layer = string(1, "reviewed_linear_scores") + string(2, "features") + string(3, "scores") + field(140, inner)
    network = field(1, layer) + integer(5, 1)
    return integer(1, 4) + field(2, description) + field(500, network)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_bytes(encode(load()))


if __name__ == "__main__":
    main()
