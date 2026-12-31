"""Synthetic stage receipts. Does not import MLX, load weights, or log prompts."""
import json
import os
from pathlib import Path
from types import SimpleNamespace as Box
import sys
import threading
import time
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from local_ai import completion as worker


def verify():
    meter = worker.StageClock()
    fake = Box(runtime_check=lambda: None, MODELS={"qwen3": {"disable_thinking": True}},
               verify_model=lambda *args: None, configure_offline=lambda: None)
    tokenizer = Box(apply_chat_template=lambda *a, **kw: [42])
    outputs = iter(["1", "组织核对。", "1", MemoryError("do-not-log"), ValueError("do-not-log")])

    def stream(*args, **kwargs):
        value = next(outputs)
        if isinstance(value, Exception):
            raise value
        yield Box(text="", token=0, finish_reason=None)
        yield Box(text=value, token=1, finish_reason=None)
        yield Box(text="", token=2, finish_reason="stop")

    mlx = Box(load=lambda *a, **kw: (object(), tokenizer), stream_generate=stream)
    with patch.object(worker, "fixed_qwen", return_value=fake), patch.dict(
        sys.modules, {"mlx_lm": mlx, "mlx_lm.sample_utils": Box(make_sampler=lambda **kw: None)}
    ):
        choose = worker.make_chooser(Path("."), meter)
    args = (threading.Event(), time.monotonic()+3)
    meter.reset(time.monotonic())
    assert choose("函", "请协助核", ["实。"], *args) == 1
    vector = meter.reply(True, False, False)
    assert vector[0] == 1 and 0 <= vector[3] <= vector[5] and vector[4] == -1 and vector[6:] == [0, 0]
    grammar = worker.composition_grammar()
    group = grammar["groups"][0]
    meter.reset(time.monotonic())
    choose.compose("函", "请协助核", group, grammar, *args)
    vector = meter.reply(None, False, False)
    assert vector[0] == 2 and 0 <= vector[3] <= vector[4] <= vector[5] and vector[6] == 1
    assert meter.reply(None, False, True)[7] == 1 and meter.reply(None, True, False)[7] == 2

    read, write = os.pipe()
    back, reply = os.pipe()
    with os.fdopen(read, "rb", buffering=0) as src, os.fdopen(write, "wb", buffering=0) as dst, \
            os.fdopen(back, "rb", buffering=0) as feedback, os.fdopen(reply, "wb", buffering=0) as out:
        code = []
        thread = threading.Thread(target=lambda: code.append(worker.serve(
            src, out, choose, worker.catalog(), idle_seconds=1, meter=meter)), daemon=True)
        thread.start()
        assert json.loads(feedback.readline()) == {"ready": True}
        for n, expected in enumerate([0, 5, 3, 4]):
            item = {"id": f"{n:032x}", "kind": "函", "prefix": "请协助核" if n<3 else "身份证号码，"}
            dst.write((json.dumps(item)+"\n").encode())
            response = json.loads(feedback.readline())
            assert set(response) == {"id", "suffix", "stages"}
            values = response["stages"]
            assert len(values) == 8 and all(type(i) is int and -1 <= i <= 600000000 for i in values)
            assert values[7] == expected and values[0] == (1 if n<3 else 0), (n, values)
            assert (response["suffix"] is not None) == (expected == 0)
        dst.close()
        thread.join(2)
        assert code == [0]
    print("PASS simulated stream clock, first Han vs index, hot reuse, timeout, cancel, memory, error, privacy")


if __name__ == "__main__":
    verify()
