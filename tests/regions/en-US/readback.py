"""Pass the synthetic DOCX/JSON directory and matching PDF directory."""
import json
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

try:
    import fitz
except ImportError:
    sys.exit("Missing PyMuPDF. PDF verification was not performed.")
if not __debug__:
    sys.exit("Assertions must be enabled.")
w = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
fonts = {'Times New Roman': {'TimesNewRomanPSMT', 'TimesNewRomanPS-BoldMT'},
         'Calibri': {'Calibri', 'Calibri-Bold'}}


def check_font(name, family):
    actual = re.sub(r'^[A-Z]{6}\+', '', name)
    assert actual in fonts[family], (actual, family)


def compact(text):
    return ''.join(text.split())


def verify(src, rendered, stem):
    sample = json.loads((src / (stem + '.json')).read_text(encoding='utf8'))
    model = sample['model']
    face, size = model['face'], model['size']
    with zipfile.ZipFile(src / (stem + '.docx')) as doc:
        assert not doc.testzip()
        assert not any(n.endswith(('.odttf', '.bin')) for n in doc.namelist())
        files = {key: ET.fromstring(doc.read(key)) for key in doc.namelist()}
        body = files['word/document.xml']
        assert body.find('.//' + w + 'titlePg') is not None
        sz = body.find('.//' + w + 'pgSz')
        assert (sz.get(w+'w'), sz.get(w+'h')) == ('12240', '15840')
        margin = body.find('.//' + w + 'pgMar')
        top = {'fhwa-memo': 432, 'state-memo': 2520}.get(sample['id'], 1440)
        assert [int(margin.get(w+k)) for k in ('top','left','right','bottom')] == [top,1440,1440,1440]
        for filename in ('word/document.xml','word/header1.xml','word/styles.xml'):
            props = list(files[filename].iter(w+'rFonts'))
            assert props and all(p.get(w+'ascii') == p.get(w+'hAnsi') == face for p in props)
            assert all(int(p.get(w+'val'))==size*2 for p in files[filename].iter(w+'sz'))
        actual = ''.join(t.text or '' for t in body.iter(w+'t'))
        for k, val in sample['fields'].items():
            if k not in ('date','font','spacing'):
                assert compact(val) in compact(actual), k
        assert 'February 29, 2028' in actual
        if sample['id']=='fhwa-memo':
            emphasis=next(r for r in body.iter(w+'r') if ''.join(r.itertext())=='ACTION:')
            assert all(emphasis.find('.//'+w+tag) is not None for tag in ('b','u'))
    with fitz.open(rendered / (stem+'.pdf')) as pdf:
        assert len(pdf)==(2 if stem=='continuation' else 1)
        text=[]
        for i,page in enumerate(pdf):
            assert (page.rect.width,page.rect.height)==(612,792)
            lines=page.get_text().splitlines()
            assert lines
            if i:
                assert lines.pop(0).strip() == '- 2 -'
            text.extend(lines)
            for block in page.get_text('dict')['blocks']:
                for line in block['lines']:
                    for span in line['spans']:
                        check_font(span['font'],face)
                        assert abs(span['size']-size)<0.1
                        x,y,x2,y2=span['bbox']
                        assert x>=70 and x2<=543 and y>=min(top/20,72)-1 and y2<=723,span
        assert compact(''.join(text))==compact(actual), stem
        print(stem, 'PASS',len(pdf),'page(s)',face,size,'pt, text, bounds, Letter')


if __name__=='__main__':
    for wrong in ['ArialMT','LiberationSerif','Carlito','TimesNewRomanPSMT-Fallback']:
        try:
            check_font(wrong,'Times New Roman')
        except AssertionError:
            continue
        raise AssertionError(wrong)
    for name in ('block','state-letter','state-memo','fhwa-memo','continuation','characters'):
        verify(Path(sys.argv[1]),Path(sys.argv[2]),name)
