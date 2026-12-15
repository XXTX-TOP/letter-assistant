"""Regression checks on the actual portable archive. All letter content is synthetic."""
import base64
import json
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from zlib import compress, crc32


def exercise(cwd, env, folder):
    sys.path.insert(0, str(cwd/'scripts'))
    from verify import verify
    from plain import plain
    from unittest.mock import patch
    source = folder/'pair.json'

    def drawing(gray):
        def chunk(tag, body):
            return struct.pack('>L', len(body))+tag+body+struct.pack('>L', crc32(tag+body))
        image = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>LL5B',1,1,8,0,0,0,0))
        image += chunk(b'IDAT',compress(bytes([0,gray])))+chunk(b'IEND',b'')
        return dict(w=1,h=1,url='data:image/png;base64,'+base64.b64encode(image).decode())

    def render(data, name):
        out = folder/name
        if not isinstance(data,Path):
            source.write_text(json.dumps(data), encoding='utf-8')
            data=source
        subprocess.run(['node','scripts/render.cjs',data,out],cwd=cwd,env=env,check=True)
        assert set(p.name for p in out.iterdir()) == {'letter.docx','draft.json'}
        verify(out)
        return out

    original = dict(format='letter-assistant/v1', to='致：示例项目组：', subject='关于核对外窗样式的函',
                    body='请先核对记录。\n随后核对现场。\n请先核对记录。', closing='特此函达。',
                    date='2024-02-28', signDate='2024-02-29', sync=False, seq='007',
                    attachment='附件：示例楼栋图\n2、现场核对表', agent='人员甲', receiver='人员乙',embed=False)
    simple = render(original,'subject')
    changed = folder/'mutated'
    changed.mkdir()
    shutil.copyfile(simple/'draft.json',changed/'draft.json')

    def parts_of(out):
        with ZipFile(out/'letter.docx') as doc:
            return {n:doc.read(n) for n in doc.namelist()}

    def rejected(parts,label):
        with ZipFile(changed/'letter.docx','w') as doc:
            for name,value in parts.items():
                doc.writestr(name,value)
        try:
            verify(changed)
        except ValueError as e:
            assert label in str(e), (label, str(e))
        else:
            raise AssertionError('Verifier accepted changed '+label)

    text=parts_of(simple)
    body='word/document.xml'
    xml=text[body].decode()
    for old, new, field in (
            ('工作联系函','其他公函','标题'),
            ('关于核对外窗样式的函','关于核对门牌样式的函','主题'),
            ('示例项目组：','其他项目组：','主送'),
            ('2024-02-007','2024-02-008','编号'),
            ('2024.2.28','2024.2.27','发文时间'),
            ('人员甲','人员丙','经办人'),
            ('特此函达。','另行通知。','结语'),
            ('现场核对表','现场记录表','附件')):
        assert old in xml
        rejected({**text,body:xml.replace(old,new,1).encode()},field)
    swap=xml.replace('请先核对记录。','PLACEHOLDER',1).replace('随后核对现场。','请先核对记录。',1).replace('PLACEHOLDER','随后核对现场。')
    rejected({**text,body:swap.encode()},'正文')
    # A heading or repeated paragraph anywhere else must not satisfy a missing field.
    root=ET.fromstring(text[body])
    w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    doc=root.find(w+'body')
    first=next(p for p in doc if ''.join(p.itertext())=='请先核对记录。')
    doc.remove(first)
    rejected({**text,body:ET.tostring(root)},'正文')
    pos=xml.rfind('湖南分公司')
    assert pos>0
    rejected({**text,body:(xml[:pos]+xml[pos:].replace('湖南分公司','示例分公司')).encode()},'落款')
    rejected({**text,body:xml.replace('2024年2月29日','2024年2月28日').encode()},'签署日期')

    left,right=drawing(30),drawing(210)
    photos=dict(original,template='november',embed=True,subject='关于进一步核对示例项目公共区域展示方案并请协调有关单位检查现场情况及落实反馈的函',
                marks={'body':[[0,3,1,'FF0000']]},
                blocks=[dict(kind='photo',pics=[left,right],caption='示例项目现场'),
                        dict(kind='point',trade='示例专业',drawing='样本附图',place='东侧',
                             problem='需确认点位。\n请对照平面图。',advice='核对后书面回复。',pics=[left])])
    a=render(photos,'photos-a')
    b=render(dict(photos,signDate='2024-03-01'),'photos-b')
    originals,updated=parts_of(a),parts_of(b)
    assert originals.keys()==updated.keys()
    assert [k for k in originals if originals[k]!=updated[k]]==[body]
    assert originals[body].replace('2024年2月29日'.encode(),'2024年3月1日'.encode())==updated[body]
    old,new=[json.loads((d/'draft.json').read_text(encoding='utf-8')) for d in (a,b)]
    assert {k for k in old if old[k]!=new[k]}=={'signDate'}
    shutil.copyfile(a/'draft.json',changed/'draft.json')
    rejected(updated,'签署日期')
    # Compare the two distinct media parts, even if duplicate photos are interned.
    png=[k for k in originals if k.endswith('.png')]
    assert len(png)>=2
    rejected({**originals,png[0]:originals[png[1]],png[1]:originals[png[0]]},'原图或顺序')
    rejected({**originals,body:originals[body].replace('示例项目现场'.encode(),'错误来源'.encode())},'图注')
    render(dict(original,template='spring',org='示例管理单位',branch='',body='请核实情况。\n特此函达。'),'one-row')
    render(dict(original,template='august'),'high-footer')
    print('Verified title, metadata, ordered paragraphs, repeated text, sign date, caption and image substitutions; only date changed in the valid pair')

    # Reopen the exact saved bytes as a new input. Use a different number
    # month, issue date and signature date, and reuse one PNG in a point table.
    native=render(dict(photos,embed=False,numberMonth='7',numberYear='2022'),'native-original')
    saved=folder/'reopen.草稿.json'
    shutil.copyfile(native/'draft.json',saved)
    reopened=render(saved,'native-reopened')
    same=json.loads(saved.read_text(encoding='utf-8'))
    restored=json.loads((reopened/'draft.json').read_text(encoding='utf-8'))
    assert json.dumps(same,sort_keys=True)==json.dumps(restored,sort_keys=True)
    assert [same[k] for k in ('numberYear','numberMonth','date','signDate')]==['2022','07','2024-02-28','2024-02-29']
    parts=parts_of(native)
    assert parts==parts_of(reopened)
    restored['blocks'][0]['caption']='第二版图注'
    revised=render(restored,'native-caption')
    assert json.loads((revised/'draft.json').read_text(encoding='utf-8'))==restored
    assert parts_of(revised)=={**parts,body:parts[body].replace('示例项目现场'.encode(),'第二版图注'.encode())}

    shutil.copyfile(saved,changed/'draft.json')
    xml=parts[body]
    pictures=re.findall(rb'<w:drawing>.*?</w:drawing>',xml,re.S)
    assert len(pictures)==4
    last=pictures[-1]
    faults=[]
    def malformed(new,label):
        assert new!=xml
        rejected({**parts,body:new},label)
        faults.append(new.decode())
    malformed(xml.replace(last,last.replace(b'<wp:docPr ',b'<wp:docPr hidden="1" ')),'图片可见性')
    malformed(xml.replace(last,re.sub(rb'<wp:extent cx="[0-9]+"',b'<wp:extent cx="0"',last)),'图片尺寸')
    malformed(xml.replace(last,last.replace(b'<a:stretch>',b'<a:srcRect l="2000"/><a:stretch>')),'图片可见性')
    malformed(xml.replace(b'w:left="1417"',b'w:left="1418"'),'模板纸张')
    malformed(xml.replace(b'</w:pPr>',b'<w:sectPr/></w:pPr>',1),'模板分节')
    gate=r"""
    const [draft,parts,faults]=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
    const {inspect}=require('./engine/src/paired-output.cjs');
    const {d,m}=require('./engine/src/letter.js').prepare(draft);
    const files=new Map(parts.map(([k,v])=>[k,/\.(jpeg|png)$/.test(k)?Buffer.from(v,'base64'):v]));
    inspect([...files],m,d);
    for(const xml of faults){
      files.set('word/document.xml',xml);
      require('node:assert/strict').throws(()=>inspect([...files],m,d),/图片|模板/);
    }
    """
    entries=[[k,base64.b64encode(v).decode() if k.endswith(('.jpeg','.png')) else v.decode()] for k,v in parts.items()]
    subprocess.run(['node','-e',gate],cwd=cwd,env=env,input=json.dumps([same,entries,faults]).encode(),check=True)
    raw=saved.read_text(encoding='utf-8')
    for replacement,reason in [('"caption":"ambiguous","caption":','重复字段'),('"number":1e999,"caption":','无效数字')]:
        (changed/'draft.json').write_text(raw.replace('"caption":',replacement,1),encoding='utf-8')
        rejected(parts,reason)
    print('Verified native paired output after reopening, a single caption edit, photo visibility and template margins')

    # Intercept only writes inside our private synthetic test folder.
    source.write_text(json.dumps({k:v for k,v in original.items()if k not in ('embed',)}),encoding='utf-8')
    pyout=folder/'py-pair'
    pyout.mkdir()
    for func in ('plain.json.dump','plain.verify'):
        with patch(func,side_effect=OSError('synthetic failure')):
            try:
                plain(source,pyout)
            except OSError as e:
                assert 'synthetic failure' in str(e)
            else:
                raise AssertionError('published a partial Python pair')
        assert not any(pyout.iterdir()) and not list(folder.glob('.letter-pair-*'))
    plain(source,pyout)
    before=parts_of(pyout)
    try:
        plain(source,pyout)
    except FileExistsError:
        pass
    else:
        raise AssertionError('overwrote a previous Python result')
    assert parts_of(pyout)==before
    verify(pyout)

    node_test=r"""
    const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
    const {publish}=require('./engine/src/paired-output.cjs');
    const out=process.argv[1],root=path.dirname(out),word=Buffer.from('test Word'),draft=Buffer.from('{}');
    const write=fs.writeFileSync;
    for(const failure of ['draft','short','rename']){
      const rename=fs.renameSync;
      try{
        fs.writeFileSync=function(fd,buf,...rest){
          if(buf===draft){
            assert(!fs.existsSync(out));
            if(failure==='draft')throw Error('simulated full disk');
            if(failure==='short')return write(fd,Buffer.alloc(0),...rest);
          }
          return write(fd,buf,...rest)
        };
        if(failure==='rename')fs.renameSync=()=>{throw Error('simulated move error')};
        assert.throws(()=>publish(out,word,draft),/simulated|复核失败/);
      }finally{fs.writeFileSync=write;fs.renameSync=rename}
      assert(!fs.existsSync(out));
      assert(!fs.readdirSync(root).some(n=>n.startsWith('.letter-pair-')));
    }
    fs.mkdirSync(out);
    publish(out,word,draft);
    assert.throws(()=>publish(out,Buffer.from('new Word'),Buffer.from('new draft')),/原有文件/);
    assert(fs.readFileSync(path.join(out,'letter.docx')).equals(word));
    assert(fs.readFileSync(path.join(out,'draft.json')).equals(draft));
    """
    subprocess.run(['node','-e',node_test,folder/'node-pair'],cwd=cwd,env=env,check=True)
    print('Node and Python staged output failures cleaned up; pre-existing pairs preserved')

    data = json.loads(r'''{"format":"project-document/v1","kind":"户内整改日报","daily":{"project":"示例园区","month":"2","day":"29","homes":"10","full":"4","soldTotal":"12","soldClosed":"9","unsoldTotal":"8","unsoldClosed":"4","urgentHomes":"5","urgentFull":"2","urgentTotal":"10","urgentClosed":"6","urgentToday":"1","affected":"1","added":"2","checked":"3","passed":"2","failed":"1","returnedFirms":"2","returned":"5","unassigned":"1","assigned":"2","waiting":"3","rework":"1","workRates":[{"company":"施工单位甲","trade":"强电","total":10,"closed":8},{"company":"施工单位甲","trade":"弱电","total":2,"closed":1},{"company":"施工单位乙","trade":"门窗","total":8,"closed":4}],"plan":"2","planCheck":"3","firms":[]},"embed":false}''')
    report=render(data,'daily-rates')
    draft=json.loads((report/'draft.json').read_text(encoding='utf-8'))
    assert [draft['daily'][k] for k in ('rate','soldRate','unsoldRate','urgentRate','urgentHomeRate')]==['65%','75%','50%','60%','40%']
    shutil.copyfile(report/'draft.json',changed/'draft.json')
    report_parts=parts_of(report)
    for old,new in [('加急销户率40%','加急销户率70%'),('80%','81%'),('已售房源','未售房源'),('施工单位甲','施工单位乙'),
                    ('已返单待复查','待返单复查'),('整户销项','整栋销项')]:
        # The last occurrence of the contractor is the subtotal.
        assert old.encode() in report_parts[body], old
        rejected({**report_parts,body:new.encode().join(report_parts[body].rsplit(old.encode(),1))},'日报')
    shutil.copyfile(report/'letter.docx',changed/'letter.docx')
    for key in ('soldRate','unsoldRate','urgentHomeRate','urgentPartial','urgentRate','rate'):
        wrong={**draft,'daily':{**draft['daily'],key:'99%'}}
        (changed/'draft.json').write_text(json.dumps(wrong),encoding='utf-8')
        try:
            verify(changed)
        except ValueError:
            pass
        else:
            raise AssertionError('accepted mismatched daily field '+key)
    data['daily']['omitCoordination']=True
    render(data,'daily-without-coordination')
    data['daily']={'workRates':[{'trade':'强电'},{}]}
    render(data,'daily-with-placeholders')
    print('Daily report independently verified by scope, including contractor subtotals')

    # Exercise the same broken pair through both the writer and the independent
    # saved-file checker. Keep all paths and image bytes valid when swapping links.
    notice=dict(format='project-document/v1',kind='公告',title='合成公告',body='示例正文',
                issuer='示例单位',date='2025-01-02',embed=False)
    builtin=render(notice,'notice-default')
    swapped=render(dict(notice,noticeLogos=dict(left='key',right='north')),'notice-reversed')
    picked=dict(notice,noticeLogos=dict(left=left,right=right))
    custom=render(picked,'notice-custom')
    hidden=render(dict(picked,branding=False),'notice-hidden')
    render(dict(notice,noticeLogos=dict(left='none',right=left)),'notice-right')
    render(dict(notice,noticeLogos=dict(left=right,right='key')),'notice-mixed')
    render(dict(format='project-document/v1',kind='装修施工温馨提示',embed=False,branding=False,
                sheet=dict(issued='2025-01-02',room='示例单户',photos=[left])),'notice-hidden-with-photo')
    defects=[]

    def bad_header(out, parts):
        shutil.copyfile(out/'draft.json',changed/'draft.json')
        rejected(parts,'通知页眉标识')
        draft=json.loads((out/'draft.json').read_text(encoding='utf-8'))
        defects.append([draft,[[k,base64.b64encode(v).decode()] for k,v in parts.items()]])

    art, logos=parts_of(builtin),parts_of(custom)
    head='word/header1.xml'
    rel='word/_rels/header1.xml.rels'
    bad_header(builtin,parts_of(swapped))
    bad_header(builtin,{**art,'word/media/gold.svg':art['word/media/seal.svg']})
    bad_header(builtin,{**art,'word/media/image1.png':art['word/media/image3.png']})
    bad_header(custom,{**logos,'word/media/image1.png':logos['word/media/image2.png']})
    links=logos[rel].replace(b'image1.png',b'tmp.png').replace(b'image2.png',b'image1.png').replace(b'tmp.png',b'image2.png')
    bad_header(custom,{**logos,rel:links})
    bad_header(custom,{**logos,head:logos[head].replace(b'>left<',b'>right<')})
    bad_header(custom,{**logos,head:logos[head].replace(b'<wp:docPr ',b'<wp:docPr hidden="1" ',1)})
    bad_header(custom,{**logos,body:logos[body].replace(b'</w:sectPr>',b'<w:titlePg/></w:sectPr>')})
    bad_header(custom,{**logos,body:logos[body].replace(b'<w:headerReference w:type="default" r:id="',b'<w:headerReference w:type="default" r:id="missing')})
    bad_header(custom,parts_of(hidden))
    bad_header(hidden,logos)
    bad_header(hidden,{**parts_of(hidden),'word/media/image1.png':logos['word/media/image1.png']})
    gate=r"""
    const fs=require('node:fs'),assert=require('node:assert/strict');
    const {inspect}=require('./engine/src/paired-output.cjs');
    const {prepare}=require('./engine/src/project.js');
    for(const [draft,parts] of JSON.parse(fs.readFileSync(0,'utf8'))){
      const {d,m}=prepare(draft);
      const entries=parts.map(([name,b64])=>{
        const bytes=Buffer.from(b64,'base64');
        return [name,name.endsWith('.png')?bytes:bytes.toString('utf8')];
      });
      assert.throws(()=>inspect(entries,m,d),/通知页眉标识/);
    }
    """
    subprocess.run(['node','-e',gate],cwd=cwd,env=env,input=json.dumps(defects).encode(),check=True)
    print('Verified built-in, custom, reversed, one-sided, mixed and hidden notice marks in both gates')
