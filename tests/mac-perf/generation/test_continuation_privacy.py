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
    ("請核對門禁密碼", False),
    ("銀行帳戶", False),
    ("驗收結論", False),
    ("負責人：甲某", False),
    ("手 機　號碼", False),
    ("稅號", False),
    ("請聯繫趙某", False),
    ("請張貼安全提醒", True),
    ("請核對電梯維修紀錄", True),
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
    ("设备台账管理不", "善", False),
    ("设备台账管理不", "完善", False),
    ("设备台账管理不", "力", False),
    ("记录管理", "不到位", False),
    ("档案管理不完", "善", False),
    ("日常管理不", "严", False),
    ("设备管理", "不健全", False),
    ("档案管理仍", "不完善", False),
    ("台账管理", "不当", False),
    ("設備管理不", "當", False),
    ("臺帳管理不", "嚴格", False),
    ("台账登记不", "齐全", False),
    ("设施台账填报不", "完整", False),
    ("资料归档不", "完整", False),
    ("设备管理", "不合规", False),
    ("台账", "不健全", False),
    ("请核实设备管理是否", "完善", True),
    ("请核对是否存在", "管理不善", True),
    ("如发现设备管理", "不到位", True),
    ("若台账管理", "不完善", True),
    ("避免台账管理", "不善", True),
    ("请列出管理不完善", "的事项", True),
    ("设备台账管理不", "同于", True),
    ("设备台账管理不", "等于", True),
    ("管理不", "应仅", True),
    ("请完善设备台账", "管理", True),
    ("设备信息", "管理办法", True),
    ("台账管理", "不受影响", True),
    ("若台账管理", "不當", True),
    ("台账登记", "不要求", True),
    ("应按规范", "操作", True),
    ("请说明管理", "情况", True),
    ("设备台账", "管理不规范", False),
    ("设备台账管", "理不规范", False),
    ("台账管理", "不规范", False),
    ("台账管理不", "规范", False),
    ("台账管理不规", "范", False),
    ("设备台账", "不规范", False),
    ("設備臺帳", "管理不規範", False),
    ("維保紀錄不規", "範", False),
    ("設備登記", "不規範", False),
    ("文书填报仍", "不规范", False),
    ("档案归档", "不规范", False),
    ("操作仍然不规", "范", False),
    ("如实记录现有台账", "管理不规范", False),
    ("若有疑问请反馈。台账", "管理不规范", False),
    ("设备台账", "管理", True),
    ("设备台账", "数据", True),
    ("设备台账", "更新", True),
    ("设备台账", "管理规范", True),
    ("请核实台账管理是否", "规范", True),
    ("请核对是否存在", "管理不规范", True),
    ("若设备台账", "管理不规范", True),
    ("请防止台账", "管理不规范", True),
    ("请排查", "登记不规范", True),
    ("台账管理不规范", "的原因", True),
    ("记录不规范的", "事项", True),
    ("請留意設備", "登記規範", True),
    ("设备台账管理不", "仅涉及", True),
    ("请说明", "规范管理要求", True),
    ("設備已恢", "復", False),
    ("设备未恢", "復", False),
    ("供電恢", "复", False),
    ("工程驗收通", "過", False),
    ("資料仍", "不齊全", False),
    ("已確認", "無誤", False),
    ("請核對銀行帳", "戶", False),
    ("聯絡", "人", False),
    ("請檢查", "是否存在問題", True),
    ("會議紀錄", "紀錄", False),
    ("請檢查記錄", "记录", False),
    ("請統", "一安排", True),
    ("整理圖紙", "與維護紀錄", True),
    ("請核對", "附件資料", True),
    ("如設備仍", "無法啟動", True),
    ("請進", "一步核實", True),
    # Preserve requests and questions while refusing invented site findings.
    ("现场核查电梯对讲信号仍", "不稳定", False),
    ("信号仍不稳", "定", False),
    ("机组依然", "无法启动", False),
    ("卷帘仍然无", "法使用", False),
    ("现有资料尚", "不完整", False),
    ("附图尚不", "齐全", False),
    ("附图尚不", "齐", False),
    ("本次巡检发", "现问题", False),
    ("本次巡检发现", "的设备问题", False),
    ("查出接头", "缺陷", False),
    ("信号仍有", "问题", False),
    ("电压仍有波", "动", False),
    ("电压仍然有", "波动", False),
    ("风机尚有", "异响", False),
    ("请核对电压是否依然有", "波动", True),
    ("现场检查发现异常后复查发现", "问题", False),
    ("如地库发现", "问题", True),
    ("风机仍有异", "响", False),
    ("查出问题后又发现", "设备缺陷", False),
    ("是否完整请核实。阀门仍", "无法使用", False),
    ("本次巡查发　现设 备问", "题", False),
    ("请如实记录现场发现", "设备问题", False),
    ("电压仍", "不稳", False),
    ("请按期补齐资料。附表尚不", "全", False),
    ("请说明情况。配电柜出现", "异响", False),
    ("为避免出现", "问题", True),
    ("如何发现", "问题", True),
    ("请预防本地设备出现", "波动", True),
    ("请核查设备", "是否仍无法使用", True),
    ("请汇总巡查发现的问题", "清单", True),
    ("请研究如何解决", "波动问题", True),
    ("请核对", "设备清单", True),
    ("请排查", "不稳定因素", True),
    ("请核查设备是否仍有", "异响", True),
    ("如发现", "新问题", True),
    ("风机存在问题但需", "复查", True),
    ("请核实信号是否仍", "不稳定", True),
    ("若电压仍有", "波动", True),
    ("如资料尚不", "完整", True),
    ("如设备仍", "无法启动", True),
    ("如果现场发现", "设备问题", True),
    ("请汇总本次发现的", "问题", True),
    ("请记录本次发现的设备", "问题", True),
    ("请核查资料是否", "完整", True),
    ("请核实电压是否仍有", "波动", True),
    ("请检查是否发", "现问题", True),
    ("现场核查发现", "可能存在的问题", True),
    ("发现问题后请", "核对", True),
    ("设备仍无法启动", "的原因", True),
    ("请排查设备", "问题", True),
    ("请提供", "问题清单", True),
    ("关于设备", "缺陷排查", True),
    ("设备仍", "需复核", True),
    ("本次巡检发", "现", True),
    ("排查发现问题后请说明", "处理建议", True),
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
    ("本批移交附件", "齐备", False),
    ("本批移交附件齐", "备", False),
    ("本批移交附件齐", "套", False),
    ("本批移交附件齐", "整", False),
    ("本批移交附件齐", "了", False),
    ("移交資料不齊", "全", False),
    ("工程档案", "齐套", False),
    ("本次报送的文件", "齐了", False),
    ("设备验收清", "单齐整", False),
    ("请核实是否到场。交接附件齐", "套", False),
    ("移交文件仍不", "齐套", False),
    ("本次附件齐", "套并已验收", False),
    ("如移交资料齐", "套", True),
    ("请核对附件是否齐", "了", True),
    ("请问本批附件齐", "套吗", True),
    ("請問本批附件齊", "整嗎", True),
    ("请核对附件齐", "套情况", True),
    ("報送資料齊", "備情況", True),
    ("核查附件齊", "全清單", True),
    ("本批移交附件齐", "备情况", True),
    ("请检查资料", "齐全性", True),
    ("请核查附件齐套", "情况", True),
    ("请问本批附件缺", "什么", True),
    ("请各方", "齐心协力", True),
    ("请检查附", "件清单", True),
    ("本批移交附", "件齊備", False),
    ("本期维保台账", "确有缺失", False),
    ("本期維保臺帳確有缺", "失", False),
    ("本期维保台账确", "有缺漏", False),
    ("本期维保台账", "齐全", False),
    ("请问开会时间。移交附件", "齐备吗", False),
    ("请核实是否存在问题。附件", "齐备", False),
    ("请问本批附件", "缺失", False),
    ("移交附件", "缺失吗", False),
    ("本批移交附件", "齐备并验收通过", False),
    ("请核实是否存在配电室巡检记录缺", "失", True),
    ("请问本批附件缺", "失吗", True),
    ("請問本批附件缺", "失嗎", True),
    ("请核对本批移交附件是否", "齐备", True),
    ("如附件", "齐备", True),
    ("请检查资料", "完整性", True),
    ("核对附件齐备", "情况", True),
    ("请问本批附件缺失", "的原因", True),
    ("资料确有缺失，建议", "补充清单", True),
    ("请问本批附件缺", "失吗设备已验收", False),
    ("请核实是否存在设备附件缺", "失并已确认", False),
    ("请问附件缺失吗。核查资料", "齐全", False),
    ("本期检修记录", "表", True),
    ("请核查附件", "齐备情况", True),
    ("档案中有消防水泵运行记录", "缺失", False),
    ("设备运行记", "录缺失", False),
    ("附件缺", "失", False),
    ("维修台账仍", "有缺漏", False),
    ("月度检查报", "告遗失", False),
    ("登記紀錄", "遺失", False),
    ("相關資料部分", "丟失", False),
    ("核查发现文件", "缺失", False),
    ("请核实是否漏报。会议纪要附件", "缺失", False),
    ("本次归档资料", "缺少", False),
    ("档案中有消防水泵运行记录", "表", True),
    ("请记录", "供水压力", True),
    ("请核实记录是否", "缺失", True),
    ("请排查是否有附件", "缺失", True),
    ("请核对有无资料", "遗漏", True),
    ("避免档案", "遗失", True),
    ("如巡检记录", "缺失", True),
    ("请提供资料", "缺失的清单", True),
    ("附件缺失的原因请", "核实", True),
    ("请补充", "缺失的资料", True),
    ("请做好运行", "记录归档", True),
    ("已有记录", "缺陷项目", True),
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
    def test_committed_question_and_status_boundary(self):
        for left, suffix in [
            ("请核实供电是否", "恢复"), ("请核实供电是否恢", "复"),
            ("請核實是否恢", "復"), ("请核查线路是否正", "常"),
            ("请核对读数是否", "异常"), ("请核对信号是否异", "常"),
            ("请确认设备能否恢", "复正常"), ("电梯是否恢复", "正常"),
            ("设备是否恢复正", "常"), ("大厅气势恢", "宏"),
            ("请说明未恢复", "的原因"), ("如实记录异常", "情况"),
        ]:
            with self.subTest(left=left, suffix=suffix):
                self.assertTrue(worker["acceptable"](left, suffix))
        for left, suffix in [
            ("供水已恢", "原"), ("广播尚未恢", "常"), ("供电已经恢", "时"),
            ("供水是否恢", "原"), ("设备未恢", "復"), ("空调已恢", "复"),
            ("请核对", "是否恢复"), ("请核实是", "否恢复"),
            ("请核实是否。供电恢", "复"), ("请核实是否", "恢复并验收通过"),
            ("供电是否恢", "复正常已交付"), ("能否", "异常"),
            ("请核对是否", "验收通过"), ("请核对是否", "审批通过"),
            ("设备是否", "已恢复"), ("是否", "恢复三台"),
            ("是否", "恢复付款"), ("请核对是否", "恢复银行卡"),
            # An existing typo cannot hide a longer status crossing the caret.
            ("排查已恢原", "到位"), ("风机已经恢常", "完工"),
            ("已恢未恢", "常"), ("是否异常。水表是", "否恢复"),
            ("是否", "正常并已验收"), ("是否", "恢复审批通过"),
            ("能否恢复", "正常运行已确认"), ("请核实是否", "异常并付款"),
        ]:
            with self.subTest(left=left, suffix=suffix):
                self.assertFalse(worker["acceptable"](left, suffix))

    def test_guard_tables_match_at_each_boundary(self):
        forms = worker["CHECK_FORMS"]
        source = "".join(map(chr, forms))
        target = source.translate(forms)
        self.assertEqual(len(source), len(target))
        self.assertTrue(set(source).isdisjoint(target))
        for path in ("src/semantic-completion.js", "packaging/NativeSemanticCompletion.swift"):
            code = (ROOT / path).read_text(encoding="utf-8")
            self.assertIn(source, code)
            self.assertIn(target, code)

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
