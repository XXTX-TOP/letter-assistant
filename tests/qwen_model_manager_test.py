"""Model installer fixtures, never fetch a real model or run macOS binaries."""
import hashlib
import http.client
import ssl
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
    def __init__(self,data,url="https://cdn-lfs.huggingface.co/asset",status=200,headers=None,error=None):
        super().__init__(data)
        self.url=url
        self.status=status
        self.headers=headers or {}
        self.error=error
    def geturl(self): return self.url
    def read(self,size=-1):
        data=super().read(size)
        if not data and self.error is not None:
            error,self.error=self.error,None
            raise error
        return data


class FakeFetch:
    def __init__(self,data,url="https://cdn-lfs.huggingface.co/asset"):
        self.data=data
        self.url=url
        self.urls=[]
    def open(self,request,timeout):
        self.urls.append(request.full_url)
        return FakeResponse(self.data,self.url)

class ScriptedFetch:
    def __init__(self,steps):
        self.steps=iter(steps)
        self.requests=[]
    def open(self,request,timeout):
        self.requests.append((request.full_url,request.get_header("Range"),request.get_header("Accept-encoding")))
        item=next(self.steps)
        if isinstance(item,BaseException):
            raise item
        return item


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

    def test_truncated_weight_resumes_exact_bytes(self):
        manifest=self.fixture(b"0123456789")
        fetch=ScriptedFetch([
            FakeResponse(b"0123",headers={"Content-Length":"10"}),
            FakeResponse(b"45",status=206,headers={"Content-Range":"bytes 4-9/10","Content-Length":"6"},
                         error=http.client.IncompleteRead(b"6",3)),
            FakeResponse(b"789",status=206,headers={"Content-Range":"bytes 7-9/10","Content-Length":"3"})])
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/"model"
            with patch.object(manager,"emit") as emit:
                manager.install_model("qwen3",dest,manifest,fetch)
            self.assertEqual((dest/"model.safetensors").read_bytes(),b"0123456789")
            self.assertEqual([r[1] for r in fetch.requests],[None,"bytes=4-","bytes=7-"])
            self.assertEqual(len({r[0] for r in fetch.requests}),1)
            self.assertTrue(all(r[2]=="identity" for r in fetch.requests))
            progress=[call.kwargs["done"] for call in emit.call_args_list if call.args==("download",)]
            self.assertEqual(progress,[4,6,7,10])
            self.assertFalse(list(Path(tmp).glob(".letter-qwen-model-install-*")))

    def test_transient_open_read_and_bounded_retry(self):
        manifest=self.fixture(b"abcdef")
        good=FakeResponse(b"cd",status=206,headers={"Content-Range":"bytes 2-3/6","Content-Length":"2"})
        last=FakeResponse(b"ef",status=206,headers={"Content-Range":"bytes 4-5/6","Content-Length":"2"})
        fetch=ScriptedFetch([FakeResponse(b"ab",error=TimeoutError()),ConnectionResetError(),good,last])
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/"model"
            with patch.object(manager,"emit"):
                manager.install_model("qwen3",dest,manifest,fetch)
            self.assertEqual([r[1] for r in fetch.requests],[None,"bytes=2-","bytes=2-","bytes=4-"])
            self.assertEqual((dest/"model.safetensors").read_bytes(),b"abcdef")
            # A fourth reconnect is not permitted; failed transaction cleaned.
            broken=ScriptedFetch([FakeResponse(b"a")]+[
                FakeResponse(b"",status=206,headers={"Content-Range":"bytes 1-5/6"}) for _ in range(3)])
            with patch.object(manager,"emit"),self.assertRaisesRegex(manager.qwen.Rejected,"model_size_mismatch"):
                manager.install_model("qwen3",Path(tmp)/"failed",manifest,broken)
            self.assertEqual(len(broken.requests),4)
            self.assertFalse((Path(tmp)/"failed").exists())
            self.assertFalse(list(Path(tmp).glob(".letter-qwen-model-install-*")))

    def test_invalid_resume_rejected_before_publish(self):
        manifest=self.fixture(b"abcdef")
        invalid=[
            (FakeResponse(b"abcdef"),"model_size_mismatch"),
            (FakeResponse(b"cdef",status=206,headers={"Content-Range":"bytes 1-5/6"}),"model_size_mismatch"),
            (FakeResponse(b"cdef",status=206,headers={"Content-Range":"bytes 2-5/7"}),"model_size_mismatch"),
            (FakeResponse(b"cdef",status=206,headers={"Content-Range":"bytes 2-5/6","Content-Length":"3"}),"model_size_mismatch"),
            (FakeResponse(b"cdef!",status=206,headers={"Content-Range":"bytes 2-5/6"}),"model_size_mismatch"),
            (FakeResponse(b"cdef",status=206,headers={"Content-Range":"bytes 2-5/6","Content-Encoding":"gzip"}),"model_size_mismatch"),
            (FakeResponse(b"wrong"[:4],status=206,headers={"Content-Range":"bytes 2-5/6"}),"model_digest_mismatch"),
            (FakeResponse(b"cdef","https://untrusted.invalid/file",206,{"Content-Range":"bytes 2-5/6"}),"unsafe_redirect"),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/"model"
            for response,code in invalid:
                fetch=ScriptedFetch([FakeResponse(b"ab"),response])
                with patch.object(manager,"emit"),self.assertRaisesRegex(manager.qwen.Rejected,code):
                    manager.install_model("qwen3",dest,manifest,fetch)
                self.assertEqual(len(fetch.requests),2)
                self.assertFalse(dest.exists())
                self.assertFalse(list(Path(tmp).glob(".letter-qwen-model-install-*")))
            for error in [ssl.SSLCertVerificationError(),KeyboardInterrupt()]:
                # ScriptedFetch raises exceptions from open, including cancellation.
                fetch=ScriptedFetch([FakeResponse(b"ab"),error])
                with patch.object(manager,"emit"),self.assertRaises(type(error)):
                    manager.install_model("qwen3",dest,manifest,fetch)
                self.assertFalse(dest.exists())
                self.assertFalse(list(Path(tmp).glob(".letter-qwen-model-install-*")))

    def test_runtime_pin_and_model_names(self):
        self.assertEqual(manager.SPEC["version"],"3.12.16")
        self.assertEqual(manager.SPEC["size"],22754654)
        self.assertEqual(len(manager.SPEC["sha256"]),64)
        self.assertEqual(manager.model_destination("qwen25",Path("/tmp")).name,".letter-qwen25-model")
        self.assertEqual(manager.model_destination("qwen3",Path("/tmp")).name,".letter-qwen3-model")
        self.assertEqual(manager.model_destination("kimilinear",Path("/tmp")).name,".letter-kimilinear-model")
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
            with patch.dict(manager.qwen.MODELS,{"qwen25":manifest}),patch.object(manager,"emit"),\
                    patch.object(manager,"opener",side_effect=AssertionError("unexpected network access")):
                manager.import_model("qwen25",src,dst)
                self.assertEqual({p.name for p in dst.iterdir()},{"model.safetensors"})
                with self.assertRaisesRegex(manager.qwen.Rejected,"destination_exists"):
                    manager.import_model("qwen25",src,dst)


    def test_kimi_segments_pause_restart_and_exclusive_publication(self):
        content=b"abcdefghijkl"
        manifest={**self.fixture(content),"architecture":"kimi_linear"}
        def segment(start,end,data=None,**headers):
            return FakeResponse(content[start:end+1] if data is None else data,status=206,
                headers={"Content-Range":f"bytes {start}-{end}/12","Content-Length":str(end-start+1),**headers})
        with tempfile.TemporaryDirectory() as tmp,patch.object(manager,"emit"),patch.object(manager.time,"sleep"),patch.object(manager.shutil,"disk_usage",return_value=type("Disk",(),{"free":2**40})()):
            root=Path(tmp); dest=root/"kimi"
            foreign=root/"unchanged";foreign.write_text("keep")
            fetch=ScriptedFetch([segment(0,3),segment(4,7,b"ef"),TimeoutError(),ConnectionResetError(),TimeoutError()])
            with self.assertRaisesRegex(manager.qwen.Rejected,"download_paused"):
                manager.install_kimi_segmented(dest,manifest,fetch,segment_bytes=4)
            self.assertFalse(dest.exists())
            self.assertEqual([r[1] for r in fetch.requests],["bytes=0-3"]+["bytes=4-7"]*4)
            work=root/".letter-kimilinear-resume-immutable"/"parts"
            part=work/"model.safetensors.partial"; cp=work/"model.safetensors.json"
            self.assertEqual(part.read_bytes(),b"abcd")
            self.assertEqual(len(json.loads(cp.read_text())["segments"]),1)
            # Simulate a process crash after writing a partial next segment.
            with part.open("ab") as handle: handle.write(b"ef")
            cancelled=ScriptedFetch([KeyboardInterrupt()])
            with self.assertRaises(KeyboardInterrupt):
                manager.install_kimi_segmented(dest,manifest,cancelled,segment_bytes=4)
            self.assertEqual(part.read_bytes(),b"abcd")
            self.assertFalse(dest.exists())
            # A different repository must not inherit the paused transfer, even
            # with an identical revision and file name.
            saved=cp.read_bytes()
            wrong=ScriptedFetch([])
            with self.assertRaisesRegex(manager.qwen.Rejected,"invalid_resume_state"):
                manager.install_kimi_segmented(dest,{**manifest,"repository":"mlx-community/other"},wrong,segment_bytes=4)
            self.assertFalse(wrong.requests)
            other=root/"deepseek14"
            payload=b"other"
            fetch2=ScriptedFetch([FakeResponse(payload)])
            manager.install_model("deepseek14",other,{**self.fixture(payload),"repository":"mlx-community/other"},fetch2)
            self.assertEqual([r[1] for r in fetch2.requests],[None])
            self.assertIn("/mlx-community/other/",fetch2.requests[0][0])
            self.assertEqual(cp.read_bytes(),saved)
            self.assertEqual(part.read_bytes(),b"abcd")
            retry=ScriptedFetch([segment(4,7),segment(8,11)])
            manager.install_kimi_segmented(dest,manifest,retry,segment_bytes=4)
            self.assertEqual((other/"model.safetensors").read_bytes(),payload)
            self.assertEqual([r[1] for r in retry.requests],["bytes=4-7","bytes=8-11"])
            self.assertEqual((dest/"model.safetensors").read_bytes(),content)
            self.assertEqual(foreign.read_text(),"keep")
            self.assertFalse(work.exists())
            with self.assertRaisesRegex(manager.qwen.Rejected,"destination_exists"):
                manager.install_kimi_segmented(dest,manifest,retry,segment_bytes=4)

    def test_kimi_wrong_range_hash_and_checkpoint_rejected(self):
        content=b"abcdefghijkl"
        manifest={**self.fixture(content),"architecture":"kimi_linear"}
        def response(data,start,end,**headers):
            return FakeResponse(data,status=206,headers={"Content-Range":f"bytes {start}-{end}/12","Content-Length":str(end-start+1),**headers})
        with tempfile.TemporaryDirectory() as tmp,patch.object(manager,"emit"),patch.object(manager.shutil,"disk_usage",return_value=type("Disk",(),{"free":2**40})()):
            dest=Path(tmp)/"kimi"
            first=ScriptedFetch([response(b"abcd",0,3),response(b"efgh",3,6)])
            with self.assertRaisesRegex(manager.qwen.Rejected,"invalid_segment_range"):
                manager.install_kimi_segmented(dest,manifest,first,segment_bytes=4)
            self.assertFalse(dest.exists())
            invalid=(FakeResponse(content),response(b"efgh",4,7,**{"Content-Length":"5"}),
                     response(b"efgh",4,7,**{"Content-Encoding":"gzip"}),
                     response(b"efgh!",4,7),
                     FakeResponse(b"efgh","https://untrusted.invalid/a",206,{"Content-Range":"bytes 4-7/12","Content-Length":"4"}))
            for item in invalid:
                with self.assertRaises(manager.qwen.Rejected):
                    manager.install_kimi_segmented(dest,manifest,ScriptedFetch([item]),segment_bytes=4)
                self.assertFalse(dest.exists())
            work=Path(tmp)/".letter-kimilinear-resume-immutable"/"parts"
            part=work/"model.safetensors.partial"
            part.write_bytes(b"xxxx")
            with self.assertRaisesRegex(manager.qwen.Rejected,"resume_digest_mismatch"):
                manager.install_kimi_segmented(dest,manifest,ScriptedFetch([]),segment_bytes=4)
            part.write_bytes(b"abcd")
            wrong=ScriptedFetch([response(b"efgh",4,7),response(b"XXXX",8,11)])
            with self.assertRaisesRegex(manager.qwen.Rejected,"model_digest_mismatch"):
                manager.install_kimi_segmented(dest,manifest,wrong,segment_bytes=4)
            self.assertFalse(dest.exists())

    def test_kimi_resume_lock_rejects_parallel_install_and_symlink(self):
        import fcntl
        manifest={**self.fixture(b"abcdefghijkl"),"architecture":"kimi_linear"}
        with tempfile.TemporaryDirectory() as tmp,patch.object(manager,"emit"):
            root=Path(tmp); dest=root/"kimi"; cache=root/".letter-kimilinear-resume-immutable"
            cache.mkdir(mode=0o700)
            fd=manager.private_resume_file(cache/"lock",manager.os.O_CREAT|manager.os.O_RDWR)
            try:
                fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
                with self.assertRaisesRegex(manager.qwen.Rejected,"download_already_active"):
                    manager.install_kimi_segmented(dest,manifest,ScriptedFetch([]),segment_bytes=4)
            finally:
                manager.os.close(fd)
            (cache/"assets").symlink_to(root,target_is_directory=True)
            with self.assertRaisesRegex(manager.qwen.Rejected,"invalid_resume_state"):
                manager.install_kimi_segmented(dest,manifest,ScriptedFetch([]),segment_bytes=4)
            self.assertFalse(dest.exists())


    def test_kimi_complete_small_files_reused_across_weight_pause(self):
        config=b"cfg"; weight=b"abcdefghijkl"
        file=lambda data: {"size":len(data),"sha256":hashlib.sha256(data).hexdigest()}
        manifest={**self.fixture(weight),"architecture":"kimi_linear","files":{"config.json":file(config),"model.safetensors":file(weight)}}
        with tempfile.TemporaryDirectory() as tmp,patch.object(manager,"emit"),patch.object(manager,"KIMI_SEGMENT_BYTES",4),patch.object(manager.shutil,"disk_usage",return_value=type("Disk",(),{"free":2**40})()):
            root=Path(tmp);dest=root/"kimi"
            initial=ScriptedFetch([FakeResponse(config,headers={"Content-Length":"3"}),KeyboardInterrupt()])
            # Exercise the exact entry path used by the native installer.
            real=manager.install_kimi_segmented
            with patch.object(manager,"install_kimi_segmented",side_effect=lambda d,m,f: real(d,m,f,segment_bytes=4)):
                with self.assertRaises(KeyboardInterrupt):
                    manager.install_model("kimilinear",dest,manifest,initial)
            self.assertFalse(dest.exists())
            self.assertEqual(initial.requests[0][1],None)
            cache=root/".letter-kimilinear-resume-immutable"/"assets"
            self.assertEqual((cache/"config.json").read_bytes(),config)
            steps=[FakeResponse(weight[start:start+4],status=206,headers={"Content-Range":f"bytes {start}-{start+3}/12","Content-Length":"4"}) for start in (0,4,8)]
            retry=ScriptedFetch(steps)
            manager.install_kimi_segmented(dest,manifest,retry,segment_bytes=4)
            self.assertEqual([r[1] for r in retry.requests],["bytes=0-3","bytes=4-7","bytes=8-11"])
            self.assertEqual((dest/"config.json").read_bytes(),config)
            self.assertEqual((dest/"model.safetensors").read_bytes(),weight)

    def test_kimi_explicit_cleanup_only_known_cache(self):
        manifest={**self.fixture(b"abcdefghijkl"),"architecture":"kimi_linear"}
        with tempfile.TemporaryDirectory() as tmp,patch.object(manager,"emit"),patch.object(manager.shutil,"disk_usage",return_value=type("Disk",(),{"free":2**40})()):
            root=Path(tmp);dest=root/"kimi";other=root/"other";other.write_text("keep")
            fetch=ScriptedFetch([FakeResponse(b"abcd",status=206,headers={"Content-Range":"bytes 0-3/12","Content-Length":"4"}),KeyboardInterrupt()])
            with self.assertRaises(KeyboardInterrupt):
                manager.install_kimi_segmented(dest,manifest,fetch,segment_bytes=4)
            work=root/".letter-kimilinear-resume-immutable"/"parts"
            unknown=work/"unknown";unknown.write_text("do not remove")
            with self.assertRaisesRegex(manager.qwen.Rejected,"invalid_resume_state"):
                manager.discard_kimi_resume(dest,manifest)
            self.assertTrue((work/"model.safetensors.partial").exists())
            self.assertEqual(unknown.read_text(),"do not remove")
            unknown.unlink()
            manager.discard_kimi_resume(dest,manifest)
            self.assertFalse(work.exists());self.assertEqual(other.read_text(),"keep")
            self.assertFalse(dest.exists())


if __name__=="__main__": unittest.main()
