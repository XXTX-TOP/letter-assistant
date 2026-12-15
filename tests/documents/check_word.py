"""Check a disposable WindowCheck output, separately from Word/WPS rendering."""
import argparse
import base64
import json
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
SVG = '{http://schemas.microsoft.com/office/drawing/2016/SVG/main}'


def require(value, detail):
    if not value:
        raise ValueError(detail)


def inspect(folder, *, company=False):
    draft = json.loads((folder/'Long.letterdoc').read_text(encoding='utf-8'))
    blocks = draft['blocks']
    require([b['caption'] for b in blocks] == ['合成附图2', '合成附图1', '合成附图3', '合成附图4'], 'draft order')
    require(all(len(block['pics'])==1 for block in blocks), 'unexpected picture in group')
    require(draft['subject']=='关于核对工程附图的函' and draft['to']=='示例收文部门', 'letter identity')
    require(draft['org']=='示例单位' and draft['branch']=='测试分部', 'sender identity')
    require(draft['attachment'].splitlines()==['测试清单.pdf','示例视频.mov'], 'attachment list')
    require(draft['marks']['body'] == [[2, 4, 3, 'FF0000', 'fzTitle']], 'body style map')
    with ZipFile(folder/'Reopen.docx') as doc:
        require(doc.testzip() is None, 'CRC')
        with ZipFile(folder/'Before.docx') as earlier:
            require(earlier.testzip() is None, 'earlier CRC')
            # ZIP creation times can differ. Verify every decompressed entry
            # including relationships and properties, with no duplicate keys.
            parts = set(doc.namelist())
            require(len(parts)==len(doc.namelist()) and len(set(earlier.namelist()))==len(earlier.namelist()),
                    'duplicate package part')
            require(parts==set(earlier.namelist()), 'missing or added part')
            fingerprint = sha256()
            for name in sorted(parts):
                payload = doc.read(name)
                require(earlier.read(name)==payload, 'changed package part '+name)
                for value in (name.encode('utf-8'), payload):
                    fingerprint.update(len(value).to_bytes(8,'big'))
                    fingerprint.update(value)
        require(not any(n.startswith(('word/embeddings/', 'word/fonts/')) for n in doc.namelist()), 'unexpected file payload')
        document = ET.fromstring(doc.read('word/document.xml'))
        links = ET.fromstring(doc.read('word/_rels/document.xml.rels'))
        relationships = {row.get('Id'):row.get('Target') for row in links}
        require(len(links)==len(relationships) and all(relationships), 'missing or duplicate relationship id')
        paragraphs = document.findall(W+'body/'+W+'p')
        # The public document build has no corporate stationery. The original
        # offline export includes a vector logo and its JPEG fallback in p[0].
        # Select the expected format explicitly, never infer it from the file.
        require(len(list(document.iter(A+'blip')))==4+int(company), 'unexpected drawing count')
        require(len(list(document.iter(SVG+'svgBlip')))==int(company), 'unexpected vector marks')
        if company:
            src = Path(__file__).resolve().parents[2]/'src'
            vector = json.loads((src/'assets/brand-vectors.json').read_text(encoding='utf-8'))['color']
            for tag, original in ((A+'blip', (src/'logo.jpg').read_bytes()), (SVG+'svgBlip', vector.encode())):
                refs = list(paragraphs[0].iter(tag))
                require(len(refs)==1 and doc.read('word/'+relationships[refs[0].get(R+'embed')])==original,
                        'missing or replaced letterhead')
        else:
            require(not list(paragraphs[0].iter(A+'blip')), 'unexpected letterhead')
        text = [''.join(node.text or '' for node in p.iter(W+'t')) for p in paragraphs]
        start = text.index(draft['body'].splitlines()[0])
        expected = draft['body'].splitlines()
        require(len(expected)==25 and text[start:start+len(expected)] == expected, 'missing or reordered paragraph')
        require(all(text.count(line)==1 for line in expected), 'duplicate body paragraph')
        require(text[start-2:start]==['主题：'+draft['subject'],draft['to']+'：'], 'subject or recipient')
        year,month,_=draft['date'].split('-')
        number='-'.join([draft['stem'], year, month, draft['seq']])
        require(text[1]=='工作联系函' and '文件编号:'+number in text[2], 'title or file number')
        require(text[2].endswith('发文时间'+draft['date'].replace('-','.')), 'issue date')
        runs = [r for r in paragraphs[start].iter(W+'r') if ''.join(t.text or '' for t in r.iter(W+'t')) == '附件']
        require(len(runs)==1, 'selected run')
        style = runs[0].find(W+'rPr')
        require(style.find(W+'b') is not None and style.find(W+'u').get(W+'val') == 'single', 'bold and underline')
        require(style.find(W+'color').get(W+'val')=='FF0000', 'red')
        require('标宋' in style.find(W+'rFonts').get(W+'eastAsia'), 'face')
        positions=[]
        for index, block in enumerate(blocks):
            offset=text.index(block['caption'])
            positions.append(offset)
            require(offset>0 and text.count(block['caption'])==1, 'caption uniqueness')
            ref=paragraphs[offset-1].find('.//'+A+'blip')
            require(ref is not None, 'caption does not follow a photo')
            path=relationships[ref.get(R+'embed')]
            raw=doc.read('word/'+path)
            number=[2,1,3,4][index]
            source=(folder/('Figure-%s.png'%number)).read_bytes()
            saved=base64.b64decode(block['pics'][0]['url'].split(',',1)[1],validate=True)
            require(raw==source==saved, 'caption mapped to changed image '+str(number))
        require(positions==sorted(positions) and positions[0]>=start+len(expected), 'image order')
        require(text[positions[-1]+1:-1]==[draft['closing'],'附件：1、测试清单.pdf','2、示例视频.mov'],
                'closing or attachment names')
        y, m, d = (int(n) for n in draft['signDate'].split('-'))
        signature = paragraphs[-1]
        lines = ['']
        for node in signature.iter():
            if node.tag == W+'br':
                lines.append('')
            elif node.tag == W+'t':
                lines[-1] += node.text or ''
        require(lines == [draft['org'], draft['branch'], '%d年%d月%d日'%(y,m,d)], 'signature lines')
        require(signature.find('./'+W+'pPr/'+W+'jc').get(W+'val')=='center', 'signature alignment')
        require(signature.find('./'+W+'pPr/'+W+'keepLines') is not None, 'signature paragraph grouping')
        print('PASS %d paragraphs, four byte-identical PNGs, caption order, style, closing, signature and attachment names'%len(expected))
        return dict(parts=len(parts), identicalParts=True, partsSHA256=fingerprint.hexdigest(),
                    documentSHA256=sha256(doc.read('word/document.xml')).hexdigest())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--company', action='store_true', help='Expect the original company logo and JPEG fallback')
    args = parser.parse_args()
    print(json.dumps(inspect(args.folder, company=args.company)))
