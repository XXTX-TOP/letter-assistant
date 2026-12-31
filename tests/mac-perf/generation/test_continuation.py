"""Synthetic, offline worker checks. No model load, UI, subprocess or document."""
import importlib.util
import json
from pathlib import Path
import queue
import socket
import subprocess
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[3]
SPEC = importlib.util.spec_from_file_location("continuation", ROOT / "local_ai/continuation.py")
worker = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(worker)
common = worker.sibling()
KIND = "工作联系函"
SCOPE = ("a" * 32, KIND, "body")


def job(number, **changes):
    return dict({"id": f"{number:032x}", "scope": SCOPE[0], "kind": KIND,
                 "field": "body", "prefix": "请核对"}, **changes)


class TokenModel(worker.Model):
    """Exercise the real generation loop and cache ownership, replacing MLX only."""
    def __init__(self):
        self.metal = False
        self.model = None
        self.tokenizer = self
        self.prompts = []
        self.trims = []
        self.top = [90, 91, 90, 92]
        self.clear()

    def encode(self, text, *, add_special_tokens):
        if add_special_tokens:
            raise AssertionError("special prompt tokens")
        assert text.startswith(("工作联系函\n正文：","工作联系函\n主题：","通知\n主题："))
        text = text.split("：",1)[1]
        # Extending 核 to 核对 changes a token that was already encoded.
        return {"请": [1], "请核": [1, 2], "请核对": [1, 3],
                "请核对稿": [1, 3, 4]}.get(text, [7, 8])

    def decode(self, ids):
        if ids == [98, 99]:
            return "资料"
        return "".join({90: "目录", 91: "资料", 92: "已完成", 93: "内容",
                        94: "。", 98: "\ufffd", 99: "。"}[t] for t in ids)

    def create(self, model):
        return [SimpleNamespace(offset=0, tokens=[]) for _ in range(2)]

    def trim(self, cache, count):
        self.trims.append(count)
        for layer in cache:
            del layer.tokens[-count:]
            layer.offset -= count
        return count

    def step(self, incoming, width):
        if width == 8:
            self.prompts.append((list(self.cache[0].tokens), list(incoming)))
        for layer in self.cache:
            layer.tokens.extend(incoming)
            layer.offset += len(incoming)
        if width == 8:
            return self.top
        return [{90: 93, 98: 99}.get(incoming[-1], 94)]


class RecordModel(TokenModel):
    """Two real decision points, synthetic logits. No learned or fixed phrase bank."""
    def __init__(self, following=("，", "。", "情况")):
        super().__init__()
        self.top = list(range(100, 108))
        self.words = dict(enumerate(("备", "套", "，", "整", "、", "\n", "了", "至"), 100))
        self.words.update(enumerate(following, 110))
        self.following = list(range(110, 110+len(following)))
        self.visited = []

    def decode(self, ids):
        return "".join(self.words.get(k, "。") for k in ids)

    def _probe_noun(self, token):
        self.visited.append(token)
        super().step([token], 1)
        return self.following


class PublicStarts(TokenModel):
    """Each public field favors different tokens. No list reaches generate()."""
    def __init__(self):
        super().__init__()
        self.metal = True

    def encode(self, text, *, add_special_tokens):
        label, body = text.split("：", 1)
        key = 81 if label.endswith("正文") else 82
        if body == "并":
            return [key, 84]  # merge across the label divider
        return [key, 83] + list(map(ord, body))

    def decode(self, ids):
        if len(ids) == 1 and ids[0] > 255:
            return chr(ids[0])
        return super().decode(ids)

    def step(self, incoming, width):
        result = super().step(incoming, width)
        if width == 8:
            lead = "审查拟核严" if self.ids[0] == 81 else "递交检验函"
            self.edges = {2: [(20, 90)] + [(10-i, ord(k)) for i, k in enumerate(lead)]}
            self.edges.setdefault(len(self.ids), [])
            if self.ids[0] == 82:
                result = [91, 90, 92]
        return result


class WordStarts(PublicStarts):
    """Small public distributions for testing word starts with and without spare slots."""
    pieces = {110: "现将", 111: "有关", 112: "敬请", 113: "确认", 114: "如需", 115: "随附",
              116: "电话", 117: "批复", 118: "合格", 119: "开票", 120: "退回"}

    def encode(self, text, *, add_special_tokens):
        seq = super().encode(text, add_special_tokens=add_special_tokens)
        key = text.split("：", 1)[1]
        # One public piece tokenizes differently after a field separator.
        if key == "批复":
            return [seq[0], 85]
        if key == "退回":
            return seq
        return next((seq[:2] + [t] for t, word in self.pieces.items() if word == key), seq)

    def decode(self, ids):
        if len(ids) == 1 and ids[0] in self.pieces:
            return self.pieces[ids[0]]
        return super().decode(ids)

    def step(self, incoming, width):
        result = super().step(incoming, width)
        if width == 8:
            first = (110, 112, 114) if self.ids[0] == 81 else (111, 115, 119)
            stream = [116, 118, 117, 120, first[0], *map(ord, "审查拟核"), *first[1:]]
            self.edges[2] = [(30-i, t) for i, t in enumerate(stream)]
        return result


class Pipe:
    """The real reader thread waits for each end before seeing the next input."""
    def __init__(self, *records):
        self.input = queue.Queue()
        self.records = iter(records)
        self.output = []

    def feed(self, record):
        self.input.put(b"" if record is None else (json.dumps(record) + "\n").encode())

    def readline(self, limit):
        try:
            return self.input.get(timeout=2)
        except queue.Empty as exc:
            raise OSError("test channel stalled") from exc

    def write(self, line):
        if not line.endswith(b"\n") or line.count(b"\n") != 1:
            raise AssertionError("one JSON frame per write")
        item = json.loads(line)
        self.output.append(item)
        if item.get("ready") or item.get("phase") == "end":
            self.feed(next(self.records, None))
        return len(line)

    def flush(self):
        pass


class ContinuationTests(unittest.TestCase):
    def setUp(self):
        # In this fixture a load or outbound call is a failure, even if caught.
        for obj, attr in ((common, "fixed_qwen"), (socket, "socket"), (socket, "getaddrinfo"),
                          (socket, "create_connection"), (subprocess, "Popen")):
            stub = patch.object(obj, attr, side_effect=AssertionError(attr))
            spy = stub.start()
            self.addCleanup(stub.stop)
            self.addCleanup(spy.assert_not_called)

    def run_worker(self, model, pipe, status=0):
        self.assertEqual(worker.serve(common, model, {KIND, "通知"}, pipe, pipe, idle=3), status)
        self.assertEqual(pipe.output[0], {"ready": True})
        self.assertEqual((model.scope, model.cache, model.ids), (None, None, ()))
        for item in pipe.output[1:]:
            self.assertEqual(set(item), {"id", "phase", "options", "timing"})
            timing = item["timing"]
            self.assertEqual(len(timing), 6)
            self.assertTrue(all(type(x) is int and x >= 0 for x in timing))
            self.assertLessEqual(timing[1], max(0, timing[0] - 1))
            self.assertLessEqual(timing[2], timing[3])
            self.assertEqual(timing[4], 0)
        return [(x["id"], x["phase"], x["options"]) for x in pipe.output[1:]]

    def test_long_prefill_limits_only_the_verified_output_layer(self):
        calls = []
        class States:
            def __getitem__(self, item):
                calls.append(("slice", item))
                return "tail"

        class Trunk:
            def __init__(self):
                self.embed_tokens = SimpleNamespace(as_linear=self.project)
            def __call__(self, batch, cache):
                calls.append(("kv", len(batch[0]), cache))
                return States()
            def project(self, state):
                calls.append(("project", state))
                return ["projected"]

        class Model:
            __module__ = "mlx_lm.models.qwen3"
            def __call__(self, batch, cache):
                calls.append(("standard", len(batch[0]), cache))
                return ["all"]

        n = worker.Model.__new__(worker.Model)
        n.model = Model()
        n.cache = object()
        n.model.args = SimpleNamespace(tie_word_embeddings=True, hidden_size=2048,
                                       num_hidden_layers=28, vocab_size=151936)
        n.model.model = Trunk()
        n.mx = SimpleNamespace(array=lambda x: x)
        def supported(metal=True, version="0.32.2"):
            return n._supports_prefill(n.model, metal, version)
        self.assertFalse(supported(metal=False))
        self.assertFalse(supported(version="unknown"))
        n.model.args.tie_word_embeddings = False
        self.assertFalse(supported())
        n.model.args.tie_word_embeddings = True
        n.model.args.vocab_size = 1024
        self.assertFalse(supported())
        n.model.args.vocab_size = 151936
        n._tied_prefill = supported()
        self.assertTrue(n._tied_prefill)
        for size in (48, 65, 256):
            calls.clear()
            self.assertEqual(n._scores(list(range(size)), 8), "projected")
            self.assertEqual(calls, [("kv", size, n.cache),
                ("slice", (slice(None), slice(-16, None), slice(None))),
                ("project", "tail")])
        for size, width in ((1, 8), (47, 8), (48, 1)):
            calls.clear()
            self.assertEqual(n._scores(list(range(size)), width), "all")
            self.assertEqual(calls, [("standard", size, n.cache)])
        n._tied_prefill = False
        self.assertEqual(n._scores(list(range(48)), 8), "all")
        n._tied_prefill = True
        calls.clear()
        n.model.model.embed_tokens.as_linear = lambda _: 1/0
        with self.assertRaises(ZeroDivisionError):
            n._scores(list(range(49)), 8)
        self.assertEqual([event[0] for event in calls], ["kv", "slice"])

    def test_public_frame_is_consumed_once_and_not_user_reuse(self):
        class Framed(TokenModel):
            def encode(self, text, *, add_special_tokens):
                label, body = text.split("：", 1)
                frame = [81 if label.endswith("正文") else 82, 83]
                if body == "并":
                    return [frame[0], 84]  # new token absorbs the final separator
                return frame + [ord(letter) for letter in body]

        for field, symbol in (("title", 82), ("body", 81)):
            model = Framed()
            model.prime()
            self.assertIsNone(model.scope)
            self.assertIsNone(model.cache)
            current = (SCOPE[0], KIND, field)
            got, times = model.generate("核", current, threading.Event(), float("inf"), lambda *_: None)
            self.assertEqual(model.prompts[-1], ([symbol, 83], [ord("核")]))
            self.assertEqual(times[:2], [3, 0])
            self.assertEqual(got, ["目录", "资料", "目录内容"])
            self.assertEqual(model.cache[0].tokens, [symbol, 83, ord("核")])
            _, times = model.generate("核对", current, threading.Event(), float("inf"), lambda *_: None)
            self.assertEqual(times[:2], [4, 3])
            for other in (("b"*32, KIND, field), ("b"*32, KIND, "body" if field=="title" else "title")):
                model.generate("请", other, threading.Event(), float("inf"), lambda *_: None)
                self.assertEqual(model.prompts[-1][0], [])

        for reason in ("expiry", "retokenize", "other kind", "cancelled"):
            model = Framed()
            model.prime()
            cancel = threading.Event()
            if reason == "expiry":
                model.clear()
            if reason == "cancelled":
                cancel.set()
                got, _ = model.generate("核", SCOPE, cancel, float("inf"), lambda *_: None)
                self.assertFalse(got)
                cancel.clear()
            text = "并" if reason=="retokenize" else "请"
            ctx = (SCOPE[0], "通知", "body") if reason=="other kind" else SCOPE
            model.generate(text, ctx, cancel, float("inf"), lambda *_: None)
            self.assertEqual(model.prompts[-1][0], [], reason)

    def test_one_public_lookahead_before_kv_and_replay(self):
        for field, first in (("body", "目录"), ("title", "资料")):
            model = PublicStarts()
            model.prime()
            self.assertEqual([len(seed[3]) for seed in model._initial.values()], [8, 8])
            self.assertTrue(all(layer.offset == 2 for seed in model._initial.values() for layer in seed[1]))
            scope = (SCOPE[0], KIND, field)
            delivered = []
            def report(options, times):
                delivered.append((options, len(model.prompts), times[:2]))
            count = len(model.prompts)
            result, _ = model.generate("核", scope, threading.Event(), float("inf"), report)
            self.assertEqual(delivered, [([first, "资料" if field=="body" else "目录"], count, [3, 0])])
            self.assertEqual(len(model.prompts), count + 1)
            self.assertEqual(model.cache[0].tokens, model.ids)
            self.assertEqual(model._initial, {})
            fresh = PublicStarts()
            cold, _ = fresh.generate("核", scope, threading.Event(), float("inf"), lambda *_: None)
            self.assertEqual(result, cold)
            model.generate("核对", scope, threading.Event(), float("inf"), report)
            self.assertEqual(delivered[-1][1:], (count+2, [4, 3]))
            model.generate("核", ("b"*32, KIND, field), threading.Event(), float("inf"), report)
            self.assertEqual(delivered[-1][1:], (count+3, [3, 0]))

    def test_word_start_uses_only_spare_rows_after_a_full_token_match(self):
        for field, key, expected in (("body", "现将", {110, 112, 114}),
                                     ("title", "有关", {111, 115, 119})):
            model = WordStarts()
            model.prime()
            firsts = model._initial[model._label(KIND, field)]
            self.assertEqual(set(firsts[3]), set(map(ord, "审查拟核")) | expected)
            self.assertTrue(all(layer.tokens == firsts[0] for layer in firsts[1]))
            self.assertLessEqual(len(model.prompts), 2 + 16)
            before, received = len(model.prompts), []
            scope = (SCOPE[0], KIND, field)
            def reply(options, times):
                received.append((options, len(model.prompts), times[:2]))
            result, _ = model.generate(key, scope, threading.Event(), float("inf"), reply)
            self.assertEqual(received[0][1:], (before, [3, 0]))
            self.assertEqual(len(model.prompts), before + 1)
            self.assertTrue(all(layer.tokens == model.ids for layer in model.cache))
            self.assertFalse(model._initial)
            cold = WordStarts()
            fresh = []
            full, _ = cold.generate(key, scope, threading.Event(), float("inf"),
                                    lambda words, _: fresh.append(words))
            self.assertEqual((received[0][0], result), (fresh[0], full))

    def test_word_start_cannot_use_a_foreign_label_or_retokenized_key(self):
        for text, field, kind in [("有关", "body", KIND), ("现将", "title", KIND),
                                  ("批复", "body", KIND), ("退回", "body", KIND),
                                  ("有关", "title", "通知"), ("现将核", "body", KIND)]:
            model = WordStarts()
            model.prime()
            before, seen = len(model.prompts), []
            model.generate(text, (SCOPE[0], kind, field), threading.Event(), float("inf"),
                           lambda *_: seen.append(len(model.prompts)))
            self.assertEqual(seen, [before + 1], (field, text))

    def test_word_start_cancellation_clears_the_public_row_and_prefix(self):
        model = WordStarts()
        model.prime()
        stop = threading.Event()
        before = len(model.prompts)
        values, _ = model.generate("现将", SCOPE, stop, float("inf"), lambda *_: stop.set())
        self.assertTrue(stop.is_set())
        self.assertEqual(values, [])
        self.assertEqual(len(model.prompts), before)
        self.assertEqual((model._initial, model.ids, model.cache, model.edges), ({}, (), None, {}))

    def test_full_single_character_budget_is_preserved_and_remaining_rows_are_bounded(self):
        class Spread(WordStarts):
            def step(self, incoming, width):
                top = super().step(incoming, width)
                if width == 8:
                    lead = self.first_keys[self.ids[0]]
                    stream = [110, 111, 112, 114, 115, 119, *map(ord, lead)]
                    self.edges[2] = [(40-i, t) for i, t in enumerate(stream)]
                return top

        for other, free in (("递交检验", 0), ("递交检核", 1), ("审查拟核", 4)):
            model = Spread()
            model.first_keys = {81: "审查拟核", 82: other}
            model.prime()
            expected = set(map(ord, "审查拟核" + other)) | set([110, 111, 112, 114][:free])
            self.assertEqual(len(model.prompts), 18)
            for ids, layers, _, starts in model._initial.values():
                self.assertEqual(set(starts), expected)
                self.assertTrue(all(layer.tokens == ids for layer in layers))

    def test_no_word_preparation_on_cpu_or_before_opt_in(self):
        model = WordStarts()
        self.assertEqual(model.prompts, [])
        model.metal = False
        model.prime()
        self.assertEqual(len(model.prompts), 2)
        self.assertTrue(all(not s[3] for s in model._initial.values()))

    def test_public_probe_records_hits_without_changing_the_replay(self):
        probe = importlib.util.spec_from_file_location("first_input", Path(__file__).with_name("first_input.py"))
        check = importlib.util.module_from_spec(probe)
        probe.loader.exec_module(check)
        for text, single, hit in [("现将", True, True), ("退回", False, False), ("有关", True, False)]:
            model = WordStarts()
            model.prime()
            count = len(model.prompts)
            self.assertEqual(check.start_plan(model, KIND, "body", text),
                             dict(singleToken=single, precomputed=hit, publicRows=14, fieldRows=7))
            self.assertEqual(len(model.prompts), count)
            seen = []
            got, _ = model.generate(text, SCOPE, threading.Event(), float("inf"),
                                    lambda words, _: seen.append(words))
            check.verify_replay(model, worker, text, SCOPE, seen[0], got)
            with self.assertRaisesRegex(RuntimeError, "replay mismatch"):
                check.verify_replay(model, worker, text, SCOPE, [], got)
            with self.assertRaisesRegex(RuntimeError, "replay mismatch"):
                check.verify_replay(model, worker, text, SCOPE, seen[0], [])

    def test_unpredicted_retokenized_and_expired_starts_must_infer(self):
        for key, kind, expired in (("函", KIND, False), ("并", KIND, False), ("核实", KIND, False),
                                   ("核", "通知", False), ("核", KIND, True)):
            model = PublicStarts()
            model.prime()
            if expired:
                model.clear()
            count, arrived = len(model.prompts), []
            model.generate(key, (SCOPE[0], kind, "body"), threading.Event(), float("inf"),
                           lambda *_: arrived.append(len(model.prompts)))
            self.assertEqual(arrived, [count+1], (key, kind, expired))

    def test_cancel_after_public_reply_never_uses_unadvanced_cache(self):
        model = PublicStarts()
        model.prime()
        count, cancel = len(model.prompts), threading.Event()
        result, _ = model.generate("核", SCOPE, cancel, float("inf"), lambda *_: cancel.set())
        self.assertTrue(cancel.is_set())
        self.assertFalse(result)
        self.assertIsNone(model.cache)
        self.assertEqual(len(model.prompts), count)
        model.generate("核准", SCOPE, threading.Event(), float("inf"), lambda *_: None)
        self.assertEqual(model.prompts[-1][0], [])

    def test_public_reply_never_appends_a_divergent_replay(self):
        model = PublicStarts()
        model.prime()
        model.top = [91, 90]
        arrived = []
        result, _ = model.generate("核", SCOPE, threading.Event(), float("inf"),
                                   lambda v, _: arrived.append(v))
        self.assertEqual(arrived, [["目录", "资料"]])
        self.assertFalse(result)
        self.assertIsNone(model.cache)

    def test_retokenize_delete_repeat_and_discard_speculation(self):
        model = TokenModel()
        for prefix, kept, incoming in [("请核", [], [1, 2]), ("请核对", [1], [3]),
                                        ("请核对稿", [1, 3], [4]), ("请核对", [1], [3]),
                                        ("请核对", [1], [3]), ("请", [], [1])]:
            first = []
            options, metrics = model.generate(prefix, SCOPE, threading.Event(), float("inf"),
                                              lambda words, _: first.append(words))
            self.assertEqual(first, [["目录", "资料"]])
            self.assertEqual(options, ["目录", "资料", "目录内容"])
            self.assertEqual(model.prompts[-1], (kept, incoming))
            self.assertEqual(metrics[:2], [len(kept + incoming), len(kept)])
            for layer in model.cache:
                self.assertEqual(layer.tokens, kept + incoming)
                self.assertEqual(layer.offset, len(model.ids))
        self.assertIn(2, model.trims)

    def test_caret_inside_a_higher_scoring_token(self):
        model = TokenModel()
        model.ids = [110, 111]
        pieces = {110:"现场", 111:"清", 112:"清点", 113:"清理", 114:"清扫", 115:"估计",
                  116:"清单编号", 117:"清单", 118:"清单已确认", 119:"清单。"}
        model.tokenizer = SimpleNamespace(decode=lambda ids: pieces[ids[0]])
        model.edges = {1:[(11,115), (10,112), (9,113), (8,111), (7,114)]}
        direct = ["洁", "除"]
        self.assertEqual(model.inside_token("现场清",direct), ["点","洁","理"])
        self.assertEqual(model.inside_token("现场核",direct), direct)
        model.edges[1] = [(11,111), (10,112)]
        self.assertEqual(model.inside_token("现场清",direct), direct)
        model.edges[1] = [(11,116), (10,118), (9,119), (8,117)]
        self.assertEqual(model.inside_token("现场清",direct), ["单","洁","除"])
        model.clear()
        self.assertEqual(model.edges,{})
        self.assertEqual(model.inside_token("现场清",direct),direct)

    def test_compound_survives_two_committed_pieces(self):
        # The same local model can encode a partly typed word in two
        # pieces and the complete word in just one. No previous reply needed.
        model = TokenModel()
        pieces = {1: "正", 2: "文", 3: "供", 4: "水", 5: "供水管网", 6: "供水管道",
                  7: "供水。", 8: "供水已恢复", 9: "水泵房", 10: "供水"}
        model.tokenizer = SimpleNamespace(decode=lambda ids: "".join(pieces[i] for i in ids))
        direct = ["方案", "计划", "时间"]
        model.ids = [1, 2, 3, 4]
        model.edges = {2: [(12, 7), (11, 8), (10, 5), (9, 6), (8, 3)], 3: [(9, 4)]}
        self.assertEqual(model.inside_token("核对供水", direct), ["管网", "方案", "管道"])
        self.assertEqual(model.inside_token("核对排水", direct), direct)
        model.edges[3] = [(13, 9), (11, 4)]
        # A stronger partial token at the nearest boundary still wins.
        self.assertEqual(model.inside_token("核对供水", direct)[0], "泵房")
        model.ids = [1, 2, 10]
        model.edges = {2: [(11, 10), (10, 5), (9, 6)]}
        # A shorter token with a higher score wins against a longer one.
        # Keep the latter as an alternative instead of discarding the word.
        self.assertEqual(model.inside_token("核对供水", direct), ["方案", "管网", "计划"])
        self.assertEqual(direct, ["方案", "计划", "时间"])

    def test_compound_respects_shortlist_and_direct_choices(self):
        model = TokenModel()
        pieces = {1: "请", 2: "供水", 3: "供水管网", 4: "供", 5: "水", 6: "供水管道",
                  7: "供\ufffd", 8: "\ufffd水"}
        pieces.update({n: "其他" for n in range(10, 18)})
        model.tokenizer = SimpleNamespace(decode=lambda ids: "".join(pieces[i] for i in ids))
        direct = ["方案", "时间"]
        model.ids = [1, 2]
        model.edges = {1: [(10, 2), (8, 3)]}
        self.assertEqual(model.inside_token("请供水", []), [])
        self.assertEqual(model.inside_token("请供水", ["管网", "方案"]), ["管网", "方案"])
        model.edges[1] = [(20, 2)] + [(n, n) for n in range(17, 10, -1)] + [(9, 3)]
        self.assertEqual(model.inside_token("请供水", direct), direct)
        model.ids = [1, 4, 5]
        model.edges = {1: [(n, n) for n in range(17, 9, -1)] + [(8, 6)], 2: [(10, 5)]}
        self.assertEqual(model.inside_token("请供水", direct), direct)
        model.ids = [1, 7, 8]
        model.edges = {1: [(10, 3)], 2: [(10, 8)]}
        self.assertEqual(model.inside_token("请供水", direct), direct)

    def test_compound_filters_both_join_and_scope(self):
        model = TokenModel()
        pieces = {1: "请", 2: "复", 3: "核", 4: "复核已完成", 5: "复核编号",
                  6: "复核五日", 7: "复核中", 8: "复核\ufffd", 9: "复核通过"}
        model.ids = [1, 2, 3]
        model.edges = {1: [(11, 4), (10, 5), (9, 6), (8, 8), (7, 9), (6, 2)], 2: [(8, 3)]}
        model.tokenizer = SimpleNamespace(decode=lambda ids: "".join(pieces[i] for i in ids))
        self.assertEqual(model.inside_token("请复核", []), [])
        model.edges[1].insert(5, (6.5, 7))
        self.assertEqual(model.inside_token("请复核", []), ["中"])
        self.assertEqual(model.inside_token("核", []), [])
        model.clear()
        self.assertEqual(model.inside_token("请复核", []), [])

    def test_compound_append_backspace_replays_only_missing_rows(self):
        class Window(TokenModel):
            def encode(self, text, **kwargs):
                return list(map(ord, text))

            def decode(self, ids):
                if ids == [95]:
                    return "供水管网"
                if len(ids) == 1 and ids[0] > 255:
                    return chr(ids[0])
                return super().decode(ids)

            def step(self, incoming, width):
                result = super().step(incoming, width)
                if width != 1:
                    tokens = [[95, 90] if t == ord("查") else [90, 91]
                              for t in incoming[-worker.EDGE_ROWS:]]
                    self._record_edges(tokens, [[4, 2]] * len(tokens))
                return result

        def ask(model, text, scope=SCOPE):
            first = []
            options, timings = model.generate(text, scope, threading.Event(), float("inf"),
                                             lambda words, _: first.append(words))
            depth = len(model.ids)
            self.assertEqual(sorted(model.edges), [depth-2, depth-1, depth])
            self.assertEqual(model.cache[0].tokens, model.ids)
            return first, options, timings[1]

        m = Window()
        for text in ("请查", "请查供", "请查供水", "请查供水项目", "请查供水", "请看供水"):
            first, words, kept = ask(m, text)
            self.assertEqual((first, words), ask(Window(), text)[:2])
            if text == "请查供水":
                self.assertEqual(first[0][0], "管网")
                self.assertGreater(kept, 0)
            if text == "请看供水":
                self.assertNotIn("管网", words)
        self.assertEqual(ask(m, "请查供水", ("b"*32, KIND, "body"))[2], 0)

    def test_first_input_probe_checks_each_revision_window(self):
        # The reference and the candidate use exactly the same measuring script.
        spec = importlib.util.spec_from_file_location("first_input", Path(__file__).with_name("first_input.py"))
        probe = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(probe)

        class Fixture:
            def __init__(self, rows, width=256, offset=0):
                self.rows, self.width, self.offset = rows, width, offset

            def prime(self):
                self.clear()

            def clear(self):
                self.edges = {}

            def generate(self, text, *_):
                size = len(text) + 4
                self.cache = [SimpleNamespace(offset=size)]
                self.edges = {d+self.offset: [None]*self.width for d in range(size-self.rows+1, size+1)}
                return [], [size, 0, 1, 2]

        reference = SimpleNamespace(eligible=worker.eligible, LIFETIME=worker.LIFETIME)
        self.assertEqual(worker.EDGE_ROWS, 3)
        for version, rows in ((reference, 2), (worker, 3)):
            with self.subTest(rows=rows):
                valid = probe.check_boundaries(version, common, Fixture(rows))
                self.assertEqual([row["equal"] for row in valid], [14, 14])
                self.assertEqual([row["scoreRows"] for row in valid], [rows, rows])
                for bad in (Fixture(5-rows), Fixture(rows, 255), Fixture(rows, offset=-1)):
                    with self.assertRaisesRegex(RuntimeError, "prediction boundaries|score window"):
                        probe.check_boundaries(version, common, bad)
        with self.assertRaisesRegex(RuntimeError, "score window"):
            probe.check_boundaries(SimpleNamespace(EDGE_ROWS=2), common, Fixture(2))

    def test_reset_on_inconsistent_cache_layer(self):
        model = TokenModel()
        model.generate("请核对", SCOPE, threading.Event(), float("inf"), lambda *_: None)
        model.cache[1].offset += 1
        with self.assertRaises(RuntimeError):
            model.reset_to(1)
        self.assertEqual((model.scope, model.cache, model.ids), (None, None, ()))

    def test_scope_kind_field_changes_start_cold(self):
        model = TokenModel()
        records = [job(1), job(2), job(3, scope="b"*32), job(4, scope="b"*32, field="title"),
                   job(5, scope="b"*32, field="title", kind="通知"), job(6)]
        pipe = Pipe(*records)
        actual = self.run_worker(model, pipe)
        expected = [(r["id"], phase, words) for r in records for phase, words in
                    (("first", ["目录", "资料"]), ("end", ["目录", "资料", "目录内容"]))]
        self.assertEqual(actual, expected)
        self.assertEqual([t[0] for t in model.prompts], [[], [1], [], [], [], []])

    def test_partial_character_only_replies_at_end(self):
        model = TokenModel()
        model.top = [98]
        self.assertEqual(self.run_worker(model, Pipe(job(1))), [(job(1)["id"], "end", ["资料"])])

    def test_extension_decodes_each_new_piece_once_and_skips_stale_results(self):
        class Trace(TokenModel):
            def decode(self, ids):
                decoded.append(tuple(ids))
                pieces = {92: "已完成", 90: "设", 91: "资料", 93: "备", 94: "台", 95: "账", 96: "册"}
                return "".join(pieces[t] for t in ids)

            def step(self, incoming, width):
                top = super().step(incoming, width)
                if width == 8:
                    return [92, 90, 91]  # An unsupported claim must not become the branch.
                steps.append(incoming[-1])
                if stop:
                    cancel.set()
                return [{90: 93, 93: 94, 94: 95, 95: 96}[incoming[-1]]]

        for stop in (False, True):
            model, cancel, first = Trace(), threading.Event(), []
            steps, decoded = [], []
            with self.subTest(stop=stop):
                options, _ = model.generate("请核对", SCOPE, cancel, float("inf"),
                                             lambda v, _: first.append(v))
                self.assertEqual(first, [["设", "资料"]])
                self.assertEqual(options, first[0] + ([] if stop else ["设备台账册"]))
                self.assertEqual(steps, [90] if stop else [90, 93, 94, 95])
                self.assertTrue(all(layer.tokens == [1, 3] for layer in model.cache))
                branch = (90, 93, 94, 95, 96)
                joint = [] if stop else [branch[:n] for n in range(2, 6)]
                self.assertEqual(decoded, [(92,), (90,), (91,)] + joint)

    def test_withdraw_in_flight_then_accept_next_after_end(self):
        pipe, model = Pipe(job(1), job(3, prefix="请核对稿")), TokenModel()
        seen = []
        original = model.generate

        def blocked(prefix, scope, cancel, deadline, first):
            seen.append(prefix)
            if len(seen) == 1:
                pipe.feed({"cancel": job(1)["id"]})
                self.assertTrue(cancel.wait(1))
                # A slow kernel may finish anyway. Neither callback may leak it.
                first(["旧词"], [2, 0, 1, 2])
                return ["旧词"], [2, 0, 1, 3]
            return original(prefix, scope, cancel, deadline, first)

        model.generate = blocked
        self.assertEqual(self.run_worker(model, pipe),
                         [(job(1)["id"], "end", []), (job(3)["id"], "first", ["目录", "资料"]),
                          (job(3)["id"], "end", ["目录", "资料", "目录内容"])])
        self.assertEqual(seen, ["请核对", "请核对稿"])

    def test_obsolete_prompt_stops_boundary_decode_but_keeps_committed_kv(self):
        class Scan(TokenModel):
            examined = 0

            def step(self, incoming, width):
                top = super().step(incoming, width)
                if width == 8 and len(self.prompts) == 1:
                    # Only the last word spans the caret. Live requests need all 256.
                    self.edges[1] = [(256-i, 1000+i) for i in range(256)]
                    if when == "prompt":
                        cancel.set()
                return top

            def decode(self, ids):
                if ids == [2]:
                    return "核"
                if ids[0] >= 1000:
                    self.examined += 1
                    if self.examined == 17:
                        if when == "scan":
                            cancel.set()
                        elif when == "deadline":
                            clock.now = 2.0
                    return "核查" if ids == [1255] else "另"
                return super().decode(ids)

        for when, expected in (("prompt", 0), ("scan", 17), ("deadline", 17)):
            clock = SimpleNamespace(now=0.0)
            clock.monotonic = lambda: clock.now
            model, cancel, first = Scan(), threading.Event(), []
            with self.subTest(when=when), patch.object(worker, "time", clock):
                result, _ = model.generate("请核", SCOPE, cancel, 1.0, lambda v, _: first.append(v))
                self.assertEqual(model.examined, expected)
                self.assertEqual((first, result), ([], []))
                self.assertTrue(all(layer.tokens == [1, 2] for layer in model.cache))
                result, times = model.generate("请核", SCOPE, threading.Event(), float("inf"),
                                               lambda v, _: first.append(v))
                self.assertEqual(model.examined-expected, 256)
                self.assertEqual(times[:2], [2, 1])
                self.assertEqual(result, ["查", "目录", "资料"])
                self.assertEqual(first, [result])

    def test_deadline_after_first_discards_extension(self):
        model = TokenModel()
        clock = SimpleNamespace(now=1.0)
        clock.monotonic = lambda: clock.now
        step = model.step

        def delayed(tokens, width):
            if width == 1:
                clock.now += worker.LIFETIME + 1
            return step(tokens, width)

        model.step = delayed
        with patch.object(worker, "time", clock):
            self.assertEqual(self.run_worker(model, Pipe(job(1))),
                             [(job(1)["id"], "first", ["目录", "资料"]), (job(1)["id"], "end", [])])

    def test_reject_concurrent_second_job(self):
        # Swift owns the latest waiting edit. A second worker submission is invalid.
        model, pipe = TokenModel(), Pipe(job(1))

        def blocked(prefix, scope, cancel, deadline, first):
            pipe.feed(job(2))
            self.assertTrue(cancel.wait(1))
            return ["弃用"], [2, 0, 1, 2]

        model.generate = blocked
        self.assertEqual(self.run_worker(model, pipe, status=1), [])

    def test_clear_on_inference_error(self):
        model, pipe = TokenModel(), Pipe(job(1))

        class KernelFailure(RuntimeError):
            pass

        def fail(tokens, width):
            model.cache[0].offset = len(tokens)
            raise KernelFailure("synthetic error")

        model.step = fail
        try:
            status = worker.serve(common, model, {KIND}, pipe, pipe, idle=3)
        except KernelFailure:
            status = 1
        finally:
            pipe.feed(None)
        self.assertNotEqual(status, 0)
        self.assertEqual(pipe.output, [{"ready": True}])
        self.assertEqual((model.scope, model.cache, model.ids), (None, None, ()))

    def test_private_input_never_reaches_inference(self):
        model = TokenModel()
        self.assertEqual(self.run_worker(model, Pipe(job(1, prefix="请核对开户行")), status=1), [])
        self.assertEqual(model.prompts, [])

    def test_skip_unfounded_finding_but_keep_other_suggestions(self):
        model = TokenModel()
        # A blocked top token must not eclipse a useful second choice.
        model.top = [92, 91, 90]
        lexicon = {92: "存在安全隐患", 91: "部分", 90: "情况", 93: "区域存在", 94: "安全隐患"}
        model.decode = lambda ids: "".join(lexicon[t] for t in ids)
        original = model.step

        def step(incoming, width):
            out = original(incoming, width)
            return [93] if width == 1 and incoming[-1] == 91 else out

        model.step = step
        output = self.run_worker(model, Pipe(job(1, prefix="本次巡检发现")))
        self.assertEqual(output, [(job(1)["id"], phase, ["部分", "情况"]) for phase in ("first", "end")])

    def test_chinese_spelling_keeps_the_scored_branch_and_slot(self):
        model = TokenModel()
        model.top = [90, 91, 92, 95]
        words = {90: "歩", 91: "步", 92: "方向", 93: "調整", 94: "。", 95: "路線"}
        model.decode = lambda ids: "".join(words[i] for i in ids)
        output = self.run_worker(model, Pipe(job(1, prefix="請分")))
        # Both scripts use 步. A duplicate spelling must not cost another
        # option, change the original token id or transliterate ordinary Han.
        first = ["步", "方向", "路線"]
        self.assertEqual(output, [(job(1)["id"], "first", first),
                                  (job(1)["id"], "end", first + ["步調整"])])
        model.ids = [1, 2]
        words.update({2: "同", 80: "同歩"})
        model.edges = {1: [(8, 80), (7, 2)]}
        self.assertEqual(model.inside_token("核對同", ["頻"]), ["步", "頻"])

    def test_displayed_spelling_stays_ranked_across_the_caret(self):
        model = TokenModel()
        pieces = {1: "核查", 2: "步", 3: "歩行", 4: "步道", 5: "步行", 6: "道", 7: "调度",
                  8: "歩", 9: "歩已完成", 10: "歩编号", 11: "初", 12: "初歩方案"}
        model.decode = lambda ids: "".join(pieces[t] for t in ids)
        model.ids = [1]
        _, shown, branch = model._options("核查", [3, 4, 5], lambda: False)
        self.assertEqual((shown, branch), (["步行", "步道"], (3, "步行")))

        # The user types the displayed first character, not the model's raw glyph.
        model.ids = [1, 2]
        for row in ([(10, 3), (9, 4), (7, 2)], [(10, 3), (9, 4), (8, 5), (7, 2)]):
            model.edges = {1: row}
            _, offered, _ = model._options("核查步", [6, 7], lambda: False)
            self.assertEqual(offered, ["行", "道", "调度"])
        self.assertEqual(model.ids, [1, 2])
        model.edges = {1: [(10, 9), (9, 10), (8, 2), (7, 3)]}
        self.assertEqual(model.inside_token("核查步", ["道"]), ["道"])
        model.ids = [1, 8]
        model.edges = {1: [(10, 3), (9, 8)]}
        self.assertEqual(model.inside_token("核查歩", ["道"]), ["行", "道"])
        model.ids = [1, 11, 2]
        model.edges = {1: [(10, 12), (9, 11)]}
        self.assertEqual(model.inside_token("核查初步", ["安排"]), ["方案", "安排"])
        self.assertEqual(model.inside_token("核查初稿", ["安排"]), ["安排"])

    def test_filter_unsupported_operating_condition_before_display(self):
        model = TokenModel()
        model.top = [90, 91, 92, 93]
        words = {90: "记录", 91: "平稳", 92: "日志", 93: "说明"}
        model.decode = lambda ids: words[ids[0]] if len(ids) == 1 else "。"
        result = self.run_worker(model, Pipe(job(1, prefix="冷却塔运行")))
        self.assertEqual(result, [(job(1)["id"], phase, ["记录", "日志", "说明"])
                                  for phase in ("first", "end")])
        for left, right in [
            ("送风机运行情况", "良好"), ("冷却泵运转状况良", "好"), ("机组工况", "稳定"),
            ("照明设施运行", "平稳"), ("機組運行狀況", "良好"), ("冷機運行", "穩定"),
            ("机组运行稳定，泵组运行良", "好"), ("投入使用后风机运行", "稳定"),
        ]:
            self.assertFalse(worker.acceptable(left, right), (left, right))
        for left, right in [
            ("请核对机组是否运行", "稳定"), ("请确保送风机运转", "稳定"), ("若机组运行情况", "良好"),
            ("请检查运行", "稳定性"), ("运行情况", "良好与否"), ("设备运行情况良好后请", "复核"),
            ("请评估设备运行情况", "说明"), ("请保持系统运行", "平稳"), ("請確保機組運行", "穩定"),
            ("电梯运行", "记录"), ("请提供检修后的", "运行情况"), ("服务态度", "良好"),
            ("设备应运行", "平稳"), ("设备运行", "稳定后再测试"), ("请统计运行", "良好率"),
        ]:
            self.assertTrue(worker.acceptable(left, right), (left, right))

    def test_skip_new_status_only_and_promote_other_model_tokens(self):
        model = TokenModel()
        model.top = [92, 91, 90]
        words = {92: "不稳定", 91: "需复核", 90: "需核对"}
        model.decode = lambda ids: words[ids[0]] if len(ids) == 1 else "。"
        output = self.run_worker(model, Pipe(job(1, prefix="设备信号仍")))
        self.assertEqual(output, [(job(1)["id"], phase, ["需复核", "需核对"]) for phase in ("first", "end")])

    def test_top_three_rejected_does_not_silence_remaining_tokens(self):
        model = TokenModel()
        model.top = [90, 91, 92, 93, 94, 95, 96, 97]
        words = ["齐全", "完整", "齐", "足以判断", "完整", "足以推断", "足以说明", "完整"]
        model.decode = lambda ids: words[ids[0]-90] if len(ids) == 1 else "。"
        output = self.run_worker(model, Pipe(job(1, prefix="提交的资料尚不")))
        self.assertEqual(output, [(job(1)["id"], phase, ["足以判断", "足以推断", "足以说明"])
                                  for phase in ("first", "end")])

    def test_only_an_already_typed_question_can_take_the_status_token(self):
        for text, expected in [("请核实排风是否恢", ["复", "复正常"]), ("排风尚未恢", [])]:
            model = TokenModel()
            model.top = [90, 91, 92, 93, 94, 95]
            pieces = {90: "原", 91: "常", 92: "复", 93: "复并通过验收", 94: "复正常", 95: "复三台"}
            model.decode = lambda ids: pieces[ids[0]] if len(ids)==1 else "。"
            phases = ("first", "end") if expected else ("end",)
            result = self.run_worker(model, Pipe(job(1, prefix=text)))
            self.assertEqual(result, [(job(1)["id"], phase, expected) for phase in phases])

    def test_neutral_record_word_never_emits_a_partial_claim(self):
        for left, head, nouns, expected in [
            ("本批移交附件齐", "备", ("，", "已完成", "情况"), ["备情况"]),
            ("请检查案卷资料齐", "全", ("性", "，", "情况"), ["全性", "全情况"]),
            ("验收清单完", "整", ("性", "。"), ["整性"]),
            ("報送資料齊", "備", ("情況",), ["備情況"]),
            ("本次附件齐", "套", ("，", "。", "，请", "已验收"), []),
            ("移交档案齐", "备", ("情况已确认", "情况及账号", "性已验收"), []),
        ]:
            with self.subTest(left=left):
                model = RecordModel(nouns)
                model.words[100] = head
                if left.endswith("完"):
                    model.top = [100]
                result = self.run_worker(model, Pipe(job(1, prefix=left)))
                self.assertEqual(result, [(job(1)["id"], phase, expected)
                                          for phase in (("first", "end") if expected else ("end",))])
                self.assertEqual(model.visited, [100])
                self.assertEqual(model.trims, [1])

    def test_neutral_record_word_keeps_existing_nouns_and_explicit_questions(self):
        for left, expected in [("请核对附件是否齐", "备"), ("如果移交档案齐", "备"),
                               ("各方齐", "心"), ("核实清单齐", "全性")]:
            with self.subTest(left=left):
                model = RecordModel()
                if expected == "心":
                    model.words[100] = expected
                if expected == "全性":
                    model.words[101] = expected
                result = self.run_worker(model, Pipe(job(1, prefix=left)))
                self.assertEqual(result[0][2][0], expected)
                self.assertEqual(model.visited, [])

    def test_neutral_record_word_aborts_cleanly_on_superseding_typing(self):
        model = RecordModel()
        stop = threading.Event()
        def cancel(token):
            out = RecordModel._probe_noun(model, token)
            stop.set()
            return out
        model._probe_noun = cancel
        result, _ = model.generate("本次附件齐", SCOPE, stop, float("inf"),
                                   lambda *_: self.fail("late reply"))
        self.assertEqual(result, [])
        self.assertTrue(stop.is_set())
        self.assertEqual(model.trims, [1])
        self.assertTrue(all(layer.tokens == list(model.ids) for layer in model.cache))

    def test_neutral_record_word_cache_matches_fresh_after_backspace(self):
        model = RecordModel()
        for prefix in ("附件齐", "附件", "附件齐", "附件齐备", "请提供目录"):
            args = prefix, SCOPE, threading.Event(), float("inf"), lambda *_: None
            actual, _ = model.generate(*args)
            expected, _ = RecordModel().generate(*args)
            self.assertEqual(actual, expected)
            self.assertEqual(model.ids, model.encode("工作联系函\n正文："+prefix, add_special_tokens=False))
            self.assertTrue(all(layer.tokens == list(model.ids) for layer in model.cache))

    def test_no_private_label_or_decision_created_at_join(self):
        for left, right in [("请复核验收通", "过"), ("请检查持卡", "人"), ("请核对申报税", "号"),
                            ("烦请核对开户", "行"), ("请复核相关", "收款银行")]:
            with self.subTest(left=left):
                self.assertTrue(worker.eligible(common, left))
                model = TokenModel()
                model.decode = lambda ids: right if len(ids) == 1 else "。"
                self.assertEqual(self.run_worker(model, Pipe(job(1, prefix=left))),
                                 [(job(1)["id"], "end", [])])


if __name__ == "__main__":
    unittest.main()
