"""Recheck one synthetic fixture in the background. Never starts Word or a browser."""
from hashlib import sha256
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

from check_word import inspect, require


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def verify(folder):
    inspect(folder)
    with ZipFile(folder/'Reopen.docx') as doc:
        print('PASS checked %d package members' % len(doc.namelist()))
    before, after = (digest(folder / name) for name in ('Before.docx','Reopen.docx'))
    print('DOCX archive SHA-256 before', before)
    print('DOCX archive SHA-256 reopen', after)
    # Equal uncompressed parts are required by inspect(). A different ZIP
    # timestamp alone must not be reported as a body or photo regression.
    converter = shutil.which('pdftoppm')
    if not converter:
        raise SystemExit('NOT RUN pixel comparison: pdftoppm missing on the test host')
    with tempfile.TemporaryDirectory(prefix='la06-proof-') as directory:
        pages=[]
        for name in ('Normal','Expanded'):
            subprocess.run([converter, '-r','72',str(folder/(name+'.pdf')), str(Path(directory)/name)],
                           check=True,timeout=30)
            paths=list(Path(directory).glob(name+'-*.ppm'))
            pages.append({int(p.stem.split('-')[-1]):digest(p) for p in paths})
        require(1 < len(pages[0]) <= 12 and set(pages[0]) == set(pages[1]), 'missing or extra page')
        for number in sorted(pages[0]):
            require(pages[0][number] == pages[1][number], 'PDF pixel change on page %d' % number)
            print('PASS 72 dpi PDF page %d pixel SHA-256 %s' % (number,pages[0][number]))


if __name__ == '__main__':
    verify(Path(sys.argv[1]))
