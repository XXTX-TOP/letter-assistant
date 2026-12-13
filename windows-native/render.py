"""Raster proof for the synthetic native output on the hosted x64 runner."""
from pathlib import Path
import pymupdf as fitz
folder=Path(__file__).resolve().parent.parent/'dist/windows-native'
for file in sorted(folder.glob('*.pdf')):
    with fitz.open(file) as doc:
        assert doc.page_count>0
        page=doc[0]
        for rect in page.get_text("blocks"):
            assert page.rect.contains(fitz.Rect(rect[:4])),(file.stem,rect[:4])
        pix=page.get_pixmap(matrix=fitz.Matrix(1.5,1.5))
        pix.save(file.with_suffix('.png'))
        assert all(c[1]>0 for run in page.get_texttrace() for c in run['chars'] if c[0]>32)
        print(file.name,pix.width,pix.height,file.stat().st_size)
