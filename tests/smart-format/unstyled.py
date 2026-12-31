"""One local synthetic Word file with no styles and no external content."""
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED
import sys

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
ET.register_namespace('w', W[1:-1])
TYPES = """<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"""
RELS = """<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""
LINES = ['关于核对试运行资料的函', '各服务部门：', '一、移交清单', '（一）现场记录',
         '1.核对流程', '（1）设备分组', '①声光提示', '  原编号 0009-07，数值 3.05，保留空格。  ',
         '表1 设备记录', '表格', '', '图1 位置示意', '附件：甲、乙两份清单', '综合服务中心', '2026年12月31日']


def paragraph(parent, line):
    p = ET.SubElement(parent, W+'p')
    # A manually numbered item with a direct hanging indent, no named style.
    if line == LINES[4]:
        ET.SubElement(ET.SubElement(p,W+'pPr'),W+'ind',{W+'left':'720',W+'hanging':'420'})
    # Split runs intentionally. Keep original spaces and punctuation.
    for part in (line[:2], line[2:]):
        t = ET.SubElement(ET.SubElement(p, W+'r'), W+'t')
        t.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
        t.text = part


def fixture(path):
    root = ET.Element(W+'document')
    body = ET.SubElement(root, W+'body')
    for line in LINES:
        if line != '表格':
            paragraph(body, line)
            continue
        table = ET.SubElement(body, W+'tbl')
        ET.SubElement(table, W+'tblPr')
        grid = ET.SubElement(table, W+'tblGrid')
        for _ in range(2):
            ET.SubElement(grid, W+'gridCol').set(W+'w','3000')
        row=ET.SubElement(table,W+'tr')
        for text in ['编号', '0009-07']:
            paragraph(ET.SubElement(row,W+'tc'),text)
    section=ET.SubElement(body,W+'sectPr')
    ET.SubElement(section,W+'pgSz',{W+'w':'11906',W+'h':'16838'})
    with ZipFile(path, 'x', compression=ZIP_DEFLATED) as package:
        package.writestr('[Content_Types].xml', TYPES)
        package.writestr('_rels/.rels', RELS)
        package.writestr('word/document.xml', ET.tostring(root, encoding='utf-8'))


def verify(src, copy):
    with ZipFile(src) as a, ZipFile(copy) as b:
        assert sorted(a.namelist()) == sorted(b.namelist())
        assert a.read('_rels/.rels') == b.read('_rels/.rels')
        before, after = (ET.fromstring(z.read('word/document.xml')).find(W+'body') for z in (a,b))
    assert len(before)==len(after)==len(LINES)+1
    assert [p.tag for p in before] == [p.tag for p in after]
    assert [(t.text,t.attrib) for t in before.iter(W+'t')] == [(t.text,t.attrib) for t in after.iter(W+'t')]
    for index in (7,9,10,13,14,15):
        assert ET.tostring(before[index])==ET.tostring(after[index]),index
    assert after[0].find(W+'pPr/'+W+'jc').get(W+'val')=='center'
    assert after[4].find(W+'pPr/'+W+'ind').attrib == {W+'left':'720',W+'hanging':'420'}
    for i,font in [(2,'黑体'),(3,'楷体'),(4,'黑体'),(5,'宋体'),(6,'仿宋_GB2312')]:
        assert after[i].find('.//'+W+'rFonts').get(W+'eastAsia')==font,i
    assert not list(before.iter(W+'rPr'))
    print('PASS actual XML, 5 heading levels, unchanged unselected paragraph, runs, table, blank, date, signer, page')


if __name__=='__main__':
    paths = list(map(Path,sys.argv[1:]))
    if len(paths)==1:
        fixture(*paths)
    elif len(paths)==2:
        verify(*paths)
    else:
        raise SystemExit('Pass a new input path, or the original and formatted copies.')
