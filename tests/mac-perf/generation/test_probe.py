"""Synthetic unit checks for the offline harness. No MLX, model or display."""
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import compare
import probe


class ProbeTest(unittest.TestCase):
    def test_token_boundary(self):
        # Tokenization may merge the last two characters or roll back.
        self.assertEqual(probe.common([5, 8], [5, 8, 2]), 2)
        self.assertEqual(probe.common([5, 8], [5, 9]), 1)
        self.assertEqual(probe.common([5, 8], [5, 8]), 1)
        self.assertEqual(probe.common([5, 8], [5]), 0)
        self.assertEqual(probe.common([5, 8], [6, 8, 2]), 0)
        self.assertEqual(probe.common([], []), 0)

    def test_character_is_never_skipped(self):
        self.assertEqual(probe.han("维护"), "维")
        for decoded in ["", "。文", " 标", "\ufffd", "<stop>"]:
            self.assertEqual(probe.han(decoded), "")

    def test_pipe_numbers_only(self):
        worker = Mock()
        worker.predict.return_value = {}
        with patch.object(probe, "emit"), patch.object(probe.sys, "stdin") as stdin:
            for raw in [b"10", b"x\n", b"1 \n", b"-1\n", b"14\n", b"0"*25, b"01\n"]:
                stdin.buffer = io.BytesIO(raw)
                with self.assertRaises(ValueError):
                    probe.pipe(worker)
            worker.predict.assert_not_called()
            stdin.buffer = io.BytesIO(b"0\n7\n8\n13\nstop\n")
            probe.pipe(worker)
            self.assertEqual(worker.clear.call_count, 3)
            self.assertEqual([c.args[0] for c in worker.predict.call_args_list],
                             [probe.EDITS[0], probe.EDITS[-1],
                              "工作联系函\n正文：" + probe.PINYIN[0],
                              "工作联系函\n正文：" + probe.PINYIN[-1]])

    def test_record_integrity(self):
        cases = json.loads(Path(__file__).with_name("fixed12.json").read_bytes())
        rows = []
        for mode in ["standard", "experimental", "full", "kv"]:
            for case, sentence in enumerate(cases):
                for pos in probe.POSITIONS:
                    row = dict(case=case, pos=pos, mode=mode, expected=sentence[pos])
                    if mode in ["standard", "experimental"]:
                        row.update(next=[], primary="")
                    else:
                        row.update(next=[sentence[pos], "", ""], ids=[1, 2, 3], tokens=pos, extra=0,
                                   decodedUs=2, tokenUs=1, reused=pos-1 if mode == "kv" and pos > 5 else 0)
                    rows.append(row)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "synthetic.ndjson"

            def read(data):
                path.write_text("".join(json.dumps(row)+"\n" for row in data))
                return compare.measure([path])

            summary = read(rows)
            self.assertEqual(summary["kv"]["first"], 48)
            self.assertEqual(summary["kv"]["reusedPositions"], 36)
            self.assertEqual(summary["modelTokenDiffs"], 0)
            self.assertEqual(summary["simulated_kv"]["top3"], 48)
            for wrong in [rows[:-1], rows+rows[:1], [dict(rows[0], case=False)] + rows[1:]]:
                with self.assertRaises(ValueError):
                    read(wrong)
            for changes in [dict(pos=9), dict(primary="假"), dict(expected="错字"),
                            dict(reused=True), dict(reused=8), dict(tokens=9),
                            dict(ids=[3, 3, 3]), dict(tokenUs=3), dict(extra=4),
                            dict(next=["", "日期", "文"]), dict(mode="outside")]:
                with self.assertRaises(ValueError):
                    read(rows[:-1] + [dict(rows[-1], **changes)])
            for i in [-48, -49]:
                wrong = list(rows)
                wrong[i] = dict(rows[i], reused=1)
                with self.assertRaises(ValueError):
                    read(wrong)


if __name__ == "__main__":
    unittest.main()
