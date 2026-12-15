"""Raster proof for the synthetic native output on the hosted x64 runner."""
from pathlib import Path
import pymupdf as fitz
folder=Path(__file__).resolve().parent.parent/'dist/windows-native'
for file in sorted(folder.glob('*.pdf')):
    with fitz.open(file) as doc:
        assert doc.page_count>0
        if file.stem=='notice-default':
            for sheet in doc:
                images=sorted(sheet.get_image_info(),key=lambda obj:obj['bbox'][0])
                assert [(i['width'],i['height']) for i in images]==[(836,194),(414,414)]
                for i in images:
                    x,y,r,b=i['bbox']
                    assert y>0 and b<57 and abs((r-x)/(b-y)-i['width']/i['height'])<0.01
        if file.stem=='notice':
            for sheet in doc:
                images=sorted(sheet.get_image_info(),key=lambda obj:obj['bbox'][0])
                assert len(images)==2
                pixels=sheet.get_pixmap()
                for side,info in enumerate(images):
                    x,y,r,b=info['bbox']
                    assert y>0 and b<57 and abs((r-x)/(b-y)-3)<0.01
                    red,green,blue=pixels.pixel(int((x+r)/2),int((y+b)/2))
                    assert (blue-red>120 if side==0 else red-blue>120), (sheet.number,side,(red,green,blue))
        page=doc[0]
        for rect in page.get_text("blocks"):
            assert page.rect.contains(fitz.Rect(rect[:4])),(file.stem,rect[:4])
        pix=page.get_pixmap(matrix=fitz.Matrix(1.5,1.5))
        pix.save(file.with_suffix('.png'))
        assert all(c[1]>0 for run in page.get_texttrace() for c in run['chars'] if c[0]>32)
        print(file.name,pix.width,pix.height,file.stat().st_size)
