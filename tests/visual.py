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
    for key,kind in [("assessment-regular","考核单"), ("assessment-warning","警告通知书"), ("assessment-long","考核单")]:
        dest=folder/key
        dest.mkdir()
        sheet=dict(day="2024-02-29",department="工程管理部",employee="示例甲",employeeId="000231",position="示例岗",
                   detail="模拟事项\n仅供测试",basis="示例记录",maker="示例乙")
        if key.endswith("long"):
            sheet["detail"]="长段落分行核对。\n"*11+"模拟事项"
        data=dict(format="project-document/v1",kind=kind,embed=False,sheet=sheet)
        subprocess.run(['node',ROOT/'src/engine.cjs',dest],input=json.dumps(data),text=True,check=True,stdout=subprocess.DEVNULL)
        target=folder/(key+'.docx')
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
    for count in (3,60):
        rates=[dict(company='施工甲',trade='工种%03d'%i,total=2,closed=1) for i in range(1,count+1)]
        data=dict(format='project-document/v1',kind='户内整改日报',embed=False,pageStyle='total',
                  daily=dict(project='示例项目',month=12,day=31,homes=5,full=2,urgentHomes=3,urgentFull=1,
                             urgentClosed=2,urgentTotal=5,soldTotal=count,soldClosed=count*2//3,
                             unsoldTotal=count,unsoldClosed=count//3,workRates=rates,firms=[],omitCoordination=True))
        dest=folder/('daily-'+str(count))
        subprocess.run(['node', ROOT/'src/engine.cjs', dest], input=json.dumps(data),
                       text=True, check=True, stdout=subprocess.DEVNULL)
        target=folder/(dest.name+'.docx')
        shutil.copyfile(dest/'letter.docx',target)
        docs.append(target)
    # No source draft or images are needed to test the group edition.
    dest=folder/'group-report'
    systems=[dict(detail=f"模拟问题第{i+1}项。请按楼层记录现场情况和影响。",
                  next=f"复查任务{i+1:02d}，核对记录和附件后再确认。") for i in range(13)]
    systems[3].pop('detail')
    for n in (0,1,2,4):
        systems[n].update(impact="现场尚待确认。",progress="正在核对记录。",contact="示例组")
    systems[4]["metrics"]="本次公区登记九十处，待复核。"
    q=dict(edition='group',project='示例园区',department='测试部门',month='2',day='29',year='2024',
           total=1200,closed=750,homes=80,full=50,urgentTotal=30,urgentClosed=12,urgentHomes=8,urgentFull=3,
           added=0,returnedFirms=2,returned=5,passed=4,failed=1,urgentToday=2,affected=3,
           companies=[dict(name='单位'+x,count=90) for x in '甲乙丙'],
           buildings=[dict(name='2栋',count=100),dict(name='3栋',count=125)],buildingsNote='待核对台账',
           priority=[dict(name='单位'+x,count=3) for x in '甲乙丙'],focus='请优先处理影响交付的点位。',
           follow='各组按楼栋核对复查记录。',safety='补齐系统测试记录。',support='排查通行设施。',
           plan=20,planNote='按原点位复查。',actions='核对复查安排和移交时间。',systems=systems,
           points=[dict(location=f'示例点位{i}',result=f'第{i}组现场复测记录') for i in range(1,6)])
    data=dict(format='project-document/v1',kind='工程整改进度汇报（集团版）',embed=False,handover=q)
    subprocess.run(['node',ROOT/'src/engine.cjs',dest],input=json.dumps(data),text=True,check=True,stdout=subprocess.DEVNULL)
    target=folder/(dest.name+'.docx')
    shutil.copyfile(dest/'letter.docx',target)
    docs.append(target)
    # A single signing-date edit must not repaginate a multi-page letter,
    # change its issue date or detach the closing from the signature.
    for day in ("28","29"):
        data = dict(subject="关于核对检查记录的函", to="示例项目组", date="2024-02-27",
                    signDate="2024-02-"+day, sync=False, seq="028", closing="特此函达。",
                    body="\n".join(f"检查记录第{i}项，请核对原始资料。" for i in range(1,34)))
        dest=folder/("signed-"+day)
        subprocess.run(['node', ROOT/'src/engine.cjs', dest], input=json.dumps(data),
                       text=True, check=True, stdout=subprocess.DEVNULL)
        target=folder/(dest.name+".docx")
        shutil.copyfile(dest/'letter.docx',target)
        docs.append(target)
    subprocess.run(['soffice','-env:UserInstallation='+(folder/'profile').as_uri(),
                    '--headless','--convert-to','pdf','--outdir',folder,*docs],check=True,timeout=90)
    return [f.with_suffix('.pdf') for f in docs]


def pixels(file):
    with fitz.open(file) as pdf:
        if file.stem.startswith("assessment-"):
            pages=[''.join(page.get_text().split()) for page in pdf]
            assert len(pages)==(2 if file.stem.endswith("long") else 1), (file.stem,pages)
            text="".join(pages)
            assert text.count("（存根）")==text.count("（回执）")==1 and text.index("存根")<text.index("回执")
            for term in ("2024年2月29日","示例甲","000231","模拟事项","员工签名","制表","审批"):
                assert text.count(term)==2,(term,text)
            assert all("员工签名" in s and "审批" in s for s in pages)
            if file.stem.endswith("warning"):
                assert "JL-RS-50" in text and text.count("处罚结果")>=2 and "√" not in text
            else:
                assert "警告" not in text and text.count("员工意见")==2
            return [page.get_pixmap().samples for page in pdf]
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
        if file.stem=="group-report":
            pages=[''.join(page.get_text().split()) for page in pdf]
            chapters=['一、户内整改总体进度','消防及供配电','公区整改专项：电梯','弱电及智能化','给排水、燃气及地坪','园区及资料移交']
            assert len(pages)==len(chapters),[s[:60] for s in pages]
            for n,(s,heading) in enumerate(zip(pages,chapters),1):
                assert heading in s and '示例园区/2月29日整改进度' in s and f'测试部门|{n}' in s,(n,s[:70],s[-60:])
                assert all(x>=0 and y>=0 and r<=pdf[n-1].rect.width and b<=pdf[n-1].rect.height
                           for x,y,r,b,*_ in pdf[n-1].get_text("words"))
            for phrase in ('全部问题1,200条750条450条62.5%', '加急房屋8户3户5户37.5%', '待核对台账', '计划跟进20条'):
                assert phrase in pages[0],phrase
            for i in range(1,6):
                assert f'示例点位{i}第{i}组现场复测记录' in pages[2]
            for i in range(1,14):
                assert ''.join(pages).count(f'复查任务{i:02d}')==1
            return [page.get_pixmap().samples for page in pdf]
        if file.stem.startswith("daily-"):
            count=int(file.stem.split('-')[1])
            pages=[''.join(page.get_text().split()) for page in pdf]
            text=''.join(pages)
            for key in ('整体销项率50%', '加急销户率33.33%', '加急销项率40%', '已售房源', '未售房源',
                        '销项率66.67%', '销项率33.33%', '小计施工甲', '五、下一步安排'):
                assert key in text, (file.stem,key)
            assert '地产协调' not in text
            for i in range(1,count+1):
                assert text.count('工种%03d'%i)==1, (file.stem,i)
            has_rows=[s for s in pages if '施工甲' in s]
            assert has_rows and all('序号施工单位工种累计问题正式销项未销项销项率' in s for s in has_rows)
            if count>3:
                assert len(has_rows)>=2
            for n,s in enumerate(pages,1):
                assert f'第{n}页共{len(pages)}页' in s
            return [page.get_pixmap().samples for page in pdf]
        if file.stem.startswith("signed-"):
            texts=[''.join(page.get_text().split()) for page in pdf]
            assert len(texts)>1
            assert '2024.2.27' in texts[0] and 'BFWY/HN-2024-02-028' in texts[0]
            for n, text in enumerate(texts, 1):
                assert f'第{n}页共{len(texts)}页' in text, (n, text[-60:])
            sign='2024年2月'+file.stem[-2:]+'日'
            assert all(value in texts[-1] for value in ('特此函达。','湖南分公司',sign))
            assert all('特此函达。' not in value for value in texts[:-1])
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
        print(left.stem,'visible text, placement and repeat render OK')
    before,after=[f for f in first if f.stem.startswith('signed-')]
    with fitz.open(before) as old, fitz.open(after) as new:
        assert len(old)==len(new)
        for i,(page,other) in enumerate(zip(old,new)):
            a,b=page.get_text(),other.get_text()
            if i+1<len(old):
                assert a==b and page.get_pixmap().samples==other.get_pixmap().samples
                continue
            # PDF font runs sometimes insert spaces between CJK and digits.
            # Allow only that one digit to differ, keeping every separator.
            import re
            a,n=re.subn(r'(2024\s*年\s*2\s*月\s*2\s*)8(\s*日)',r'\g<1>9\2',a)
            assert n==1 and a==b, (a[-130:],b[-130:])
            # A changed glyph may have a different outline. Compare every
            # pixel outside the signature date line, including the footer.
            slots=[]
            for sheet in (page,other):
                for block in sheet.get_text('dict',flags=0)['blocks']:
                    for line in block.get('lines',[]):
                        label=''.join(span['text'] for span in line['spans'])
                        if re.fullmatch(r'2024年2月2[89]日',''.join(label.split())):
                            slots.append(fitz.Rect(line['bbox']))
            assert len(slots)==2,slots
            rect=(slots[0]|slots[1])+(-2,-2,2,2)
            for sheet in (page,other):
                sheet.draw_rect(rect,color=None,fill=(1,1,1))
            assert page.get_pixmap().samples==other.get_pixmap().samples
        print('Only signing date changed. Verified page numbers and closing on',len(old),'rendered pages')
