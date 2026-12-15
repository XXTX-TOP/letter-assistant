"""Generate four unique, deterministic PNGs in a fictitious letter. stdlib only."""
import base64
import json
import struct
import sys
import zlib
from pathlib import Path


def png(i):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag+data))
    w, h = 400, 120
    tones = [(65, 89, 131), (95, 137, 117), (184, 122, 75), (97, 88, 131)]
    def pixel(x, y):
        if 16 < x < 16 + (i+1)*29 and 69 < y < 104:
            return b'\xff\xff\xff'
        return bytes(tones[i])
    content = b"".join(b'\x00'+b''.join(pixel(x, y) for x in range(w)) for y in range(h))
    image = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack(">2I5B", w, h, 8, 2, 0, 0, 0))
             + chunk(b'IDAT', zlib.compress(content, 9)) + chunk(b'IEND', b''))
    return {'url': 'data:image/png;base64,'+base64.b64encode(image).decode(), 'w': w, 'h': h}


def draft():
    return dict(version=1, embed=True, level='普通', sync=True, template="legacy", mode="both",
                footerMode="standard", subject="关于核对演示记录及附图的函", to="示例收文组",
                numberYear="", numberMonth="", seq="037", date="2026-09-08",
                body="\n".join(
                    f"第{i+1}项，请核对样表中第{i+1}行的内容，确认照片与图注的排列顺序。核对完成后，请将修改意见发给演示工作组。"
                    for i in range(11)),
                closing="感谢配合。", attachment="演示核对单", org="示例服务单位",
                branch="文档演示组", stem="DEMO", agent="", receiver="", salute="auto", signDate="2026-09-08",
                blocks=[dict(kind="photo", caption=f"示例附图{n+1}　{topic}", trade="", drawing="",
                             place="", problem="", advice="", pics=[png(n)])
                        for n, topic in enumerate(["东侧示意", "西侧示意", "南侧示意", "北侧示意"])])


def example(index):
    """The two distinct synthetic counterexamples. Never compare their pagination."""
    d = dict(template='legacy', mode='both', footerMode='standard', subject='关于核对预览字体的函',
             to='示例收文单位', numberYear='', numberMonth='', seq='015', date='2026-12-16',
             body='合成正文核对。设备平台维护。住户门窗。', closing='请予核对。', attachment='',
             org='合成服务中心', branch='', stem='DEMO', agent='', receiver='', salute='auto',
             signDate='2026-12-16', version=1, level='普通', embed=True, sync=False, blocks=[])
    if index == 1:
        d['typography'] = {'body': 'sunTtf', 'title': 'sunTtf'}
    else:
        d['body'] += '甲乙丙𠮷。'
    return d


if __name__ == '__main__':
    target = Path(sys.argv[1])
    target.mkdir(exist_ok=True, parents=True)
    (target/"input.json").write_text(json.dumps(draft(), ensure_ascii=False), encoding="utf-8")
    for number in (1, 2):
        (target/f"example-{number}.json").write_bytes((json.dumps(example(number), ensure_ascii=False, indent=2)+'\n').encode())
