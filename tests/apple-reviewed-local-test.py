"""Synthetic control-plane tests only; no real native code on cloud."""
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("launcher",Path(__file__).resolve().parents[1]/"tools/apple-reviewed-local.py")
q=importlib.util.module_from_spec(spec);spec.loader.exec_module(q)

class FixedLauncher(unittest.TestCase):
    def test_exact_profiles(self):
        self.assertEqual(set(q.PROFILES),{"doc-kind-core","ocr-core","pdf-core"})
        for key,value in q.PROFILES.items():
            self.assertEqual(q.selected(key,value[1]),value)
    def test_wrong_digest_profile(self):
        for pair in (("pdf-core","0"*64),("random","0"*64),("ocr-core",q.PROFILES["pdf-core"][1])):
            with self.assertRaises(q.Rejected):q.selected(*pair)
    def test_stage_path_is_not_path_input(self):
        self.assertEqual(q.stage_path("ABC123xy"),Path("/private/tmp/letter-reviewed-input.ABC123xy"))
        for item in ("../private","/Users/test","a/bcdefg","abc","AAAAAAAAAAA","a'\n;pwd","ábcd1234"):
            with self.assertRaises(q.Rejected):q.stage_path(item)
    def test_trusted_helpers_and_tamper(self):
        for name,digest in (("apple-review-manifest.py",q.VERIFIER_SHA),("apple-reviewed-local-worker.py",q.WORKER_SHA)):
            data=q.bounded_file(q.ROOT/name,65536)
            self.assertEqual(q.matching(data,digest),data)
            with self.assertRaises(q.Rejected):q.matching(data[:-1]+b"x",digest)
        for key,value in q.PROFILES.items():
            data=q.bounded_file(q.ROOT/"apple-reviewed-fixtures"/(key+".swift"),65536)
            self.assertEqual(q.sha(data),value[4])
    def test_profile_boundary(self):
        base=q.TEMP.resolve()/"letter-pdf-reviewed.ABC123xy"
        policy=q.profile_text(base)
        self.assertIn("(deny network*)",policy)
        self.assertIn('(subpath "/Users")',policy)
        self.assertIn('(subpath "/Library/Keychains")',policy)
        self.assertIn('(subpath "/private/var/folders")',policy)
        self.assertIn('(deny mach-lookup',policy)
        self.assertIn('(deny process-exec (literal "/usr/bin/security")',policy)
        self.assertIn(f'(deny file-write* (require-not (require-any (subpath "{base}") (literal "/dev/null"))))',policy)
        for invalid in (Path("/Users/person"),q.TEMP.resolve()/"other",q.TEMP.resolve()/'letter-pdf-reviewed.x"'):
            with self.assertRaises(q.Rejected):q.profile_text(invalid)
    def test_log_filter_and_required_stages(self):
        raw=b"PASS isolation\nPASS manifest\nRAW PRIVATE PATH /Users/no\nPASS fixture-compile 2s\nPASS mach-o 1.2s\nPASS actual-pdfkit 0.08s\nPASS local-supplemental\n"
        lines=q.safe_lines(raw)
        self.assertNotIn("RAW PRIVATE PATH /Users/no",lines)
        self.assertTrue(q.real_pass(lines,0,"pdf-core"))
        self.assertFalse(q.real_pass(lines,1,"pdf-core"))
        self.assertFalse(q.real_pass(lines[2:],0,"pdf-core"))
        self.assertFalse(q.real_pass(lines+["UNVERIFIED: actual-pdfkit assertion"],0,"pdf-core"))
        self.assertFalse(q.real_pass(lines,0,"doc-kind-core"))
    def test_chinese_result_explicit(self):
        base=["PASS isolation","PASS manifest","PASS fixture-compile 1s","PASS mach-o 1s","PASS actual-vision 1s"]
        self.assertTrue(q.real_pass(base+["PASS chinese-recognized","PASS local-supplemental"],0,"ocr-core"))
        self.assertTrue(q.real_pass(base+["UNVERIFIED: chinese-model unavailable","PASS local-supplemental"],0,"ocr-core"))
        self.assertFalse(q.real_pass(base+["PASS local-supplemental"],0,"ocr-core"))
    def test_unsafe_files(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);one=root/"one";two=root/"two";one.write_bytes(b"abc")
            two.symlink_to(one)
            with self.assertRaises(OSError):q.bounded_file(two,10)
            two.unlink();os.link(one,two)
            with self.assertRaises(q.Rejected):q.bounded_file(one,10)
            two.unlink()
            with self.assertRaises(q.Rejected):q.bounded_file(one,2)
    def test_bounded_stop_no_uncontrolled_execution(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);log=root/"test.log"
            status,code=q.bounded_run([sys.executable,"-I","-B","-c","import time;time.sleep(10)"],{"PATH":"/usr/bin:/bin"},root,log,.15)
            self.assertEqual((status,code),("timeout",-1))
            log.unlink()
            status,code=q.bounded_run([sys.executable,"-I","-B","-c","print('a'*100000)"],{"PATH":"/usr/bin:/bin"},root,log,5,1024)
            self.assertEqual((status,code),("output-limit",-1))
    def test_no_forged_success_marker(self):
        self.assertFalse(q.real_pass(q.safe_lines(b"PASS local-supplemental\n"),0,"pdf-core"))

if __name__=="__main__":unittest.main(verbosity=2)
