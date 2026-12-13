// Only the optional local run uses a private directory. CI exercises the base
// fonts and validates how the offline editor handles an unavailable family.
'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url');
const list=require('../src/faces.json'),fontDir=process.env.QA_FONT_DIR;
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
  await p.click('#fontToggle');
  assert.equal(await p.locator('#fontTitle option').count(),16);
  assert.equal(await p.locator('#fontCount').innerText(),'本机 1 / 15 款');
  const upload=async(files,n)=>{
   const cho=p.waitForEvent('filechooser');await p.click('#fontPick');
   await (await cho).setFiles(files);
   await p.waitForFunction(n=>$('fontStatus').textContent.includes('已核对 '+n+' 个字库文件'),n,{timeout:45000});
   return p.locator('#fontStatus').innerText();
  };
  const wrong={name:'simsun.ttf',mimeType:'font/ttf',buffer:Buffer.alloc(127)};
  assert.match(await upload([wrong],0),/跳过 1 个/);
  const all=new Set(list.map(x=>x.source));assert.equal(all.size,14);
  if(fontDir){
   const note=await upload([...all].map(name=>path.resolve(fontDir,name)),14);
   assert.doesNotMatch(note,/本次窗口/);console.log(note);
   await p.reload();await ready();await p.click('#fontToggle');
   assert.equal(await p.locator('#fontCount').innerText(),'本机 15 / 15 款');
   const failed=[];
   for(const {id,title} of list){
    await p.selectOption('#fontTitle',id);
    const ok=await p.evaluate(async id=>(await personalFonts.ensure([id]))[0],id);
    if(!ok)failed.push(title);
   }
   assert.deepEqual(failed,[]);
   const live=await p.evaluate(()=>[...document.fonts].filter(f=>f.family.startsWith('LA_')).length);
   assert(live<=4,'unbounded face cache: '+live);
   console.log('14 files verified, 15 faces decoded after reload. Cached',live);
  }else{
   await p.selectOption('#fontBody','fzLi');
   await p.waitForFunction(()=>$('fontStatus').textContent.includes('暂用备用字体'));
  }
  await p.click('#fontReset');await p.click('#fontDismiss');
  await p.fill('#subject','关于样式复核的函');await p.fill('#body','核对文字样式。');
  const select=async(sel,a,b)=>p.locator(sel).evaluate((el,[a,b])=>{el.focus();el.setSelectionRange(a,b)},[a,b]);
  await select('#body',2,4);await p.click('#fontToggle');
  await p.selectOption('#fontTitle',fontDir?'fzTitle':'fang');
  await p.selectOption('#fontBody','fang');
  await p.selectOption('#fontRange',fontDir?'kai':'fang');
  await p.click('#fontDismiss');await ready();
  const draft=await p.evaluate(()=>{remember();return getDraft()});
  assert.deepEqual(draft.typography,{title:fontDir?'fzTitle':'fang',body:'fang'});
  assert.deepEqual(draft.marks.body,[[2,4,0,'',fontDir?'kai':'fang']]);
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
   await p.click('#fontToggle');await p.selectOption('#fontRange',fontDir?'fzQi':'kai');await p.click('#fontDismiss');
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
    assert a.read('word/fontTable.xml')==b.read('word/fontTable.xml')
    for n in a.namelist():
        if n.endswith('.odttf'):assert a.read(n)==b.read(n)
    names={f.get(w+'name') for f in E.fromstring(a.read('word/fontTable.xml')) if f.find(w+'embedRegular') is not None}
    assert '方正大标宋简体' not in names and '仿宋_GB2312' in names
    if sys.argv[3]=='方正启体简体': assert '楷体_GB2312' in names
`,doc,copy,fontDir?'方正启体简体':'楷体_GB2312']);
  assert.deepEqual(errors,[]);
  console.log('Offline font picker, draft roundtrip, selective embedding and source copy passed');
 }finally{await browser.close();await fs.rm(root,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
