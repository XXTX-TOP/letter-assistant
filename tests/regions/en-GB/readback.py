"""Compare unpacked DOCX and rendered PDF with the source blocks. No network."""
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
import zipfile

try:
    import fitz
except ImportError:
    sys.exit('PDF checks require PyMuPDF. No PDF result was verified.')

w = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
source = Path(sys.argv[1])
rendered = Path(sys.argv[2]) if len(sys.argv) > 2 else source


def check_docx(file, lines):
    with zipfile.ZipFile(file) as z:
        assert z.testzip() is None
        assert not any('fonts/' in f or 'media/' in f for f in z.namelist())
        parts = {f: ET.fromstring(z.read(f)) for f in z.namelist()}
    body = parts['word/document.xml'].find(w+'body')
    assert [''.join(t.text for t in p.iter(w+'t')) for p in body.findall(w+'p')] == lines
    size = body.find(w+'sectPr/'+w+'pgSz')
    assert [size.get(w+k) for k in ('w', 'h')] == ['11906', '16838']
    headings = [e.get(w+'val') for e in body.iter(w+'pStyle')]
    assert headings.count('Heading1') == 1 and headings.count('Heading2') >= 2
    styles = parts['word/styles.xml']
    assert all(e.get(w+'val') == 'en-GB' for e in styles.iter(w+'lang'))
    assert min(int(e.get(w+'val')) for e in styles.iter(w+'sz')) >= 24
    assert all(e.get(w+'val') == 'left' for e in styles.iter(w+'jc'))
    assert [e.get(w+'instr') for e in parts['word/footer1.xml'].iter(w+'fldSimple')] == ['PAGE', 'NUMPAGES']
    return next(styles.iter(w+'rFonts')).get(w+'ascii')


def normal(text):
    return ' '.join(text.split())


def check_pdf(file, lines, face):
    with fitz.open(file) as pdf:
        assert (len(pdf) >= 2 if file.stem == 'stress' else len(pdf) == 1)
        assert pdf.xref_get_key(pdf.pdf_catalog(), 'StructTreeRoot')[0] != 'null'
        content = []
        for index, page in enumerate(pdf, 1):
            assert abs(page.rect.width-595) < 2 and abs(page.rect.height-842) < 2
            footer = 'Page %d of %d' % (index, len(pdf))
            text = normal(page.get_text())
            assert text.count(footer) == 1
            body = normal(text.replace(footer, ''))
            assert body and not body.endswith(('What we found', 'What happens next', 'Yours sincerely,'))
            content.append(body)
            for block in page.get_text('dict')['blocks']:
                for line in block.get('lines', []):
                    for span in line['spans']:
                        if not span['text'].strip():
                            continue
                        assert page.rect.contains(fitz.Rect(span['bbox'])), span
                        assert span['size'] >= 11.9, span
                        assert face.replace(' ', '') in span['font'].replace(' ', ''), span
        assert normal(' '.join(content)) == normal(' '.join(lines)), file
        assert 'Yours sincerely, Resident support team' in content[-1]
        print(file.name, len(pdf), 'A4 pages', face, 'text, font, footer, bounds, structure OK')


for name in ('reply', 'notice', 'decision', 'stress'):
    expected = json.loads((source/(name+'.json')).read_text(encoding='utf8'))
    assert '4 March 2026' in expected and 'Sam O’Neill' in expected
    docx = rendered/(name+'.docx')
    if not docx.exists() and name == 'stress':
        docx = source/'stress.docx'
    font = check_docx(docx, expected)
    check_pdf(rendered/(name+'.pdf'), expected, font)
