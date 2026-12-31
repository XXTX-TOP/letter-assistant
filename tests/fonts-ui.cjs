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
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');await ready();
  await p.click('#fontToggle');
  assert.equal(await p.locator('#fontTitle option').count(),16);
  assert.equal(await p.locator('#fontCount').innerText(),'已核验 0 款');
  assert.doesNotMatch(await p.textContent('#fontReminder'),/未检出|未安装/);
  assert.doesNotMatch(await p.textContent('#songInfo'),/宋体缺失/);
  const upload=async(files,n)=>{
   const cho=p.waitForEvent('filechooser');await p.click('#fontPick');
   await (await cho).setFiles(files);
   await p.waitForFunction(()=>/^已核对 |^无法核对字体/.test($('fontStatus').textContent),undefined,{timeout:45000});
   const message=await p.locator('#fontStatus').innerText();
   assert(message.includes('已核对 '+n+' 个字库文件'),message);
   return message;
  };
  const wrong={name:'simsun.ttf',mimeType:'font/ttf',buffer:Buffer.alloc(127)};
  assert.match(await upload([wrong],0),/跳过 1 个/);
  const all=new Set(list.map(x=>x.source));assert.equal(all.size,14);
  assert.equal(await p.evaluate(()=>personalFonts.hasOriginalFang()),false);
  assert.match(await p.locator('#bodyFont').innerText(),/备用 Letter Fang/);
  await p.selectOption('#fontBody','fzLi');
  await p.waitForFunction(()=>$('fontStatus').textContent.includes('默认预览使用 Letter Song'));
  await p.click('#fontReset');await p.click('#fontDismiss');
  await p.fill('#subject','关于样式复核的函');await p.fill('#body','核对文字样式。');
  // Repeated unchanged font-export labels must preserve the existing DOM node.
  const labelMutations=await p.evaluate(async()=>{
   const fallback=$('proofFallback'),field=$('body'),initial=field.value;
   const normal='仅本次导出替代版（不嵌字）',blank='仅本次导出空白模板替代版（不嵌字）';
   const next=()=>new Promise(r=>setTimeout(r,0)),records=[];
   const observer=new MutationObserver(rows=>records.push(...rows));
   observer.observe(fallback,{childList:true});
   const edit=value=>{field.value=value;field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}))};
   try{
    const original=fallback.firstChild;
    for(let i=0;i<3;i++){edit(initial+(i%2?'。':'！'));await next()}
    const same=records.length,retained=fallback.firstChild===original;
    $('proofStrict').checked=true;$('proofStrict').onchange();await next();records.length=0;
    const attempt=async()=>{
     try{await fontProof.write(model(),'strict',true)}
     catch(e){if(e.name==='AbortError'&&e.message.includes('空白模板')&&fallback.textContent===blank)return}
     throw Error('strict blank export must stop');
    };
    await attempt();await next();const enter=records.length;records.length=0;
    await attempt();await next();const repeat=records.length;records.length=0;
    edit(initial);await next();const exit=records.length;
    if(fallback.textContent!==normal)throw Error('normal fallback label not restored');
    return {same,retained,enter,repeat,exit};
   }finally{
    observer.disconnect();
    $('proofStrict').checked=false;$('proofStrict').onchange();edit(initial);
    if(!$('proofBody').hidden)$('proofToggle').click();
    await next();
   }
  });
  assert.deepEqual(labelMutations,{same:0,retained:true,enter:1,repeat:0,exit:1});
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
    assert a.read('word/fontTable.xml')==b.read('word/fontTable.xml')
    for n in a.namelist():
        if n.endswith('.odttf'):assert a.read(n)==b.read(n)
    names={f.get(w+'name') for f in E.fromstring(a.read('word/fontTable.xml')) if f.find(w+'embedRegular') is not None}
    assert 'Letter Fang' in names and not ({'仿宋_GB2312','方正大标宋简体','楷体_GB2312'} & names)
`,doc,copy,'楷体_GB2312']);
  assert.deepEqual(errors,[]);
  // In this disposable test page only, register the licensed public font as
  // the local fixture. Exercise import, default selection and persisted reload
  // without placing an owner's font file on the runner.
  const fixturePath=path.join(root,'synthetic-fang.ttf');
  execFileSync(process.env.FONT_TEST_PYTHON||'python3',[path.join(__dirname,'linux/font-fixture.py'),
   path.join(__dirname,'../fonts/LetterFang.ttf'),fixturePath,'fang']);
  const fixture=await fs.readFile(fixturePath);
  const fingerprint=require('node:crypto').createHash('sha256').update(fixture).digest('hex');
  const current=list.find(row=>row.id==='fang');
  const meta=require('../src/font-sfnt.js').parse(new Uint8Array(fixture));
  // The OFL fixture retains its actual OS/2 fsType (editable embedding),
  // which need not equal the commercial catalog entry. Never alter fsType.
  assert(meta.match(current.cn)&&meta.editable&&meta.fsType===8,'unexpected OFL fixture identity or permissions');
  const original=await fs.readFile(process.argv[2],'utf8');
  const changed=original.replaceAll(JSON.stringify(current),JSON.stringify({...current,sha:fingerprint,bytes:fixture.length,bits:meta.fsType}));
  assert(changed!==original,'test catalog was not isolated');
  const target=path.join(root,'isolated-licensed-fixture.html');
  await fs.writeFile(target,changed);
  await p.goto(pathToFileURL(target).href+'#editor');await ready();await p.click('#fontToggle');
  assert.equal(await p.evaluate(()=>personalFonts.hasOriginalFang()),false);
  const note=await upload([{name:'fixture.ttf',mimeType:'font/ttf',buffer:fixture}],1);
  assert.doesNotMatch(note,/本次窗口/);
  await p.reload();await ready();
  assert.equal(await p.evaluate(()=>personalFonts.hasOriginalFang()),true);
  assert.equal(await p.evaluate(()=>getComputedStyle(document.querySelector('.paper')).fontFamily.includes('LA_fang')),true);
  const name=await p.evaluate(async()=>{
   const m=model();m.embed=true;
   // Imported editable fonts still require affirmative embedding authorization.
   if($('proofRights').checked)throw Error('embedding permission unexpectedly enabled');
   let denied=false;try{await docx(m)}catch(e){denied=e.name==='AbortError'&&e.message.includes('有权嵌入字体')}
   if(!denied)throw Error('embedding without authorization was not rejected');
   $('proofRights').checked=true;$('proofRights').onchange();
   const file=new File([await docx(m)],'fixture.docx');
   const data=await wordArchive.open(file);
   return new TextDecoder().decode(data.read('word/fontTable.xml'));
  });
  assert(name.includes('仿宋_GB2312')&&!name.includes('Letter Fang'));
  assert.deepEqual(errors,[]);
  console.log('Public fallback, missing files, source preservation and local selection with an OFL fixture passed');
 }finally{await browser.close();await fs.rm(root,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
