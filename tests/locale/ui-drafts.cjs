'use strict';
// One offline page and two generated in-memory drafts. No desktop host, permissions or user profiles.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core'),l=require('../../src/locale'),docs=require('../../src/locale/document');
const shell=process.env.LA_CHROME,html=process.argv[2],samples=process.argv[3];
if(samples)fs.mkdirSync(samples); // Optional new directory, never overwrite an existing sample.
if(!html||!shell||!/headless[_-]shell/i.test(path.basename(shell)))throw Error('Pass a built editor HTML and set LA_CHROME to an offline headless shell');
const file=pathToFileURL(path.resolve(html)).href;
const input=buffer=>({name:'sample.json',mimeType:'application/json',buffer});
const json=d=>Buffer.from(JSON.stringify(d,null,2));
const digest=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
// Ignore ZIP timestamps, compare every decompressed member. Also inspect the actual Word content.
function pkg(bytes){
 return JSON.parse(execFileSync('python3',['-B','-c',`import hashlib,io,json,sys,zipfile
import xml.etree.ElementTree as E
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
 xml=E.fromstring(z.read('word/document.xml'))
 def values(k):return {a[len(w):]:v for a,v in xml.find('.//'+w+k).attrib.items()}
 print(json.dumps(dict(parts={n:hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist()},
  text=[''.join(t.text or '' for t in p.iter(w+'t')) for p in xml.iter(w+'p')],
  lang=sorted(set((v.get(w+'val'),v.get(w+'eastAsia')) for v in xml.iter(w+'lang'))),
  size=values('pgSz'),margin=values('pgMar'))))
`],{input:bytes,encoding:'utf8'}));
}
function fixture(mo){
 const draft=docs.create({document:mo?'zh-MO':'zh-CN',secondary:mo?'pt-MO':'',region:mo?'MO':'CN',
  pageBreak:mo,number:mo?'TEST-MO/0007':'TEST-CN/0001',date:'2024-02-29'},true);
 if(mo){
  draft.second.body+='\nObservações — ação, iluminação, receção, ã, ç, ê, e\u0301.';
  draft.second.title+=' · Área comum';
 }else draft.first.body+='\n核对图例「甲」与 007 号点位，保留 𠮷 及原有空格。';
 return draft;
}
async function run(){
 const browser=await chromium.launch({headless:true,executablePath:shell,
  args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']});
 const result={engine:browser.version(),node:process.versions.node,editor:digest(fs.readFileSync(html)),cases:[]};
 try{
  const p=await browser.newPage({offline:true,locale:'zh-CN',viewport:{width:1310,height:850},acceptDownloads:true});
  const faults=[],external=[],dialogs=[];
  p.setDefaultTimeout(4000);
  p.on('request',r=>{if(!/^(file|data|blob):/u.test(r.url()))external.push(new URL(r.url()).protocol)});
  p.on('pageerror',e=>faults.push(e.message));
  p.on('dialog',d=>{dialogs.push(d.type());d.dismiss()});
  await p.goto(file);
  const by=id=>p.locator('#'+id),choice=k=>p.locator('[data-la-choice="'+k+'"]');
  const frame=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  const open=async b=>{
   await by('draftFile').setInputFiles(input(b));
   await p.waitForFunction(()=>document.getElementById('action').textContent===
    letterLocale.text(document.documentElement.lang,'status.loaded'));
   await frame();
  };
  const download=async id=>{
   const [dl]=await Promise.all([p.waitForEvent('download'),by(id).click()]);
   const bytes=fs.readFileSync(await dl.path());
   assert.equal(await dl.failure(),null);
   return bytes;
  };
  const snapshot=()=>p.evaluate(()=>{
   const el=id=>document.getElementById(id),body=el('draft-body'),plate=el('paper');
   const locale=k=>document.querySelector('[data-la-choice="'+k+'"]').value;
   return {fields:Object.fromEntries([...el('fields').querySelectorAll('input,textarea')].map(f=>[f.id.slice(6),f.value])),
    part:body.lang,selection:[body.selectionStart,body.selectionEnd,body.selectionDirection],
    kind:el('kind').value,number:el('number').value,date:el('date').value,primary:locale('document'),secondary:el('secondary').value,
    region:locale('region'),paper:locale('paper'),pageBreak:el('pageBreak').checked,stock:el('stock').textContent,
    stamp:el('stamp').textContent,style:plate.style.cssText,pageRule:el('pageSize').textContent,
    sheets:plate.querySelectorAll('.sheet').length,sections:[...plate.querySelectorAll('section')].map(s=>s.lang),
    paragraphs:[...plate.querySelectorAll('p')].map(n=>[n.dataset.field,n.textContent,n.style.cssText])};
  });
  for(const mo of [false,true]){
   if(mo)await p.reload();
   const d=fixture(mo),body=by('draft-body'),ui=choice('ui');
   const source=mo?'zh-Hant-MO':l.normalize('zh-CN'),target='en-US';
   const inputPart=mo?d.second:d.first;
   await ui.selectOption(source);
   await open(json(d));
   if(mo)await by('second').click();
   await body.focus();
   const range=mo?[inputPart.body.indexOf('ação,'),inputPart.body.length-1,'backward']:
    [inputPart.body.indexOf('𠮷')+2,inputPart.body.indexOf('𠮷')+2,'none'];
   await body.evaluate((el,selection)=>el.setSelectionRange(...selection),range);
   await frame();
   const before=await snapshot(),docBefore=pkg(await download('docx'));
   assert.deepEqual(before.fields,inputPart);
   assert.deepEqual(before.selection,range);
   assert.equal(before.primary,d.document);assert.equal(before.region,d.region);
   assert.equal(before.secondary,d.secondary);assert.equal(before.number,d.number);
   assert.equal(before.date,d.date);assert.equal(before.sheets,mo?2:1);
   const plan=docs.checked(d);
   const lines=plan.sections.flatMap(s=>s.items.map(i=>i.text));
   assert.deepEqual(before.paragraphs.map(n=>n[1]),lines);
   assert.deepEqual(docBefore.text,lines);
   assert.equal(docBefore.size.w,String(plan.geo.w));assert.equal(docBefore.size.h,String(plan.geo.h));
   for(const [key,side] of [['t','top'],['b','bottom'],['l','left'],['r','right']])
    assert.equal(docBefore.margin[side],String(plan.geo[key]));
   assert.deepEqual(docBefore.lang,mo?[['pt-MO','zh-MO']]:[['en-GB','zh-CN']]);
   await body.focus();
   await p.evaluate(omit=>{
    const el=document.getElementById('draft-body');
    window.probe={el,events:0};
    el.addEventListener('input',()=>window.probe.events++);
    if(!omit)return;
    // Simulate both missing rows and a missing translation in a valid row.
    for(const k of ['menu.save','settings.ui','field.number','field.referenceLabel'])delete letterLocaleResources.messages[k];
    delete letterLocaleResources.messages['menu.export'][3];
   },mo);
   await ui.focus();await ui.selectOption(target);await frame();
   assert.equal(await p.locator('html').getAttribute('lang'),target);
   assert.equal(await by('open').innerText(),l.text(target,'menu.open'));
   assert.equal(await by('save').innerText(),l.text(mo?'zh-CN':target,'menu.save'));
   assert.equal(await by('docx').innerText(),l.text(mo?'zh-CN':target,'menu.export'));
   assert.equal(await p.locator('[data-la-text="field.number"]').innerText(),l.text(mo?'zh-CN':target,'field.number'));
   assert.equal(await p.locator('#choices label > span').first().innerText(),l.text(mo?'zh-CN':target,'settings.ui'));
   assert.equal(await p.evaluate(()=>probe.el===document.getElementById('draft-body')&&!probe.events),true);
   assert.deepEqual((await snapshot()).selection,range,'selection even before focus returns to the control');
   await body.focus();
   assert.deepEqual(await snapshot(),before,'only interface language changed');
   const saved=await download('save');
   assert.deepEqual(saved,json(d),'draft bytes and all unselected fields');
   assert.deepEqual(pkg(await download('docx')),docBefore,'Word XML, all other members and language tags');
   const bookmark=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('letter.office.cursor.v1')));
   assert.deepEqual(Object.keys(bookmark).sort(),['direction','end','field','id','part','start']);
   assert.equal(bookmark.id,digest(saved));
   assert.deepEqual(await p.evaluate(()=>({...localStorage})),{'letter.office.ui.v1':target});
   await p.reload();await open(saved);
   assert.equal(await ui.inputValue(),target);
   assert.deepEqual(await snapshot(),before,'reopening same draft in the same tab');
   assert.deepEqual(await download('save'),saved);
   const reopened=await download('docx');
   assert.deepEqual(pkg(reopened),docBefore);
   if(samples){
    const prefix=path.join(samples,mo?'mo-pt':'cn');
    fs.writeFileSync(prefix+'.json',saved,{flag:'wx'});
    fs.writeFileSync(prefix+'.docx',reopened,{flag:'wx'});
   }
   result.cases.push({source,target,document:d.document,secondary:d.secondary,region:d.region,number:d.number,date:d.date,
    selection:range,physicalPage:plan.geo,docxParts:Object.keys(docBefore.parts).length,wordLanguages:docBefore.lang,
    draft:digest(saved),paragraphs:lines.length,uiOnly:true,selectionOnReopen:true,omittedRows:mo?4:0,omittedCells:mo?1:0});
   if(!mo)continue;
   await by('secondary').selectOption('');
   assert.equal(await by('secondary').inputValue(),'pt-MO','cancel keeps Portuguese part');
   assert.equal(await body.inputValue(),d.second.body);
   await by('draftFile').setInputFiles(input(json({...d,template:'tw-letter',format:'tw-letter/v1'})));
   await p.waitForFunction(()=>document.getElementById('action').textContent===letterLocale.text('en-US','error.draft'));
   assert.equal(await body.inputValue(),d.second.body);
   const other=structuredClone(d);
   other.first.body+='測試。';
   await p.reload();await open(json(other));
   assert.equal(await body.inputValue(),other.first.body,'same number, different contents must not inherit another tab position');
   await by('second').click();
   assert.equal(await body.inputValue(),d.second.body);
   await p.reload();
   // An edit during the asynchronous cursor check must take priority over the old draft.
   await p.evaluate(()=>{
    const real=crypto.subtle.digest.bind(crypto.subtle);
    crypto.subtle.digest=(...args)=>new Promise(resolve=>{window.finishDigest=()=>resolve(real(...args))});
   });
   await by('draftFile').setInputFiles(input(saved));
   await p.waitForFunction(()=>typeof window.finishDigest==='function');
   await body.fill('另起一稿，保留新输入。');
   await p.evaluate(()=>window.finishDigest());
   await p.waitForFunction(()=>document.getElementById('action').textContent===letterLocale.text('en-US','error.changed'));
   assert.equal(await body.inputValue(),'另起一稿，保留新输入。');
   await p.reload();
   await p.evaluate(()=>{
    const k='letter.office.cursor.v1',pos=JSON.parse(sessionStorage.getItem(k));
    sessionStorage.setItem(k,JSON.stringify({...pos,end:1000000}));
   });
   await open(saved);
   assert.equal(await body.inputValue(),d.first.body,'invalid bookmark ignored');
   await p.reload();
   await p.evaluate(()=>Object.defineProperty(window,'sessionStorage',{get(){throw Error('blocked')}}));
   await open(saved);
   assert.equal(await body.inputValue(),d.first.body);
   assert.deepEqual(await download('save'),saved,'storage denial must never block saving');
   result.protection={sameNumberDifferentDraft:true,cancelSecondLanguage:true,wrongDraftType:true,storageBlocked:true,editWhileReading:true,invalidBookmark:true};
  }
  assert.deepEqual(faults,[]);assert.deepEqual(external,[]);assert.deepEqual(dialogs,['confirm']);
  console.log(JSON.stringify({...result,externalRequests:external.length,pageErrors:faults.length,result:'PASS'},null,2));
 }finally{await browser.close()}
}
run().catch(err=>{console.error(err);process.exitCode=1});
