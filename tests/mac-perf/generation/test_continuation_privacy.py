"""Synthetic checks for the opt-in Mac continuation worker. No weights, UI or network."""
import json
from pathlib import Path
import queue
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[3]
worker = runpy.run_path(str(ROOT / "local_ai/continuation.py"))
common = worker["sibling"]()

INPUTS = (
    ("门禁口令：样例文本", False),
    ("项目负责人：甲某", False),
    ("请张经理核对清单", False),
    ("值班长王某提示", False),
    ("工程部陈某已联系", False),
    ("请张贴安全提示", True),
    ("请协调设备管理部安排巡查", True),
    ("门禁密码：仅为样例", False),
    ("请核对门禁卡领用记录", True),
    ("关于分公司消防设施维护", True),
)
OUTPUTS = (
    # Preserve requests and questions while refusing invented site findings.
    ("本次排查发现", "部分设备损坏", False),
    ("请如实记录现场查出", "安全隐患", False),
    ("请检查门锁", "是否存在安全风险", True),
    ("巡检发现", "可能存在的风险", True),
    ("请排查", "安全隐患", True),
    ("如发现灯具", "存在破损", True),
    ("本次巡检发现", "部分区域存在安全隐患", False),
    ("本次巡检发现公共区域照明", "系统存在部分灯具损坏", False),
    ("巡查发现外墙存在安", "全隐患", False),
    ("查出消防隐", "患", False),
    ("发现设备损", "坏", False),
    ("本次核查发现", "开关失灵", False),
    ("管线出现", "渗漏", False),
    ("库房存在", "火灾风险", False),
    ("请核实是否漏报。现场查出", "重大隐患", False),
    ("前段如发现问题，现有机组出现", "破损", False),
    ("发现隐患后又发现", "门锁损坏", False),
    ("现场不存", "在风险", False),
    ("本次巡检发现", "部分", True),
    ("本次巡检发现公共区域照明", "设施", True),
    ("请核实", "是否存在安全隐患", True),
    ("请确认是否存在安", "全隐患", True),
    ("如发现", "安全隐患", True),
    ("排查可能存", "在的安全隐患", True),
    ("发现安全隐患后请", "记录", True),
    ("请提供", "安全隐患排查记录", True),
    ("请排查", "存在的安全隐患", True),
    ("请留意", "损坏情况", True),
    ("应及时发现", "安全隐患", True),
    ("请核对设备有无", "损坏", True),
    ("请核查", "配电箱", True),
    ("关于消防水泵", "运行记录", True),
    ("评估可能出现", "渗漏的部位", True),
    ("请提供存在", "安全隐患的设备清单", True),
    ("经查，渗漏已", "消除", False),
    ("该隐患已整", "改到位", False),
    ("本次费用已结", "清", False),
    ("该事项已办", "结", False),
    ("请备妥税", "号", False),
    # A shorter match on the left must not mask another spanning the join.
    ("该隐患已整改", "到位", False),
    ("该材料已签", "发", False),
    ("稽核费用已付", "款", False),
    ("消防系统", "一套", False),
    ("本次验收通", "过", False),
    ("请核对", "三台", False),
    ("请核对", "一台", False),
    # Reject invented names, including a partial surname after an office
    # or a staff role. Normal duties are still admissible at that position.
    ("现场值班", "长王伟", False),
    ("需补充材", "科部王", False),
    ("由巡查组", "长陈", False),
    ("请联系", "赵某", False),
    ("记录请转交", "欧阳", False),
    ("工程部", "李工", False),
    ("值班", "长安排", True),
    ("请落实", "班组长职责", True),
    ("请将材料交给工程部", "核对", True),
    ("请张", "贴提示", True),
    ("请核", "实情况", True),
    ("请领取", "门禁卡", True),
)
# These joins contain a lexical 一. They do not authorize any quantity.
LEXICAL = (("请统", "一安排", True), ("请进", "一步核实", True))


class ContinuationPrivacy(unittest.TestCase):
    def test_input(self):
        for prefix, expected in INPUTS:
            with self.subTest(prefix=prefix):
                self.assertEqual(worker["eligible"](common, prefix), expected)

    def test_join(self):
        for prefix, suffix, expected in OUTPUTS:
            with self.subTest(prefix=prefix, suffix=suffix):
                self.assertEqual(worker["acceptable"](prefix, suffix), expected)

    def test_lexical_join(self):
        for prefix, suffix, expected in LEXICAL:
            with self.subTest(prefix=prefix, suffix=suffix):
                self.assertEqual(worker["acceptable"](prefix, suffix), expected)

    def test_cancel_then_next_scope(self):
        # The native owner drains the cancelled slot before sending the next edit.
        # Drive the real frame reader and writer without starting a model process.
        records, seen = [], []
        lines = queue.Queue()
        old, new = "a"*32, "b"*32

        def frame(data):
            lines.put(json.dumps(data, ensure_ascii=False).encode() + b"\n")

        def request(ident, scope, prefix):
            frame(dict(id=ident, scope=scope, kind="工作联系函", field="body", prefix=prefix))

        class Pipe:
            def readline(self, _limit):
                return lines.get(timeout=3)

            def write(self, raw):
                data = json.loads(raw)
                if data.get("ready"):
                    request(old, "c"*32, "请核对")
                    return
                key = data["id"], data["phase"]
                records.append((*key, data["options"]))
                if key == (old, "first"):
                    frame({"cancel": old})
                elif key == (old, "end"):
                    request(new, "d"*32, "请查阅")
                else:
                    lines.put(b"")

            def flush(self):
                pass

        class Probe:
            metal = False

            def clear(self):
                pass

            def generate(self, prefix, scope, cancel, deadline, first):
                timing = [2, 0, 0, 0]
                seen.append((prefix, scope[0]))
                if prefix == "请核对":
                    first(["图纸"], timing)
                    if not cancel.wait(1):
                        raise AssertionError("cancel frame not received")
                    return ["图纸"], timing
                return ["资料"], timing

        pipe = Pipe()
        status = worker["serve"](common, Probe(), {"工作联系函"}, pipe, pipe, idle=2)
        self.assertEqual(status, 0)
        self.assertEqual(seen, [("请核对", "c"*32), ("请查阅", "d"*32)])
        self.assertEqual(records, [(old, "first", ["图纸"]), (old, "end", []), (new, "end", ["资料"])])


if __name__ == "__main__":
    unittest.main()
