"""Read the actual downloaded documents without using editor code."""
from hashlib import sha256
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

def check(file):
    with ZipFile(file) as archive:
        assert archive.testzip() is None
        names = archive.namelist()
        assert len(names) == len(set(names))
        for name in names:
            if name.endswith('.rels'):
                assert all(r.get('TargetMode') != 'External' for r in ET.fromstring(archive.read(name)))
        root = ET.fromstring(archive.read('word/document.xml'))
        text = ''.join(n.text or '' for n in root.iter() if n.tag.endswith('}t'))
        assert '离线测试函' in text and '明日检查设备。' in text
        seq = [text.index('图注'+str(i)) for i in range(1,5)]
        assert seq == sorted(seq)
        pictures = sorted((n,sha256(archive.read(n)).hexdigest()) for n in names if n.startswith('word/media/'))
        assert len(pictures) == len(set(p[1] for p in pictures)) == 4
        return text, pictures

if __name__ == '__main__':
    evidence = Path(sys.argv[1])
    assert check(evidence/'write.docx') == check(evidence/'restore.docx')
    print('PASS independent ZIP/XML round-trip, original picture hashes, ordered captions and no external relationships')
