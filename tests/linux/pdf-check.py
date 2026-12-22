"""Reopen Chromium's saved bytes with Poppler, independent of the editor."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from unicodedata import normalize
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from PIL import Image

assert os.environ['RUNNER_ENVIRONMENT'] == 'github-hosted'
root = Path(os.environ['RUNNER_TEMP']) / 'linux-evidence'
preview = json.loads((root/'preview.json').read_text())


def read(*argv):
    return subprocess.check_output(argv, env={**os.environ, 'LC_ALL': 'C'}).decode('utf-8')


def joined(text):
    return ''.join(normalize('NFKC', text).split())


def inspect(file, count):
    assert file.read_bytes().startswith(b'%PDF-')
    data = ET.fromstring(read('pdftotext', '-bbox', file, '-'))
    pages = data.findall('.//{*}page')
    assert len(pages) == count > 0
    sizes = [[float(p.get(k)) for k in ('width','height')] for p in pages]
    assert all(abs(w-595.28) < 1.5 and abs(h-841.89) < 1.5 for w,h in sizes), sizes
    fonts = read('pdffonts', file).splitlines()[2:]
    # An amd64 host with Liberation and an arm64 host without it previously
    # produced different line heights and page number positions.
    assert not any(re.search(r'Liberation(Serif|Sans)', f) for f in fonts), 'host-dependent Latin font'
    assert fonts and all(re.search(r'\s+yes\s+(?:yes|no)\s+(?:yes|no)\s+\d+\s+\d+\s*$', f) for f in fonts), fonts
    assert not re.search(r'^\s*\d+\s+',read('pdfinfo','-url',file),re.MULTILINE)
    raw = read('pdftotext','-raw',file,'-').rstrip('\f').split('\f')
    assert len(raw) == count and all(joined(t) for t in raw)
    assert not any(s in ''.join(raw) for s in ('导出 PDF','实时预览','保存草稿','letterapp://','\ufffd'))
    # Compare the same Poppler page/word coordinates on both hosts without storing any text.
    geometry = [sha256(json.dumps([(w.text,w.attrib) for w in p.findall('.//{*}word')],
                sort_keys=True,ensure_ascii=False).encode('utf-8')).hexdigest() for p in pages]
    return [joined(t) for t in raw], dict(pages=count, mediaBoxPt=sizes, embeddedFonts=len(fonts),
                                          wordGeometrySHA256=geometry,
                                          sha256=sha256(file.read_bytes()).hexdigest())


def check_notice():
    with ZipFile(root/'unsigned.ofd') as z:
        pages = ET.fromstring(z.read('Doc_0/Document.xml')).findall('.//{*}Page')
        texts = [joined(''.join(e.text or '' for e in ET.fromstring(z.read(
            'Doc_0/'+p.get('BaseLoc'))).findall('.//{*}TextCode'))) for p in pages]
    assert len(pages) == preview['noticePages'] == int((root/'pages.txt').read_text())
    pdf, report = inspect(root/'notice.pdf', len(pages))
    for source in (texts,pdf):
        assert '关于示例园区安全检查的公告' in source[0], source[0]
        assert '示例办公室' in source[-1] and '2026年8月3日' in source[-1], source[-1]
        for i,page in enumerate(source,1):
            assert f'—{i}—' in page, page
    def positions(source, key):
        return [n for n,t in enumerate(source) for _ in range(t.count(key))]
    for i in range(1,33):
        key = f'请于{i}日逐项核对A4纸&台账。'
        assert len(positions(pdf,key)) == 1 and positions(pdf,key) == positions(texts,key), (key,pdf,texts)
    return dict(report, ofdPages=len(pages), samePageLines=32, titleAndSignature=True)


def check_photos():
    pdf, report = inspect(root/'photos.pdf', preview['photoPages'])
    assert '离线测试函' in pdf[0] and '明日检查设备。' in ''.join(pdf)
    assert '合成单位' in pdf[-1]
    assert re.findall(r'图注(\d)', ''.join(pdf)) == list('1234')
    locations = []
    with tempfile.TemporaryDirectory() as tmp:
        # Check the composited page, not just an image object hidden in the PDF.
        read('pdftoppm','-r','72','-png',root/'photos.pdf',Path(tmp)/'out')
        images = sorted(Path(tmp).glob('out-*.png'))
        assert len(images) == len(pdf)
        for n,image in enumerate(images):
            with Image.open(image) as page:
                rgb = page.convert('RGB')
                colors = rgb.getcolors(rgb.width*rgb.height)
                for i in range(1,5):
                    visible = sum(pixels for pixels,(r,g,b) in colors
                                  if abs(r-i*42)<6 and abs(g-40)<6 and abs(b-120)<6)>400
                    assert visible == (f'图注{i}' in pdf[n]), (n,i,pdf[n])
                    if visible:
                        locations.append(n+1)
    assert len(locations) == 4
    return dict(report, photoCaptionPages=locations)


result = dict(notice=check_notice(), photos=check_photos())
(root/'pdf-check.json').write_text(json.dumps(result,sort_keys=True)+'\n')
print('PASS Poppler A4 PDF, same notice as OFD and four rasterized photos',result)
