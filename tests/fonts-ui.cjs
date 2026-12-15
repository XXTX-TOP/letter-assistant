// Exercise the public fonts and a missing local library. Never load personal files in CI.
'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url');
const list=require('../src/faces.json');
(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'letter-faces-'));
 const browser=await chromium.launch({channel:process.argv[3]||'msedge',headless:true});
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1440,height:900}});
  const errors=[],dialogs=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='warning'&&/OTS|font/.test(m.text()))console.log(m.text().slice(0,160))});
  p.on('dialog',async d=>{dialogs.push(d.message());await d.accept()});
  p.setDefaultTimeout(14000);
  const ready=()=>p.evaluate(async()=>{await songReady;await personalFonts.catalog();await document.fonts.ready;await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)});
  await p.goto(pathToFileURL(process.argv[2]).href);await ready();
  const legacy=process.argv[4]==='--fixture';
  assert.equal(await p.evaluate(()=>packagedOfficeFonts),legacy);
  assert.equal(await p.evaluate(()=>getDraft().embed),legacy);
  assert.equal(await p.evaluate(()=>projectDocs.blank('对外通知').embed),legacy);
  if(!legacy){
   const restored=await p.evaluate(async()=>{
    const saved=getDraft(),old={...saved,subject:'旧稿测试',body:'原正文。',embed:true};
    restore(old);
    const ok=wordOutput.confirmFonts(model());
    const pkg=await wordArchive.open(new File([await docx(model())],'old.docx'));
    const status=$('wordLastSize').textContent;
    const result={ok,requested:getDraft().embed,actual:status.includes('不嵌字'),
     present:pkg.paths.some(n=>n.includes('fontTable')||n.startsWith('word/fonts/')),
     content:pkg.source.includes('原正文。')};
    restore(saved);
    return result;
   });
   assert.deepEqual(restored,{ok:true,requested:true,actual:true,present:false,content:true});
   assert.match(dialogs.pop(),/未找到可嵌入的本机字体/);
  }
  await p.click('#fontToggle');
  assert.equal(await p.locator('#fontTitle option').count(),16);
  assert.equal(await p.locator('#fontCount').innerText(),'本机 0 / 15 款');
  const upload=async(files,n)=>{
   const cho=p.waitForEvent('filechooser');await p.click('#fontPick');
   await (await cho).setFiles(files);
   await p.waitForFunction(n=>$('fontStatus').textContent.includes('已核对 '+n+' 个字库文件'),n,{timeout:45000});
   return p.locator('#fontStatus').innerText();
  };
  const wrong={name:'simsun.ttf',mimeType:'font/ttf',buffer:Buffer.alloc(127)};
  assert.match(await upload([wrong],0),/跳过 1 个/);
  const all=new Set(list.map(x=>x.source));assert.equal(all.size,14);
  assert.equal(await p.evaluate(()=>personalFonts.hasOriginalFang()),false);
  assert.match(await p.locator('#bodyFont').innerText(),legacy?/开源备用/:/系统替代|仿宋_GB2312/);
  await p.selectOption('#fontBody','fzLi');
  await p.waitForFunction(()=>$('fontStatus').textContent.includes('暂用备用字体'));
  await p.click('#fontReset');await p.click('#fontDismiss');
  await p.fill('#subject','关于样式复核的函');await p.fill('#body','核对文字样式。');
  const select=async(sel,a,b)=>p.locator(sel).evaluate((el,[a,b])=>{el.focus();el.setSelectionRange(a,b)},[a,b]);
  await select('#body',2,4);await p.click('#fontToggle');
  await p.selectOption('#fontTitle','fang');
  await p.selectOption('#fontBody','fang');
  await p.selectOption('#fontRange','fang');
  await p.click('#fontDismiss');await ready();
  const draft=await p.evaluate(()=>{remember();return getDraft()});
  assert.deepEqual(draft.typography,{title:'fang',body:'fang'});
  assert.deepEqual(draft.marks.body,[[2,4,0,'','fang']]);
  assert(!JSON.stringify(draft).includes('ttf'));
  await p.reload();await ready();
  assert.deepEqual(await p.evaluate(()=>getDraft().marks),draft.marks);
  const download=async(id,name)=>{
   const done=p.waitForEvent('download');await p.click(id);
   const file=path.join(root,name);await (await done).saveAs(file);return file;
  };
  const doc=await download('#export','source.docx');
  await p.setInputFiles('#pickWord',doc);
  const input=p.locator('#wordPanel .sourceField textarea').filter({visible:true});
  await p.waitForSelector('#wordPanel .sourceField textarea');
  let edited=false;
  for(const field of await input.all()){
   const s=await field.inputValue(),start=s.indexOf('文字');if(start<0)continue;
   await field.evaluate((el,i)=>{el.focus();el.setSelectionRange(i,i+2)},start);
   await p.click('#fontToggle');await p.selectOption('#fontRange','kai');await p.click('#fontDismiss');
   edited=true;break;
  }
  assert(edited);
  const copy=await download('#saveWord','edited.docx');
  const {execFileSync}=require('node:child_process');
  execFileSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),['-c',`
import sys,zipfile
from xml.etree import ElementTree as E
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
with zipfile.ZipFile(sys.argv[1]) as a,zipfile.ZipFile(sys.argv[2]) as b:
    assert a.testzip() is None and b.testzip() is None
    def data(z):return E.fromstring(z.read('word/document.xml'))
    def families(z):return {x.get(w+'eastAsia') for x in data(z).iter(w+'rFonts')}
    assert ''.join(data(a).itertext())==''.join(data(b).itertext())
    assert sys.argv[3] in families(b) and sys.argv[3] not in families(a)
    if sys.argv[4]=='fixture':
        assert a.read('word/fontTable.xml')==b.read('word/fontTable.xml')
        for n in a.namelist():
            if n.endswith('.odttf'):assert a.read(n)==b.read(n)
        names={f.get(w+'name') for f in E.fromstring(a.read('word/fontTable.xml')) if f.find(w+'embedRegular') is not None}
        assert 'Letter Fang' in names and not ({'仿宋_GB2312','方正大标宋简体','楷体_GB2312'} & names)
    else:
        assert not any('fontTable' in n or n.startswith('word/fonts/') for z in (a,b) for n in z.namelist())
`,doc,copy,'楷体_GB2312',legacy?'fixture':'system']);
  assert.deepEqual(errors,[]);
  // In this disposable test page only, register the licensed public font as
  // the local fixture. Exercise import, default selection and persisted reload
  // without placing an owner's font file on the runner.
  const fixture=await fs.readFile(path.join(__dirname,'../fonts/LetterFang.ttf'));
  const fingerprint=require('node:crypto').createHash('sha256').update(fixture).digest('hex');
  const current=list.find(row=>row.id==='fang');
  const original=await fs.readFile(process.argv[2],'utf8');
  const changed=original.replaceAll(JSON.stringify(current),JSON.stringify({...current,sha:fingerprint,bytes:fixture.length}));
  assert(changed!==original,'test catalog was not isolated');
  const target=path.join(root,'isolated-licensed-fixture.html');
  await fs.writeFile(target,changed);
  await p.goto(pathToFileURL(target).href);await ready();await p.click('#fontToggle');
  assert.equal(await p.evaluate(()=>personalFonts.hasOriginalFang()),false);
  const note=await upload([{name:'fixture.ttf',mimeType:'font/ttf',buffer:fixture}],1);
  assert.doesNotMatch(note,/本次窗口/);
  await p.reload();await ready();
  assert.equal(await p.evaluate(()=>personalFonts.hasOriginalFang()),true);
  assert.equal(await p.evaluate(()=>getComputedStyle(document.querySelector('.paper')).fontFamily.includes('LA_fang')),true);
  const evidence=await p.evaluate(async()=>{
   const read=async m=>wordArchive.open(new File([await docx(m)],'fixture.docx'));
   const m=model(),plain=await read({...m,embed:false}),full=await read({...m,embed:true});
   const text=(pkg,path)=>new TextDecoder().decode(pkg.read(path));
   const fonts=pkg=>pkg.paths.filter(n=>n.endsWith('.odttf')).length;
   const subset=await read({...m,embed:true,subsetFonts:true});
   return {name:text(full,'word/fontTable.xml'),counts:[fonts(plain),fonts(full),fonts(subset)],
    subset:text(subset,'word/fontTable.xml').includes('w:subsetted="1"'),
    preserved:plain.source===full.source&&full.source===subset.source};
  });
  assert(evidence.name.includes('仿宋_GB2312')&&!evidence.name.includes('Letter Fang'));
  assert.deepEqual(evidence.counts,legacy?[0,2,2]:[0,1,1]);
  assert(evidence.preserved&&evidence.subset);
  assert.deepEqual(errors,[]);
  console.log('Public fallback, missing files, source preservation and local selection with an OFL fixture passed');
 }finally{await browser.close();await fs.rm(root,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
