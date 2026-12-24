"""Opt-in persistent Qwen3 semantic suffix selector.

No document reads, network, or downloads. The model may select a vetted
suffix index or abstain, never generate content directly into the editor.
One verified model load per explicitly enabled worker session.
"""
from contextlib import redirect_stderr, redirect_stdout
import argparse
import importlib.util
import json
import os
from pathlib import Path
import queue
import re
import sys
import threading
import time

HERE = Path(__file__).resolve().parent
CATALOG = HERE / "completion_candidates.json"
MAX_LINE = 2048
MAX_PREFIX = 120
MAX_CHOICES = 32
IDLE_SECONDS = 300
REQUEST_SECONDS = 1.0
MAX_TOKENS = 12

# The exact same catalog is read by the native bridge from signed resources.
TEXT = re.compile(r"[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+")
SUFFIX = re.compile(r"[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+")
PRIVATE = re.compile(r"姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)")
IDENTIFIER = re.compile(r"[0-9a-f]{32}")


def catalog(path=CATALOG):
    raw = Path(path).read_bytes()
    if len(raw) > 8192:
        raise ValueError("catalog")
    data = json.loads(raw)
    if set(data) != {"version", "kinds", "phrases"} or data["version"] != 1:
        raise ValueError("catalog")
    kinds, phrases = data["kinds"], data["phrases"]
    if not isinstance(kinds, list) or not isinstance(phrases, list) or not 1 <= len(kinds) <= 32 or not 1 <= len(phrases) <= 64:
        raise ValueError("catalog")
    if any(not isinstance(k, str) or not SUFFIX.fullmatch(k) or len(k) > 12 for k in kinds):
        raise ValueError("catalog")
    if any(not isinstance(p, str) or not SUFFIX.fullmatch(p) or not 2 <= len(p) <= 32 or PRIVATE.search(p) for p in phrases):
        raise ValueError("catalog")
    if len(set(kinds)) != len(kinds) or len(set(phrases)) != len(phrases):
        raise ValueError("catalog")
    return data


def choices(document_kind, prefix, data):
    if document_kind not in data["kinds"] or not isinstance(prefix, str) or not 4 <= len(prefix) <= MAX_PREFIX or not TEXT.fullmatch(prefix) or PRIVATE.search(prefix):
        return []
    output = []
    for phrase in data["phrases"]:
        overlap = 0
        for n in range(min(len(phrase), len(prefix)), 1, -1):
            if prefix.endswith(phrase[:n]):
                overlap = n
                break
        if overlap == len(phrase):
            continue
        if overlap:
            suffix = phrase[overlap:]
        elif prefix.endswith(("，", "；", "：", "。")):
            suffix = phrase
        else:
            continue
        if 1 <= len(suffix) <= 32 and SUFFIX.fullmatch(suffix) and not prefix.endswith(suffix) and suffix not in output:
            output.append(suffix)
    return output[:MAX_CHOICES]


def strict_json(raw):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate")
            result[key] = value
        return result
    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique)


def serve(input_stream, output_stream, choose, data, idle_seconds=IDLE_SECONDS, request_seconds=REQUEST_SECONDS):
    """The injected chooser is only for the pure synthetic fixture.
    Production supplies one actual preloaded MLX model.
    """
    requests = queue.Queue(maxsize=1)
    lock = threading.Lock()
    shutdown = threading.Event()
    active = None
    bad = False

    def write(obj):
        output_stream.write((json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
        output_stream.flush()

    def reader():
        nonlocal active, bad
        try:
            while not shutdown.is_set():
                raw = input_stream.readline(MAX_LINE + 1)
                if not raw:
                    break
                if len(raw) > MAX_LINE or not raw.endswith(b"\n"):
                    raise ValueError("frame")
                item = strict_json(raw)
                if not isinstance(item, dict):
                    raise ValueError("frame")
                if set(item) == {"cancel"}:
                    ident = item["cancel"]
                    if not isinstance(ident, str) or not IDENTIFIER.fullmatch(ident):
                        raise ValueError("id")
                    with lock:
                        if active and active[0] == ident:
                            active[1].set()
                    continue
                if set(item) != {"id", "kind", "prefix"}:
                    raise ValueError("request")
                ident, kind, prefix = item["id"], item["kind"], item["prefix"]
                if not isinstance(ident, str) or not IDENTIFIER.fullmatch(ident) or not isinstance(kind, str) or not isinstance(prefix, str):
                    raise ValueError("request")
                if len(prefix) > MAX_PREFIX or kind not in data["kinds"]:
                    raise ValueError("bounds")
                cancel = threading.Event()
                with lock:
                    if active is not None:
                        raise ValueError("one request at a time")
                    active = (ident, cancel)
                requests.put_nowait((ident, kind, prefix, cancel, time.monotonic() + request_seconds))
        except (ValueError, UnicodeError, OSError, queue.Full):
            bad = True
        finally:
            shutdown.set()
            with lock:
                if active:
                    active[1].set()
            try:
                requests.put_nowait(None)
            except queue.Full:
                pass

    write({"ready": True})
    threading.Thread(target=reader, daemon=True).start()
    while not shutdown.is_set():
        try:
            item = requests.get(timeout=idle_seconds)
        except queue.Empty:
            break
        if item is None:
            break
        ident, kind, prefix, cancel, deadline = item
        options = choices(kind, prefix, data)
        selected = None
        if options and not cancel.is_set() and time.monotonic() < deadline:
            try:
                index = choose(kind, prefix, options, cancel, deadline)
                if type(index) is int and 1 <= index <= len(options) and not cancel.is_set() and time.monotonic() < deadline:
                    selected = options[index - 1]
            except Exception:
                # No original text, model output or error path leaves this process.
                selected = None
        with lock:
            if cancel.is_set() or time.monotonic() >= deadline:
                selected = None
            active = None
        if not shutdown.is_set():
            write({"id": ident, "suffix": selected})
    shutdown.set()
    return 1 if bad else 0


def fixed_qwen():
    # -I deliberately excludes arbitrary user modules. Import only the signed
    # sibling provider from its exact path, not PYTHONPATH or an external file.
    provider = HERE / "qwen.py"
    if provider.is_symlink() or not provider.is_file():
        raise ValueError("provider")
    spec = importlib.util.spec_from_file_location("letter_fixed_qwen", provider)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def completion_messages(kind, prefix, options):
    """Show the syntactic continuation, not an isolated fragment.

    The model sees the same bounded committed line and vetted candidates.
    Repeat at most its last 28 characters in each candidate preview, so
    incomplete words such as 核 + 实 are judged in context. No new inputs.
    """
    indexed = "\n".join(f"{i+1}：{prefix[-28:]}{value}" for i, value in enumerate(options))
    return [
        {"role":"system","content":"你是公文编辑器的下一词语选择器。候选列表展示已写文字接续之后的完整结果，不要把短小后缀独立判断。若其中一个结果能自然补齐当前未完成的表达或接续已有事项，选择该编号；若上下文不足、全部无关或不自然，选择0。例一：已写「请予以协」，候选1「请予以协调。」→1。例二：已写「已核实情况，请反馈」，候选1「已核实情况，请反馈处理建议。」、候选2「已核实情况，请反馈核实结果。」→2。例三：已写「今天的天气，」，候选1「今天的天气，请反馈核实结果。」→0。依据已经写出的明确事项比较各结果，不默认选择第一个。只输出数字编号或0。不更改原文、不添加新事实、不输出文字或思考。"},
        {"role":"user","content":"文种："+kind+"\n已写："+prefix+"\n拼接后的候选：\n"+indexed+"\n只输出编号或0。"}
    ]


def make_chooser(model_dir):
    qwen = fixed_qwen()
    qwen.runtime_check()
    manifest = qwen.MODELS["qwen3"]
    if manifest.get("disable_thinking") is not True:
        raise ValueError("nonthinking")
    qwen.verify_model(model_dir, manifest)
    qwen.configure_offline()
    from mlx_lm import load, stream_generate
    from mlx_lm.sample_utils import make_sampler
    model, tokenizer = load(str(model_dir.resolve()), trust_remote_code=False,
                            tokenizer_config={"trust_remote_code": False})
    sampler = make_sampler(temp=0.0)

    def choose(kind, prefix, options, cancel, deadline):
        # Model sees precisely one committed line prefix and finite vetted
        # options; no full drafts, cursor suffix, metadata or previous turns.
        messages = completion_messages(kind, prefix, options)
        tokens = tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=True, enable_thinking=False)
        if not isinstance(tokens, list) or not all(type(n) is int for n in tokens) or len(tokens) + MAX_TOKENS > 1536:
            return None
        if cancel.is_set() or time.monotonic() >= deadline:
            return None
        result, finish = "", None
        stream = stream_generate(model, tokenizer, prompt=tokens, max_tokens=MAX_TOKENS, sampler=sampler)
        try:
            for chunk in stream:
                if cancel.is_set() or time.monotonic() >= deadline or finish is not None or not isinstance(chunk.text, str):
                    return None
                result += chunk.text
                if len(result) > 12:
                    return None
                finish = chunk.finish_reason
        finally:
            stream.close()
        if finish != "stop" or not re.fullmatch(r"(?:0|[1-9][0-9]?)", result.strip()):
            return None
        return int(result.strip())
    return choose


def main(argv=None):
    parser = argparse.ArgumentParser(description="Fixed local Qwen3 semantic completion worker")
    parser.add_argument("--model-dir", required=True, type=Path)
    args = parser.parse_args(argv)
    out = sys.stdout.buffer
    try:
        # Keep third-party logging away from the protocol (including prompts).
        with open(os.devnull, "w") as sink, redirect_stdout(sink), redirect_stderr(sink):
            data = catalog()
            choose = make_chooser(args.model_dir)
            return serve(sys.stdin.buffer, out, choose, data)
    except Exception:
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
