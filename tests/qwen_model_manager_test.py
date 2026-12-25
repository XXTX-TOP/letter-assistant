"""Model installer fixtures, never fetch a real model or run macOS binaries."""
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from local_ai import model_manager as manager


class FakeResponse(io.BytesIO):
    def __init__(self,data,url="https://cdn-lfs.huggingface.co/asset"):
        super().__init__(data)
        self.url=url
    def geturl(self): return self.url


class FakeFetch:
    def __init__(self,data,url="https://cdn-lfs.huggingface.co/asset"):
        self.data=data
        self.url=url
        self.urls=[]
    def open(self,request,timeout):
        self.urls.append(request.full_url)
        return FakeResponse(self.data,self.url)


class ManagerTest(unittest.TestCase):
    def fixture(self, data):
        return {"repository":"mlx-community/example","revision":"immutable","files":{
            "model.safetensors":{"size":len(data),"sha256":hashlib.sha256(data).hexdigest()}}}

    def test_download_verified_publish_independent(self):
        content=b"verified"
        manifest=self.fixture(content)
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            other=root/"other-model";other.mkdir();(other/"keep").write_text("keep")
            dest=root/"qwen25"
            fetch=FakeFetch(content)
            with patch.object(manager,"emit"):
                manager.install_model("qwen25",dest,manifest,fetch)
            self.assertEqual((dest/"model.safetensors").read_bytes(),content)
            self.assertTrue(fetch.urls[0].startswith("https://huggingface.co/mlx-community/example/resolve/immutable/"))
            self.assertEqual((other/"keep").read_text(),"keep")
            with self.assertRaisesRegex(manager.qwen.Rejected,"destination_exists"):
                manager.install_model("qwen25",dest,manifest,fetch)
            self.assertFalse(list(root.glob(".letter-qwen-model-install-*")))

    def test_hash_failure_redirect_and_cancel_cleanup(self):
        manifest=self.fixture(b"good")
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);dest=root/"model"
            for fetch,code in ((FakeFetch(b"evil"),"model_digest_mismatch"),
                               (FakeFetch(b"good","http://example.invalid/file"),"unsafe_redirect"),
                               (FakeFetch(b"goodx"),"model_size_mismatch")):
                with patch.object(manager,"emit"),self.assertRaisesRegex(manager.qwen.Rejected,code):
                    manager.install_model("qwen25",dest,manifest,fetch)
                self.assertFalse(dest.exists())
                self.assertFalse(list(root.glob(".letter-qwen-model-install-*")))
            with patch.object(manager,"download_asset",side_effect=KeyboardInterrupt):
                with self.assertRaises(KeyboardInterrupt):
                    manager.install_model("qwen25",dest,manifest,FakeFetch(b"good"))
            self.assertFalse(dest.exists())
            self.assertFalse(list(root.glob(".letter-qwen-model-install-*")))

    def test_runtime_pin_and_model_names(self):
        self.assertEqual(manager.SPEC["version"],"3.12.16")
        self.assertEqual(manager.SPEC["size"],22754654)
        self.assertEqual(len(manager.SPEC["sha256"]),64)
        self.assertEqual(manager.model_destination("qwen25",Path("/tmp")).name,".letter-qwen25-model")
        self.assertEqual(manager.model_destination("qwen3",Path("/tmp")).name,".letter-qwen3-model")
        with self.assertRaises(manager.qwen.Rejected): manager.model_destination("../file",Path("/tmp"))
        self.assertFalse(manager.trusted_url("https://huggingface.co.example.invalid/foo"))
        self.assertFalse(manager.trusted_url("https://user@huggingface.co/file"))

    def test_local_import_and_no_overwrite(self):
        content=b"verified"
        manifest=self.fixture(content)
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);src=root/"src";src.mkdir();dst=root/"dst"
            (src/"model.safetensors").write_bytes(content)
            (src/"cache-file").write_text("not imported")
            with patch.dict(manager.qwen.MODELS,{"qwen25":manifest}),patch.object(manager,"emit"):
                manager.import_model("qwen25",src,dst)
                self.assertEqual({p.name for p in dst.iterdir()},{"model.safetensors"})
                with self.assertRaisesRegex(manager.qwen.Rejected,"destination_exists"):
                    manager.import_model("qwen25",src,dst)


if __name__=="__main__": unittest.main()
