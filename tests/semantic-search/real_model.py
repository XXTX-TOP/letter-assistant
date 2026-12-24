"""Real-model test. Preparation may use network, inference cannot."""
import importlib.util
import os
from pathlib import Path
import socket
import sys
import tempfile
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("semantic_search",Path(__file__).resolve().parents[2]/"tools/semantic-search/search.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def no_network(*a,**k):
    raise AssertionError("Network access attempted during local inference")

with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp)
    model=root/"public-model";m.prepare(model)
    with patch.object(socket.socket,"connect",no_network),patch.object(socket.socket,"connect_ex",no_network):
        encoder=m.BGE(model)
        synthetic=[
            ("资料","关于移交档案的函","请将已完成项目的技术档案、图纸及电子文件移交归档。"),
            ("会议","关于召开交流会的函","拟召开专题会议，请各有关单位安排参会人员并报送名单。"),
            ("财务","关于核对费用的函","请财务人员复核报销金额、发票和付款明细。"),
        ]
        paths=[]
        for i,(tag,title,body) in enumerate(synthetic):
            path=root/f"{i}.json";m.write_json(path,{"schema":m.SOURCE,"id":tag,"digest":str(i)*64,"title":title,"body":body})
            paths.append(path)
        index=root/"index.json"
        assert m.build(paths,index,encoder)==3
        for query,expected in [("寻找交接文档的沟通记录","资料"),("以前开会叫大家参加的文件","会议"),("查找账款和票据确认事项","财务")]:
            hits=m.search(index,query,encoder)["results"]
            assert hits[0]["id"]==expected, [x["id"] for x in hits]
        m.clear(index)
        assert not index.exists()
print("Official pinned BGE model: three synthetic paraphrase retrievals, offline inference, rebuildable local index PASS")
