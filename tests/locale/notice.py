"""One US Letter control. No browser, original files, network or PDF tool required."""
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
JS = r"""
const docs=require('./src/locale/document.js');
const draft=docs.create({kind:'通知',document:'en-US',region:'US',date:'2026-12-28'},true);
draft.first.to='';
draft.first.sender='Green Isle Gardens maintenance & planning team';
const run=async()=>{
 const bytes=await (await docs.docx(draft)).arrayBuffer();
 process.stdout.write(JSON.stringify(draft)+'\n');
 process.stdout.write(Buffer.from(bytes));
};
run().catch(e=>{console.error(e);process.exitCode=1});
"""


def verify():
    data = subprocess.run(['node', '-e', JS], cwd=ROOT, stdout=subprocess.PIPE, check=True).stdout
    draft, binary = data.split(b'\n', 1)
    fields = json.loads(draft)['first']
    with zipfile.ZipFile(io.BytesIO(binary)) as package:
        doc = ET.fromstring(package.read('word/document.xml'))
    page = doc.find('.//' + W + 'pgSz')
    margins = doc.find('.//' + W + 'pgMar')
    if [page.get(W + k) for k in ('w', 'h')] != ['12240', '15840']:
        raise ValueError('US Letter paper mismatch')
    if any(margins.get(W + k) != '1440' for k in ('top', 'bottom', 'left', 'right')):
        raise ValueError('US margins mismatch')
    lines = [''.join(t.text or '' for t in p.iter(W + 't')) for p in doc.iter(W + 'p')]
    if lines != [fields['title'], *fields['body'].split('\n'), fields['closing'], fields['sender'], 'December 28, 2026']:
        raise ValueError('Unexpected recipient, duplicated text or date mismatch')
    tags = [lang.get(W + 'val') for lang in doc.iter(W + 'lang')]
    if not tags or set(tags) != {'en-US'} or list(doc.iter(W + 'pageBreakBefore')):
        raise ValueError('Language or break mismatch')
    if len(sys.argv) == 2:
        out = Path(sys.argv[1])
        (out / 'notice.json').write_bytes(draft)
        (out / 'notice.docx').write_bytes(binary)
    print(json.dumps({'test': 'US notice', 'page': 'Letter', 'paragraphs': len(lines),
                      'date': lines[-1], 'emptyRecipientOmitted': True, 'xml': 'PASS'}))


if __name__ == '__main__':
    verify()
