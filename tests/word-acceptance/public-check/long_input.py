"""Make one fully synthetic long public-area letter with the four reference charts."""
import argparse
import base64
import json
import sys
from pathlib import Path

from word_parts import snapshot, unpack, insist

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pinned_docx import checked_sample

BODY = """为便于对照公共区域交接记录和现场照片，我方对入口、中庭、连廊及出口四处资料进行了梳理。现将需要双方共同核实的事项函告贵处，请协助核对点位、使用范围和相关资料，并反馈复核安排。
一、入口标识与现场位置
登记表中两处入口沿用了同一名称，平面示意与照片拍摄方向尚未对应。请对照总平面图，在原有位置编号后补录朝向及临近通道，便于后续复查。原记录暂予保留，不将名称差异直接判定为现场缺项。
二、中庭铺装与交接边界
现有照片能反映局部铺装情况，未完整显示本次交接范围。请协助提供中庭铺装分区资料，在现场共同核对分界线和已登记的问题点位。若涉及不同施工单位，请分别列明负责范围及对接人员。
三、连廊资料与现场复核
部分照片只标明楼栋，缺少所在楼层及观察方向。请按楼栋、楼层、连廊起止点补充说明，在原照片后附对应的复拍记录。如暂时无法进入，请单列受限区域和后续可复查时间，不按已复查统计。
四、出口资料与后续反馈
出口点位的交接日期与资料登记日期不一致。请先核实两个日期各自代表的业务环节，再根据交接记录、现场照片和后续补充材料确认应采用的日期。尚无依据的事项仍按待核登记。
五、需协调事项
请贵处指定一名联络人，组织现场复核并汇总差异。各项资料均按原始编号对照，已有记录保持原样，补充内容另列。确需更改位置或范围的，请注明原因、确认人和对应凭证。
请于十二月二十三日前反馈可安排现场复核的时间、参加人员和资料清单。本函所附图形仅用来说明核对顺序，不代表现场实测结果。"""


def make(sample):
    payload = checked_sample("four-original", sample)
    files = unpack(payload)
    pictures = [p for row in snapshot(payload)["paragraphs"] for p in row["pictures"]][1:]
    insist(len(pictures) == 4, "Expected four reference pictures after the logo")
    blocks = []
    for i, (caption, picture) in enumerate(zip(["入口", "中庭", "连廊", "出口"], pictures), 1):
        data = base64.b64encode(files[picture["part"]]).decode("ascii")
        blocks.append({"kind": "photo", "trade": "", "drawing": "", "place": "", "problem": "",
                       "advice": "", "caption": f"图 {i}  {caption}示意图",
                       "pics": [{"url": "data:image/png;base64,"+data, "w": 480, "h": 180}]})
    return {"version": 1, "level": "普通", "template": "november", "mode": "both", "footerMode": "standard",
            "agent": "", "receiver": "", "salute": "auto", "embed": False, "sync": False,
            "subject": "关于协助复核公共区域交接资料的函", "to": "模拟协作处", "org": "示例物业管理有限公司",
            "branch": "示例分公司", "stem": "LAB", "seq": "018", "numberYear": "2026", "numberMonth": "12",
            "date": "2026-12-16", "signDate": "2026-12-16", "body": BODY, "closing": "特此函达。",
            "attachment": "现场示意图四幅", "blocks": blocks}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("four_original", type=Path)
    parser.add_argument("draft", type=Path)
    args = parser.parse_args()
    draft = make(args.four_original)
    with args.draft.open("x", encoding="utf-8") as stream:
        json.dump(draft, stream, ensure_ascii=False, indent=2)
    print(len(BODY.replace("\n", "")), "body characters,", len(draft["blocks"]), "images")
