"""Run small isolated checks for a single letter in memory."""
from pathlib import Path
import sys
import unittest

from font_test import ROOT, DEMO, donor, fixture, policy
from audit import inspect


class FontAudit(unittest.TestCase):
    def check(self, **kwargs):
        result=inspect(fixture(self.raw,**kwargs),policy(DEMO))
        self.assertFalse(result["hostVerified"])
        self.assertIsNone(result["wordPages"])
        self.assertIsNone(result["wpsPages"])
        return result

    def test_identity_and_inheritance(self):
        d=self.check()
        self.assertEqual(d["status"],"verified",d)
        self.assertTrue(d["originalVerified"])
        self.assertEqual({r["from"] for r in d["uses"]},
                         {"run","character:Mark","paragraph:Base","docDefaults","paragraph:End"})
        digit=next(r for r in d["uses"] if r["slot"]=="ascii")
        self.assertEqual(digit["fields"],["PAGE"])
        self.assertEqual(digit["pageDigitReserve"]["tested"],10)
        self.assertEqual(digit["pageDigitReserve"]["missing"],[])

    def test_attributed_fallback_cannot_masquerade_as_original(self):
        wrong="仿宋_GB2312"
        p=policy(wrong)
        p["allowFallback"]={wrong:DEMO}
        d=inspect(fixture(self.raw,label=wrong,table_label=wrong,digits=wrong),p)
        self.assertEqual(d["status"],"invalid")
        self.assertIn("font.familyMismatch",d["issues"])
        self.assertEqual(d["fontTable"]["entries"][0]["faces"]["regular"]["families"],[DEMO])
        self.assertTrue(all(x["binding"]=="invalid" for x in d["uses"]))

    def test_altname_is_not_consent(self):
        original="仿宋_GB2312"
        data=fixture(self.raw,label=original,digits=original,alias=True)
        p=policy(original)
        d=inspect(data,p)
        self.assertEqual(d["status"],"mismatch")
        self.assertTrue(all(x["binding"]=="fallback-unconfirmed" for x in d["uses"]))
        p["allowFallback"]={original:DEMO}
        d=inspect(data,p)
        self.assertEqual(d["status"],"review")
        self.assertFalse(d["originalVerified"])
        self.assertTrue(all(x["binding"]=="intentional-fallback" for x in d["uses"]))

    def test_declared_only_and_regular_only(self):
        d=inspect(fixture(None),policy(DEMO))
        self.assertEqual(d["status"],"review")
        self.assertTrue(all(r["binding"]=="declared-only" for r in d["uses"]))
        d=self.check(bold=True,digits="Calibri")
        self.assertEqual(d["uses"][0]["binding"],"regular-only")
        self.assertIn("font.faceNotEmbedded",d["roles"]["title"]["issues"])
        self.assertIn("font.notEmbedded",d["roles"]["footer"]["issues"])
        self.assertTrue(d["roles"]["body"]["originalVerified"])

    def test_exact_missing_scalar(self):
        d=self.check(rare="𠮷")
        self.assertEqual(d["status"],"mismatch")
        self.assertTrue(d["roles"]["title"]["originalVerified"])
        hit=next(r for r in d["uses"] if "glyph.missing" in r["issues"])
        self.assertEqual(hit["coverage"]["firstOccurrences"],[
            {"code":"U+20BB7","paragraph":2,"run":1,"character":5,"utf16Offset":4}])

    def test_unrelated_slot_never_masks_extra_run(self):
        extra='<w:r><w:rPr><w:rFonts w:eastAsia="宋体"/></w:rPr><w:t>文</w:t></w:r>'
        d=self.check(extra=extra)
        self.assertEqual(d["status"],"mismatch")
        self.assertIn("run.unexpectedFamily",d["roles"]["body"]["issues"])
        self.assertTrue(d["roles"]["footer"]["originalVerified"])

    def test_theme_must_resolve_and_cycles_block(self):
        d=self.check(theme=True)
        self.assertTrue(d["originalVerified"],d)
        self.assertIn("theme:",d["uses"][0]["from"])
        d=self.check(theme=True,broken="noTheme")
        self.assertIn("run.themeUnresolved",d["roles"]["title"]["issues"])
        d=self.check(broken="cycle")
        self.assertIn("style.cycle",d["issues"])
        self.assertFalse(d["originalVerified"])

    def test_bad_bindings_fail_closed(self):
        for cause,code in (("target","fontTable.faceLink"),("mime","font.contentType"),
                           ("key","font.notTrueType"),("off","settings.embedding"),
                           ("orphan","fontTable.orphan")):
            with self.subTest(cause=cause):
                d=self.check(broken=cause)
                self.assertEqual(d["status"],"invalid")
                self.assertIn(code,d["issues"])

    def test_cannot_infer_the_users_original(self):
        data=fixture(self.raw)
        self.assertFalse(inspect(data)["originalVerified"])
        p=policy(DEMO)
        p["sha256"]={DEMO:"0"*64}
        d=inspect(data,p)
        self.assertIn("font.digestMismatch",d["issues"])


if __name__=="__main__":
    path=Path(sys.argv.pop()) if len(sys.argv)==2 else ROOT/"fonts"/"LetterFang.ttf"
    FontAudit.raw=donor(path)
    unittest.main(verbosity=2)
