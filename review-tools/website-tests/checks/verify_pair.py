"""Verify the one synthetic smoke case, offline. Never open a user's document."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
EXPECTED = dict(subject='关于核对演示样表的函', to='示例收文组', seq='037', date='2026-09-08',
                body='请核对合成样表中的第一行。\n复核完成后请回复示例工作组。',
                closing='感谢配合。', org='示例服务单位', branch='文档演示组',
                stem='DEMO', embed=False, sync=True, signDate='2026-09-08')

def require(value, reason):
    if not value:
        raise ValueError(reason)

def parts(source):
    with ZipFile(source) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)) and archive.testzip() is None, 'CRC or duplicate part')
        require(not any(n.startswith(('word/fonts/', 'word/embeddings/')) or n.endswith('.bin') for n in names),
                'unexpected embedding')
        entries = {name: archive.read(name) for name in names}
    for name, payload in entries.items():
        if name.endswith(('.xml', '.rels','.svg')):
            root = ET.fromstring(payload)
            if name.endswith('.rels'):
                require(not any(rel.get('TargetMode') == 'External' for rel in root), 'external relationship')
    return entries

def check_xml(data, draft):
    doc = ET.fromstring(data)
    lines = [''.join(t.text or '' for t in p.iter(W+'t')) for p in doc.findall(W+'body/'+W+'p')]
    year, month, day = draft['date'].split('-')
    serial = '-'.join((draft['stem'],year,month,draft['seq']))
    require(lines[1] == '工作联系函' and '文件编号:'+serial in lines[2], 'document title or serial')
    require(lines[2].endswith('发文时间%d.%d.%d' % (int(year), int(month), int(day))), 'issue date')
    require(lines[3:] == ['主题：'+draft['subject'], draft['to']+'：',
                          *draft['body'].splitlines(),draft['closing'],
                          draft['org']+draft['branch']+'%d年%d月%d日'%(int(year),int(month),int(day))],
            'subject, recipient, paragraph order, closing or signature mismatch')
    tables = list(doc.iter(W+'tbl'))
    require(len(tables)==1, 'header table count')
    cells = [''.join(t.text or '' for t in c.iter(W+'t')) for c in tables[0].iter(W+'tc')]
    require(draft['to'] in cells and draft['org']+draft['branch'] in cells,'header addresses')
    size = doc.find('.//'+W+'pgSz')
    require(size.get(W+'w')=='11906' and size.get(W+'h')=='16838','A4 dimensions')
    require(len(list(doc.iter(A+'blip')))==1,'unexpected image count')

def verify(folder, previous):
    smoke = json.loads((folder/'smoke.json').read_text(encoding='utf-8'))
    require(smoke['passed'] and not any(smoke[k] for k in ('errors','blocked','policyViolations','dialogs')), 'browser smoke')
    require(sorted(rec['file'] for rec in smoke['downloads'])==['sample.docx','sample.draft.json'], 'download list')
    for rec in smoke['downloads']:
        require(rec['file'] in ('sample.docx','sample.draft.json'), 'unexpected file')
        data = (folder/rec['file']).read_bytes()
        require(len(data)==rec['bytes'] and sha256(data).hexdigest()==rec['sha256'], 'changed download')
    draft = json.loads((folder/'sample.draft.json').read_text(encoding='utf-8'))
    require(all(draft.get(k)==v for k,v in EXPECTED.items()), 'synthetic input mismatch')
    z = parts(folder/'sample.docx')
    check_xml(z['word/document.xml'], draft)
    footer = ET.fromstring(z['word/footer1.xml'])
    fields = {node.text.strip().split()[0] for node in footer.iter(W+'instrText') if node.text}
    require({'PAGE','NUMPAGES'} <= fields, 'footer fields')
    # Negative control in memory only. Never alter the source or the download.
    negative = z['word/document.xml'].replace(draft['subject'].encode(), '改动后的测试主题'.encode(), 1)
    try:
        check_xml(negative,draft)
    except ValueError as err:
        require('subject' in str(err), 'wrong negative control')
    else:
        raise ValueError('failed to detect the title-only change')
    report = {'pass':True, 'parts':len(z), 'syntheticFields':list(EXPECTED),
              'table':1, 'page':'A4', 'footerFields':sorted(fields),
              'negativeTitleChangeDetected':True, 'actualWordOrWpsPagination':'not tested'}
    if previous:
        require(z == parts(previous/'sample.docx'), 'OOXML parts changed')
        require((folder/'sample.draft.json').read_bytes()==(previous/'sample.draft.json').read_bytes(), 'JSON changed')
        report.update(allPartsEqualToFirstRun=True, draftEqualToFirstRun=True)
    return report

if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path)
    parser.add_argument('--previous',type=Path)
    args = parser.parse_args()
    print(json.dumps(verify(args.folder,args.previous),ensure_ascii=False,indent=2))
