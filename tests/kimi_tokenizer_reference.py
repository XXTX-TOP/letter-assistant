"""Golden IDs from official tiktoken 0.14.0, exact verified public rank file.
This test downloads no weights and runs no model inference."""
import json
from pathlib import Path
import sys
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from local_ai import qwen
rank_path=Path(sys.argv[1])
qwen.file_digest(rank_path,qwen.MODELS["kimilinear"]["files"]["tiktoken.model"])
tokenizer=qwen.KimiTokenizer(qwen.kimi_ranks(rank_path))
golden=json.loads("[[\"消防系统运行情况。\",[12592,2703,144366,292]],[\"请贵单位核实A-001，金额123.45元，尚未审批。\",[2066,3460,3845,33189,32,12,6892,378,13567,6694,13,2899,1218,378,17794,16825,292]],[\"中文English测试 COVID-19\",[16717,44372,9555,14978,16040,12,920]],[\"特殊表情😀👨‍👩‍👧‍👦、标点……\\n  换行\\r\\n空格\\t\",[7734,16634,134750,222,64390,101,67963,64390,102,67963,64390,100,67963,64390,99,343,124760,30341,198,220,220,2939,616,462,103839,197]],[\"a ,b\",[64,3100,65]],[\"  三个空格   \",[220,220,6888,103839,274]],[\"é à café\\n\",[1941,11074,70591,198]],[\"한글 ひらがな カタカナ 𠀀\",[17079,113907,220,127935,16800,10389,11839,220,26121,21449,26121,42125,220,172,254,222,222]]]")
for source,ids in golden:
    assert tokenizer.encode(source)==ids
    assert tokenizer.decode(ids)==source
assert tokenizer.encode("甲乙"*400)==[107012]*400
assert tokenizer.decode([107012]*400)=="甲乙"*400
assert tokenizer.encode("消防系统运行情况。")==[12592,2703,144366,292]
print("PASS Kimi tokenizer reference IDs, Unicode, bounded long text; no weights/predictions")
