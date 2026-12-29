"""Check the actual exported pages, not just page-number fields."""
import json
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
try:
    import fitz
except ImportError:
    sys.exit('PDF read-back requires PyMuPDF. No PDF checks ran.')

folder = Path(sys.argv[1])
expected = json.loads((folder/'expected.json').read_text(encoding='utf-8'))
ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}


def flat(text):
    return ' '.join(text.split())


for name, lines in expected.items():
    with zipfile.ZipFile(folder/(name+'.docx')) as z:
        assert not z.testzip()
        assert not any('font' in x.lower() or 'media' in x.lower() for x in z.namelist())
        for part in z.namelist():
            ET.fromstring(z.read(part))
        root = ET.fromstring(z.read('word/document.xml'))
        assert [p.text for p in root.findall('.//w:t', ns)] == lines
        assert all(x.get('{'+ns['w']+'}val') == 'en-GB' for x in root.findall('.//w:lang', ns))
        assert all(x.get('{'+ns['w']+'}ascii') == 'Arial' for x in root.findall('.//w:rFonts', ns))
    with fitz.open(folder/(name+'.pdf')) as pdf:
        assert len(pdf) > 1 if name == 'long' else len(pdf) == 1
        pages = [flat(p.get_text()) for p in pdf]
        assert all(pages) and ' '.join(pages) == flat(' '.join(lines)), (name, pages)
        if name in ('letter', 'long'):
            assert 'Singapore 012345' in pages[0]
            assert flat(' '.join(lines[-3:])) in pages[-1]
        for page in pdf:
            assert abs(page.rect.width-595) < 1 and abs(page.rect.height-842) < 1
            assert all(0 <= x < r <= page.rect.width and 0 <= y < b <= page.rect.height
                       for x, y, r, b, *_ in page.get_text('words'))
        fonts = sorted({f[3] for p in pdf for f in p.get_fonts()})
        print(name, len(pdf), 'page(s), exact text after whitespace normalisation, fonts:', fonts)

if (folder/'edited.pdf').exists() or (folder/'edited.docx').exists():
    with zipfile.ZipFile(folder/'edited.docx') as z:
        root = ET.fromstring(z.read('word/document.xml'))
        lines = [p.text for p in root.findall('.//w:t', ns)]
        assert 'Delivery & access <new>' in lines and 'Singapore 012345' in lines
    with fitz.open(folder/'edited.pdf') as pdf:
        assert len(pdf) == 1 and flat(pdf[0].get_text()) == flat(' '.join(lines))
        print('Edited form matched Word download and browser PDF, 1 page, fonts:',
              sorted({f[3] for f in pdf[0].get_fonts()}))
