"""Exercise the actual empty workbook and read an output ZIP independently of JS."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from xml.etree import ElementTree as ET
from hashlib import sha256
from io import BytesIO
import sys
import json


def populate(directory, record_id):
    sheet = 'xl/worksheets/sheet1.xml'
    with ZipFile(directory / 'blank.xlsx') as book:
        assert book.testzip() is None
        table = ET.fromstring(book.read(sheet))
        example = ET.fromstring(book.read('xl/worksheets/sheet3.xml'))
        rows = table.find('{*}sheetData')
        reference = example.find('{*}sheetData')
        assert len(rows) == 1 and len(reference) == 2
        assert [''.join(c.itertext()) for c in rows[0]] == [''.join(c.itertext()) for c in reference[0]]
        inputs = reference[1]
        assert inputs.get('r') == '2' and not list(inputs.findall('{*}f'))
        marker = inputs[0].find('.//{*}t')
        assert marker.text == 'EXAMPLE-001' and record_id.isdigit()
        marker.text = record_id
        rows.append(inputs)
        with ZipFile(directory / 'input.xlsx', 'x', ZIP_DEFLATED) as out:
            for part in book.namelist():
                out.writestr(part, ET.tostring(table, encoding='utf-8', xml_declaration=True)
                             if part == sheet else book.read(part))


def verify(directory, record_id):
    with ZipFile(directory / 'output.zip') as bundle:
        assert bundle.testzip() is None and len(bundle.namelist()) == 3
        report = json.loads(bundle.read('生成清单.json'))
        item, = report['included']
        assert item['recordId'] == record_id and item['version'] == 1
        assert item['draft'].endswith('.region.json') and item['word'].endswith('.docx')
        draft = bundle.read(item['draft'])
        docx = bundle.read(item['word'])
        assert sha256(docx).hexdigest() == item['wordSha256']
        assert sha256(draft).hexdigest() == item['draftSha256']
        d = json.loads(draft)
        with ZipFile(BytesIO(docx)) as word:
            assert word.testzip() is None
            document = ET.fromstring(word.read('word/document.xml'))
            actual = ''.join(n.text or '' for n in document.iter(
                '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t'))
            assert actual.strip() and 'EXAMPLE-001' not in actual
            if d.get('format') == 'business-locales/v1':
                sections = ['first', 'second'] if d['secondary'] else ['first']
                for language in sections:
                    for field in ['title', 'body', 'sender']:
                        content = d[language][field]
                        assert content.strip()
                        assert all(line in actual for line in content.splitlines()), (language, field)
                if not d['secondary']:
                    assert not any(d['second'].values())
        (directory / 'copy.region.json').write_bytes(draft)
        (directory / 'copy.docx').write_bytes(docx)


if __name__ == '__main__':
    action, path, identifier = sys.argv[1:]
    {'populate': populate, 'verify': verify}[action](Path(path), identifier)
