"""Offline Qwen3 next-token experiment. Not imported by the application.

The pipe accepts only numbered, fixed synthetic edits. Never send clipboard,
editor, user dictionary, or document text to this executable.
"""
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import resource
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
SAMPLES = "6c77894206848340f85b87f1ea001bfa4e29fe873599fdb03faadcd64e0a89eb"
POSITIONS = (5, 6, 7, 8)
SEED = "车库照明故障，建议安排维修"
EDITS = (SEED, SEED + "人员", SEED + "人员排", SEED + "人员排查", SEED + "人员排查照",
         SEED + "人员排查照明", SEED + "人员排查照明线", SEED + "人员排查照明线路")
PINYIN = tuple("关于本次检修，" + part for part in ("", "我", "我们", "我们将", "我们将继续", "我们将继续核对"))


def eligible():
    if sys.platform != "darwin" or platform.machine() != "arm64" or os.getuid() == 0:
        return False
    if int(platform.mac_ver()[0].split(".")[0]) < 26:
        return False
    if not Path("/Library/LetterPR").is_dir() or os.stat("/dev/console").st_uid != os.getuid():
        return False
    if any(Path("/Library", name).exists() for name in ("LetterPerf", "LetterVM", "LetterRelease", "LetterRunner")):
        return False
    return (subprocess.check_output(["/usr/sbin/sysctl", "-n", "hw.model"]).startswith(b"VirtualMac")
            and subprocess.run(["/usr/bin/pgrep", "-x", "Runner.Worker"], stdout=subprocess.DEVNULL).returncode == 1)


def common(previous, current):
    """Keep only shared, committed tokens. Replay at least the last token."""
    keep = 0
    for a, b in zip(previous, current[:-1]):
        if a != b:
            break
        keep += 1
    return keep


def han(text):
    return text[0] if text and '\u3400' <= text[0] <= '\u9fff' else ""


class Direct:
    def __init__(self, folder):
        sys.path.insert(0, str(HERE.parents[2] / "local_ai"))
        import qwen
        qwen.runtime_check()
        qwen.verify_model(folder, qwen.MODELS["qwen3"])
        qwen.configure_offline()
        import mlx.core as mx
        mx.set_default_device(mx.cpu)
        from mlx_lm import load
        from mlx_lm.models.cache import make_prompt_cache, trim_prompt_cache
        self.mx = mx
        self.create = make_prompt_cache
        self.trim = trim_prompt_cache
        self.model, self.tokenizer = load(str(folder.resolve()), trust_remote_code=False,
                                          tokenizer_config={"trust_remote_code": False})
        # The VM has no GPU. Widen only floating point operations; leave all
        # 4-bit weight packs intact. Report this separately from Metal/BF16.
        self.model.set_dtype(mx.float32)
        mx.eval(self.model.parameters())
        self.clear()

    def clear(self):
        self.cache = None
        self.scope = None
        self.ids = ()

    def step(self, incoming):
        mx = self.mx
        raw = self.model(mx.array([incoming]), cache=self.cache)[0, -1]
        ids = mx.argpartition(-raw, kth=2)[:3]
        scores = raw[ids]
        mx.eval(ids, scores)
        return [i for _, i in sorted(zip(scores.tolist(), ids.tolist()), key=lambda x: (-x[0], x[1]))]

    def predict(self, prefix, scope):
        start = time.perf_counter_ns()
        if self.scope != scope or scope is None:
            self.clear()
        current = self.tokenizer.encode(prefix, add_special_tokens=False)
        if not 0 < len(current) <= 120:
            self.clear()
            raise ValueError("Unexpected synthetic token count")
        kept = common(self.ids, current)
        if not kept:
            self.cache = self.create(self.model)
        else:
            drop = len(self.ids) - kept
            if drop and self.trim(self.cache, drop) != drop:
                self.clear()
                raise RuntimeError("Unexpected KV length")
        self.scope = scope
        self.ids = current
        top = self.step(current[kept:])
        first = time.perf_counter_ns()
        decoded = [self.tokenizer.decode([token]) for token in top]
        options = [han(s) for s in decoded]
        # A token may end in a partial UTF-8 character. Finish that one
        # character greedily, then remove all speculative KV entries.
        extra = []
        if decoded[0].startswith('\ufffd'):
            emitted = [top[0]]
            for _ in range(2):
                first_id = self.step([emitted[-1]])[0]
                emitted.append(first_id)
                extra.append(first_id)
                text = self.tokenizer.decode(emitted)
                if text and not text.startswith('\ufffd'):
                    options[0] = han(text)
                    break
            if self.trim(self.cache, len(extra)) != len(extra):
                self.clear()
                raise RuntimeError("Speculative KV not removed")
        end = time.perf_counter_ns()
        if any(layer.offset != len(current) for layer in self.cache):
            self.clear()
            raise RuntimeError("KV mismatch")
        return dict(ids=top, next=options, tokens=len(current), reused=kept, extra=len(extra),
                    tokenUs=(first - start) // 1000, decodedUs=(end - start) // 1000)


def emit(data):
    print(json.dumps(data, ensure_ascii=False, separators=(",", ":")), flush=True)


def paired(direct, framed=False):
    data = (HERE / "fixed12.json").read_bytes()
    if hashlib.sha256(data).hexdigest() != SAMPLES:
        raise RuntimeError("Synthetic corpus changed")
    cases = json.loads(data)
    # Supply only the prefix. Alternate order and clear the cache between arms.
    for index, sentence in enumerate(cases):
        for reuse in ((True,) if framed else ((False, True) if index % 2 == 0 else (True, False))):
            direct.clear()
            for pos in POSITIONS:
                prefix = ("工作联系函\n正文：" if framed else "") + sentence[:pos]
                row = direct.predict(prefix, index if reuse else None)
                emit(dict(case=index, pos=pos, mode="framed" if framed else ("kv" if reuse else "full"),
                          expected=sentence[pos], **row))
    direct.clear()


def pipe(direct):
    # No arbitrary prompt interface. Index 0 is used only to seed the
    # synthetic editor. Reject invalid, overlong, and trailing data.
    emit(dict(ready=True))
    while True:
        line = sys.stdin.buffer.readline(16)
        if line in (b"", b"stop\n"):
            direct.clear()
            return
        if not re.fullmatch(rb"(?:[0-9]|1[0-3])\n", line):
            raise ValueError("Expected synthetic edit number")
        index = int(line)
        if index in (0, len(EDITS)):
            direct.clear()
        if index < len(EDITS):
            row = direct.predict(EDITS[index], "one-window")
        else:
            row = direct.predict("工作联系函\n正文：" + PINYIN[index-len(EDITS)], "pinyin")
        emit(dict(index=index, **row))


def main():
    if sys.argv[1:] not in (["paired"], ["framed"], ["pipe"]) or not eligible():
        raise SystemExit("Dedicated idle Apple Silicon PR VM required")
    before = time.perf_counter_ns()
    direct = Direct(Path.cwd() / "models")
    loaded = time.perf_counter_ns()
    warmup = direct.predict("临时供电设备", None)
    direct.clear()
    print(json.dumps(dict(backend="Qwen3-1.7B-4bit mlx-cpu-fp32", loadUs=(loaded-before)//1000,
                          warmupUs=warmup["decodedUs"])), file=sys.stderr, flush=True)
    if sys.argv[1] == "pipe":
        pipe(direct)
    else:
        paired(direct, framed=sys.argv[1] == "framed")
    used = resource.getrusage(resource.RUSAGE_SELF)
    print(json.dumps(dict(cpuSeconds=used.ru_utime+used.ru_stime,
                          peakProcessBytes=used.ru_maxrss)), file=sys.stderr)


if __name__ == "__main__":
    main()
