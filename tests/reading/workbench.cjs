'use strict';
require('../hosted-only.cjs');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url'),{execFileSync}=require('node:child_process');
assert.equal(process.platform,'linux');
assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
const original='关于核查排水设备的通知\n各部门：\n一、设施排查\n请对照清单逐项核查设备运行情况。\n二、资料整理\n请提交原始记录。\n示例服务中心\n2026年12月31日';
const size={t:30,b:21,l:18,r:19};
const src=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href;
function inspect(file){
 return JSON.parse(execFileSync('python3',['-B','-c',[
  'from xml.etree import ElementTree as E',
  'from zipfile import ZipFile',
  'import sys,json',
  'z=ZipFile(sys.argv[1]); assert not z.testzip()',
  'doc=E.fromstring(z.read("word/document.xml"))',
  'w="{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"',
  'paras=["".join(t.text or "" for t in p.iter(w+"t")) for p in doc.iter(w+"p")]',
  'pts=[int(t.get(w+"val")) for p,s in zip(doc.iter(w+"p"),paras) if s.startswith("请对照") for t in p.iter(w+"sz")]',
  'def data(k): return {a.split("}")[-1]:b for a,b in doc.find(".//"+w+k).items()}',
  'print(json.dumps([paras,data("pgSz"),data("pgMar"),pts]))'
 ].join('\n'),file],{encoding:'utf8'}));
}
async function run(browser){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'letter-workbench-'));
 const p=await browser.newPage({offline:true,acceptDownloads:true,viewport:{width:1344,height:898}});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected HTTP request')});
 const c=s=>p.locator(s).first().click();
 p.setDefaultTimeout(10000);
 await p.goto(src);
 await p.waitForSelector('.la-center[aria-busy="false"]');
 assert.equal(await p.evaluate(()=>Object.hasOwn(window,'letterBatchUI')||Object.hasOwn(window,'letterFormatDialog')),false);
 await c('[data-lc-action=smart]');await p.fill('#sfText',original);await c('#sfRead');await c('#sfConfigure');
 assert.equal(await p.evaluate(()=>['letterBatchUI','letterTabs','letterOutline','letterWordBatch'].every(
  key=>typeof Object.getOwnPropertyDescriptor(window,key)?.get==='function')&&
  !document.querySelector('template[id^=laToolModule]')),true,'a different tool started with format review');
 const d='#letterStylesPanel ';
 await c(d+'summary');await p.selectOption(d+'[name=paper]','A5');
 for(const [k,v] of Object.entries(size))await p.fill(d+'[name='+k+']',String(v));
 await p.fill(d+'[name=name]','设备审阅用');
 await p.selectOption(d+'[name=role]','body');await p.fill(d+'[name=size]','15');await c(d+'[name=select]');
 await p.waitForFunction(()=>document.querySelector('#sfProfile')?.value==='saved');
 assert.equal(await p.isChecked('#sfLayout'),false);
 const exportCopy=async(apply)=>{
  if(apply)await c('#sfLayout');
  const [download]=await Promise.all([p.waitForEvent('download'),c('#sfSave')]);
  const file=path.join(dir,apply?'opt-in.docx':'original-size.docx');await download.saveAs(file);
  const [paragraphs,box,margin,points]=inspect(file);
  assert.deepEqual(paragraphs,original.split('\n'));
  assert.deepEqual([+box.w,+box.h],apply?[8391,11906]:[11906,16838]);
  assert(points.length&&points.every(n=>n===30),'15 pt body');
  if(apply)for(const [k,side] of Object.entries({t:'top',b:'bottom',l:'left',r:'right'})){
   assert.equal(Number(margin[side]),Math.round(size[k]*1440/25.4),side);
  }
  console.log('Styled copy',apply?'with page settings':'keep paper',box,margin,paragraphs.length);
  return file;
 };
 await exportCopy(false);
 const file=await exportCopy(true);
 const saved=fs.readFileSync(file);
 await c('#sfClose');await p.waitForSelector('[data-lc-action=smart]');
 await p.reload();await p.waitForSelector('.la-center[aria-busy="false"]');
 await c('[data-lc-action=smart]');await p.setInputFiles('#sfFile',file);
 await p.waitForSelector('#sfRows li');
 assert((await p.locator('#sfRows').innerText()).includes('请对照清单逐项核查设备运行情况。'));
 await c('#sfClose');assert.deepEqual(fs.readFileSync(file),saved);
 await c('[data-lc-action=new]');await c('[data-lc-template=""]');
 const text='一、现场复查\n请核对清单,并反馈整改情况。\n二、移交\n请安排复查，明日归档。';
 await p.fill('#subject','关于巡查工作的联系函');await p.fill('#body',text);
 const tools=async()=>{await c('#laWriting');await c('button[data-tool=proof]')};
 await tools();
 await c('[data-action=fix]');
 assert.equal(await p.inputValue('#body'),text.replace(',','，'));
 await p.keyboard.press('Control+z');assert.equal(await p.inputValue('#body'),text);
 const locked='附件 1 测试清单\n请核查附件,并补充说明。';
 await p.fill('#body',text+'\n'+locked);await tools();
 assert.equal(await p.locator('#laTextReview article').filter({hasText:'请核查附件'}).locator('[data-action=fix]').count(),0);
 await p.evaluate(()=>{const b=document.getElementById('body');b.value='已签发\n'+b.value;b.dispatchEvent(new Event('input',{bubbles:true}))});
 await p.getByRole('button',{name:'重新检查',exact:true}).click();
 assert.match(await p.innerText('#laTextReview .lt-status'),/定稿标记/);
 assert.equal(await p.locator('#laTextReview [data-action=fix]').count(),0);
 assert.equal(await p.locator('#laTextReview .primary').isDisabled(),true);
 assert.equal(await p.inputValue('#body'),'已签发\n'+text+'\n'+locked);
 assert.deepEqual(errors,[]);
 console.log('PASS Document Center → plain source → page opt-in → Word reopen → proofread/undo, respect locked attachments and final revision');
}
(async()=>{const br=await chromium.launch({headless:true,channel:'chrome'});try{await run(br)}finally{await br.close()}})().catch(e=>{console.error(e);process.exitCode=1});
