"""Repeat the visual check on a clean GitHub runner using synthetic documents."""
import os
if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
    raise SystemExit("请在 GitHub Actions 上复核批量渲染。")
import json
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
import fitz

ROOT = Path(__file__).resolve().parents[1]


def render(folder):
    folder.mkdir()
    docs=[]
    for template in ('legacy','spring','august','november'):
        data=dict(template=template,subject="关于进一步加强项目公共区域设施设备运行维护管理工作及开展现场检查的通知",
                  to='示例单位',body='请核对图纸与现场情况。',closing='特此函达。',date='2026-12-13',seq='017')
        dest=folder/template
        dest.mkdir()
        subprocess.run(['node',ROOT/'src/engine.cjs',dest],input=json.dumps(data),text=True,check=True,stdout=subprocess.DEVNULL)
        target=folder/(template+'.docx')
        shutil.copyfile(dest/'letter.docx',target)
        docs.append(target)
    subprocess.run(['soffice','-env:UserInstallation='+(folder/'profile').as_uri(),
                    '--headless','--convert-to','pdf','--outdir',folder,*docs],check=True,timeout=90)
    return [f.with_suffix('.pdf') for f in docs]


def pixels(file):
    with fitz.open(file) as pdf:
        assert len(pdf)==1
        p=pdf[0]
        lines=[b for b in p.get_text('blocks') if b[4].strip()]
        text=''.join(p.get_text().split())
        for value in ('BFWY/HN-2026-12-017','2026年12月13日','特此函达。','第1页共1页','请核对图纸与现场情况。'):
            assert value in text, value
        centers=[(x[0]+x[2])/2 for x in sorted(lines,key=lambda x:x[1]) if 300<x[1]<740][-3:]
        assert len(centers)==3 and max(centers)-min(centers)<0.1*72/25.4, centers
        assert all(x[0]>=0 and x[1]>=0 and x[2]<=p.rect.width and x[3]<=p.rect.height for x in lines)
        return p.get_pixmap().samples


with TemporaryDirectory() as tmp:
    first,repeat=(render(Path(tmp)/d) for d in ('first','repeat'))
    for left,right in zip(first,repeat):
        assert pixels(left)==pixels(right),left.stem
        print(left.stem,'visible text, signature centers and repeat render OK')
