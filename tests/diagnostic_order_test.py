"""Synthetic, no weights or network. Run from the project root."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from local_ai import qwen


class DiagnosticContract(unittest.TestCase):
    sample = "v=1.2.3;WRITE:one:short;JS:few:medium"
    order = '{"order":["JS","WRITE"]}'

    def test_wire_budget_before_normalization(self):
        for raw in (self.order.rjust(1025), self.order + "\n" * 2048):
            with self.assertRaises(qwen.Rejected):
                qwen.diagnostic_order(self.sample, raw)
        self.assertEqual(qwen.diagnostic_order(self.sample, self.order.rjust(1024)), self.order)

    def test_evidence_must_be_bounded_text(self):
        for value in (None, {}, b"WRITE", self.sample + ";WRITE:one:short",
                      self.sample + ";PDF_FAIL:one:short", "v=unknown" + ";JS:one:short" * 7,
                      self.sample + ";正文_LA09/虚构姓名_LA09/fake_key_LA09"):
            with self.assertRaisesRegex(qwen.Rejected, "invalid_diagnostic_evidence"):
                qwen.diagnostic_order(value, self.order)

    def test_no_document_commands_or_refusal_text(self):
        for raw in ({"order": ["JS", "WRITE"], "tool": "export"}, {"action": "send"},
                    {"order": ["JS", "JS"]}, {"order": ["JS", "DIFF"]}, {"refusal": "拒绝_LA09"}):
            with self.assertRaisesRegex(qwen.Rejected, "invalid_diagnostic_order"):
                qwen.checked_result("diagnostic", self.sample, json.dumps(raw))
        self.assertEqual(qwen.checked_result("diagnostic", self.sample, self.order), self.order)


if __name__ == "__main__":
    unittest.main()
