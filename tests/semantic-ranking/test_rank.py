"""Synthetic contract test for optional BGE ranker; no model inference/download."""
import importlib.util
import io
import json
from pathlib import Path
import unittest

path=Path(__file__).resolve().parents[2]/"tools/semantic-ranking/rank.py"
spec=importlib.util.spec_from_file_location("rank",path)
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
data=r.load_catalog()


def vector(i):
    return [1.0 if k==i else 0.0 for k in range(512)]


class Encoder:
    def __init__(self):
        self.calls=[]
        self.words=[row[0] for group in data["groups"].values() for row in group]
    def embed(self,texts,query=False):
        self.calls.append((len(texts),query))
        if query:
            assert len(texts)==1
            assert "抽水设备" in texts[0]
            return [vector(self.words.index("水泵"))]
        assert len(texts)==len(self.words)
        return [vector(i) for i in range(len(texts))]


def request(**kwargs):
    return {"kind":"工作联系函","prefix":"水","hints":["抽水设备"],
            "candidates":["水表","水泵","水管","水井","水位"]}|kwargs


class Contract(unittest.TestCase):
    def test_strict_request(self):
        for invalid in [request(hints=["某真实小区"]),request(hints=["2026"]),request(hints=["抽水设备","抽水设备"]),
                        request(candidates=["水表","水泵","电表"]),request(candidates=["水表","水泵"]),
                        request(candidates=["水表","水泵","水泵"]),request(kind="私人文档"),request(prefix="未知"),
                        request(document="不得接收原稿"),request(hints=[]),request(hints=[{}])]:
            self.assertEqual(r.Ranker(data).rank(invalid),{"mode":"rejected","order":[]})

    def test_persistent_cache_and_fallback(self):
        self.assertEqual(r.Ranker(data).rank(request()),{"mode":"baseline","order":[0,1,2,3,4]})
        fake=Encoder();ranker=r.Ranker(data,fake)
        for _ in range(3):
            result=ranker.rank(request())
            self.assertEqual(result,{"mode":"semantic","order":[1,0,2,3,4]})
        self.assertEqual(fake.calls,[(len(fake.words),False),(1,True),(1,True),(1,True)])
        self.assertEqual(ranker.rank(request(hints=["非法"])),{"mode":"rejected","order":[]})
        self.assertEqual(len(fake.calls),4)

    def test_unique_protection_and_equal_confidence_scope(self):
        fake=Encoder();ranker=r.Ranker(data,fake)
        # Even a model preferring another term never runs for explicit
        # unique professional signal or the sprinkler/fire alias.
        out=ranker.rank(request(hints=["水泵运行"]))
        self.assertEqual(out,{"mode":"rule","order":[1,0,2,3,4]})
        out=ranker.rank(request(prefix="消",hints=["喷淋"],candidates=["消除","消防","消耗","消毒"]))
        self.assertEqual(out,{"mode":"rule","order":[1,0,2,3]})
        self.assertEqual(len(fake.calls),1)
        class Outside(Encoder):
            def embed(self,texts,query=False):
                if query:
                    self.calls.append((len(texts),query))
                    return [vector(self.words.index("水表"))]
                return super().embed(texts,query)
        outside=Outside()
        out=r.Ranker(data,outside).rank(request(hints=["水泵运行","水位监测"]))
        self.assertEqual(out,{"mode":"baseline","order":[1,4,0,2,3]})
        self.assertEqual(len(outside.calls),2)

    def test_timeout_bad_vector_and_ties(self):
        fake=Encoder();times=iter([0.,1.])
        ranker=r.Ranker(data,fake,clock=lambda:next(times))
        self.assertEqual(ranker.rank(request())["mode"],"baseline")
        class Broken(Encoder):
            def embed(self,texts,query=False):
                if query:return [[float("nan")]*512]
                return super().embed(texts,query)
        self.assertEqual(r.Ranker(data,Broken()).rank(request())["mode"],"baseline")
        class Tie(Encoder):
            def embed(self,texts,query=False):
                return [vector(0)]*len(texts)
        self.assertEqual(r.Ranker(data,Tie()).rank(request())["mode"],"baseline")

    def test_framing(self):
        source=io.BytesIO((json.dumps(request(),ensure_ascii=False)+"\n"+'{"prefix":"水","prefix":"电"}\n').encode())
        output=io.BytesIO()
        self.assertEqual(r.serve(source,output,r.Ranker(data)),0)
        self.assertEqual([json.loads(line)["mode"] for line in output.getvalue().splitlines()],["baseline","rejected"])
        self.assertEqual(r.serve(io.BytesIO(b"x"*(r.MAX_FRAME+1)),io.BytesIO(),r.Ranker(data)),1)


if __name__=="__main__":
    unittest.main()
