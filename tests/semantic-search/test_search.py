import importlib.util
from pathlib import Path
import tempfile
import json
import unittest

spec=importlib.util.spec_from_file_location("semantic_search",Path(__file__).resolve().parents[2]/"tools/semantic-search/search.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class Fixture:
    """Test index lifecycle only; never label these vectors real AI."""
    def embed(self,texts,query=False):
        return [[float(i==(0 if "资料" in t else 1)) for i in range(m.DIMENSION)] for t in texts]

class Lifecycle(unittest.TestCase):
    def test_index(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);paths=[]
            for i,body in enumerate(["请移交资料"*90,"请召开年度会议"]):
                p=root/f"{i}.json";m.write_json(p,{"schema":m.SOURCE,"id":str(i),"digest":str(i)*64,"title":"函件","body":body})
                paths.append(p)
            index=root/"index.json"
            self.assertEqual(m.build(paths,index,Fixture()),2)
            self.assertNotIn("资料",index.read_text())
            self.assertGreater(len(m.load_index(index)["entries"][0]["vectors"]),1)
            self.assertEqual(m.search(index,"查询资料",Fixture())["results"][0]["id"],"0")
            self.assertRaises(ValueError,m.build,[paths[0],paths[0]],index,Fixture())
            self.assertEqual(len(m.load_index(index)["entries"]),2)
            m.build([paths[1]],index,Fixture());self.assertEqual(len(m.load_index(index)["entries"]),1)
            m.clear(index);self.assertFalse(index.exists())
    def test_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertRaises(ValueError,m.verify,Path(tmp))
            p=Path(tmp)/"index.json";p.write_text('{"schema":"other"}')
            self.assertRaises(ValueError,m.clear,p);self.assertTrue(p.exists())

if __name__=="__main__":unittest.main()
