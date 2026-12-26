"""Synthetic validation only; no native code execution or personal data."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
spec = importlib.util.spec_from_file_location("review", Path(__file__).resolve().parents[1]/"tools/apple-review-manifest.py")
review = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review)

class ManifestTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.profile = "spotlight-metadata"
        self.commit = "a"*40
        entries=[]
        for path in review.PROFILES[self.profile]:
            target=self.root/path
            target.parent.mkdir(mode=0o700, exist_ok=True)
            raw=b"// synthetic fixture\n"
            target.write_bytes(raw); target.chmod(0o600)
            entries.append(dict(path=path,size=len(raw),sha256=review.digest(raw),git_blob=review.git_blob(raw)))
        self.data=dict(schema=1,repository=review.REPOSITORY,commit=self.commit,profile=self.profile,files=entries)
    def tearDown(self):
        self.temp.cleanup()
    def check(self, raw=None, anchor=None, commit=None, profile=None):
        if raw is None:
            raw=review.canonical(self.data)
        return review.verify(raw, anchor if anchor is not None else review.digest(raw),
            commit if commit is not None else self.commit, profile if profile is not None else self.profile, self.root)
    def reject(self, *a, **kw):
        with self.assertRaises((review.Rejected,OSError)):
            self.check(*a, **kw)
    def test_valid_receipt_not_execution(self):
        result=self.check();self.assertEqual(result["verified_files"],2)
        self.assertIs(result["execution_verified"],False)
    def test_unapproved_manifest(self): self.reject(anchor="0"*64)
    def test_wrong_commit_profile(self):
        self.reject(commit="b"*40);self.reject(profile="file-integrity")
    def test_unknown_profile(self): self.reject(profile="anything")
    def test_path_traversal(self):
        self.data["files"][0]["path"]="../private.swift";self.reject()
    def test_unapproved_command(self):
        self.data["command"]="sh -c anything";self.reject()
    def test_duplicate_keys(self):
        raw=review.canonical(self.data).replace(b'"schema":1',b'"schema":1,"schema":1');self.reject(raw=raw)
    def test_same_size_tamper(self):
        f=self.root/self.data["files"][0]["path"]
        f.write_bytes(f.read_bytes().replace(b"fixture",b"changed"));self.reject()
    def test_extra_and_missing_files(self):
        f=self.root/"tests"/"other.swift";f.write_text("// x");self.reject();f.unlink()
        (self.root/self.data["files"][1]["path"]).unlink();self.reject()
    def test_symlink_and_hardlink(self):
        f=self.root/self.data["files"][0]["path"];other=self.root/self.data["files"][1]["path"]
        f.unlink();f.symlink_to(other);self.reject();f.unlink()
        os.link(other,f);self.reject()
    def test_public_permissions(self):
        f=self.root/self.data["files"][0]["path"];f.chmod(0o644);self.reject()
    def test_noncanonical_manifest(self): self.reject(raw=json.dumps(self.data).encode())
    def test_manifest_bound(self):
        self.reject(raw=b"x"*(review.MAX_MANIFEST+1))
    def test_git_blob_mismatch(self):
        self.data["files"][1]["git_blob"]="0"*40;self.reject()
    def test_bools_not_numeric(self):
        self.data["schema"]=True;self.reject()
        self.data["schema"]=1;self.data["files"][0]["size"]=True;self.reject()

if __name__=="__main__": unittest.main(verbosity=2)
