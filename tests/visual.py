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
    for key,count in [('interview-blank',0),('interview-long',6)]:
        dest=folder/key
        dest.mkdir()
        rows=[dict(issue=f"测试事项{i}",reply="第一段说明\n第二段说明",action="请逐项复核记录",owner="示例组",deadline="待协调") for i in range(count)]
        data=dict(format="project-document/v1",kind="约谈记录表",embed=False,sheet=dict(entries=rows))
        subprocess.run(['node',ROOT/'src/engine.cjs',dest],input=json.dumps(data),text=True,check=True,stdout=subprocess.DEVNULL)
        target=folder/(key+'.docx')
        shutil.copyfile(dest/'letter.docx',target)
        docs.append(target)
    subprocess.run(['soffice','-env:UserInstallation='+(folder/'profile').as_uri(),
                    '--headless','--convert-to','pdf','--outdir',folder,*docs],check=True,timeout=90)
    return [f.with_suffix('.pdf') for f in docs]


def pixels(file):
    with fitz.open(file) as pdf:
        if file.stem.startswith("interview-"):
            blank=file.stem=="interview-blank"
            assert len(pdf)==1 if blank else len(pdf)>1
            pages=[''.join(page.get_text().split()) for page in pdf]
            assert all("约谈记录表" in text and "主持人" in text and "会议内容" in text for text in pages),pages
            assert ["被约谈方（签字或盖章）" in s for s in pages]==[False]*(len(pdf)-1)+[True],pages
            assert "约谈方（签字或盖章）" in pages[-1]
            if not blank:
                assert all("".join(pages).count(f"测试事项{i}")==1 for i in range(6))
                assert "".join(pages).count("第二段说明")==6
            return [page.get_pixmap().samples for page in pdf]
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
