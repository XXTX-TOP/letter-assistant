'use strict';
// One focused synthetic sample per invocation. No installed browser profile,
// Word session, remote SDK, or test-only production exports.
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const mount=require('../layout/word-pane-host.cjs');
const {install,collect,audit}=require('../layout/word-date.cjs');
const [dir,key,dest,scenario]=process.argv.slice(2);
assert.ok(!scenario||['boundaries','cancel','pages'].includes(scenario),'unknown scenario');
assert.ok(dir&&dest&&['one','four'].includes(key),'replay.cjs KIT one|four EMPTY_OUTPUT');
const root=path.resolve(dir),out=path.resolve(dest),site=path.join(root,'site/word');
const original=path.join(root,'samples',key+'-original.docx');
const copy=path.join(out,key+'-reopened.docx');
const py=(file,args,input)=>execFileSync(process.env.PYTHON||'python3',
 ['-B',path.join(__dirname,file),...args],{input,encoding:'utf8'});
const doc=(op,input)=>py('documents.py',[root,key,op,copy],input);
const old='2026年12月15日',next='2026年12月16日',n=key==='one'?1:2;
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Bind the selected range to the same document tree used by the layout panel.
// Non-date text, formatting, insertion and whole-paragraph edits are forbidden.
function selectSignature(){
 const {selection:s,body,targets,ns}=mock,tail=targets.at(-1);
 const last=tail.getOoxml().value;
 const xml=new DOMParser().parseFromString(last,'application/xml');
 const nodes=[...xml.getElementsByTagNameNS(ns,'t')];
 const date=nodes.pop();
 s.text=date.textContent;
 for(const node of nodes)node.remove();
 for(const node of [...xml.getElementsByTagNameNS(ns,'br')])node.remove();
 s.getOoxml=()=>{
  date.textContent=s.text;
  return {value:new XMLSerializer().serializeToString(xml)};
 };
 s.pages.items=tail.pages.items.map(p=>({...p,height:842,width:595}));
 s.paragraphs.items[0]=Object.freeze({...s.paragraphs.items[0],alignment:'Centered',firstLineIndent:0,lineSpacing:24});
 Object.freeze(s.font);
 body.search=text=>({load(){},items:targets.flatMap((p,i)=>p.search(text).items.map(r=>({text:r.text,i})))});
 s.compareLocationWith=r=>({value:!mock.moved&&r.i===targets.length-1&&s.text===r.text?'Equal':'Unrelated'});
 s.insertText=(text,mode)=>{
  if(!s.tracked||mock.moved||mode!=='Replace')throw Error('outside selected range');
  const hits=tail.search(s.text).items;
  if(hits.length!==1)throw Error('ambiguous selection');
  hits[0].insertText(text,mode);
  mock.selectionWrites++;
  s.text=text;return s;
 };
 s.track=()=>{s.tracked=true};
 s.untrack=()=>{s.tracked=false};
}

async function open(browser,xml,run){
 const page=await browser.newPage({offline:true,serviceWorkers:'block',viewport:{width:336,height:780}});
 page.setDefaultTimeout(5800);
 const errors=[];
 try{
  const command=await mount(page,errors,{site,fromRibbon:true,openEditor:false});
  await page.evaluate(install,xml);
  await page.evaluate(selectSignature);
  const snapshot=()=>page.evaluate(()=>({
   xml:mock.xml(),writes:mock.dateWrites,selection:mock.selectionWrites,other:mock.writes,inserted:!!mock.inserted
  }));
  const before=await snapshot();
  assert.deepEqual({...before,xml:null},{xml:null,writes:[],selection:0,other:0,inserted:false});
  const result=await run(page,command,before,snapshot);
  assert.deepEqual(errors,[]);
  return result;
 }finally{await page.close()}
}

async function read(page,command,date){
 await command('letter_inspect');
 await page.locator('#inspectData').waitFor({state:'visible'});
 assert.equal(await page.isVisible('#selectionEditor'),false);
 assert.match(await page.innerText('#inspectPages'),new RegExp('第 '+n+' 页'));
 assert.ok((await page.textContent('#inspectXML')).includes(date));
 assert.match(await page.innerText('#inspectFont'),/仿宋_GB2312/);
 await page.getByRole('button',{name:'重新读取选区'}).click();
 await page.waitForFunction(s=>document.querySelector('#inspectStatus').textContent.includes('已选 '+s),date.length);
 await command('letter_layout');
 const report=await collect(page,'normal');
 assert.equal(report.pages,n);
 assert.equal(report.sign.state,'together');
 assert.deepEqual(report.sign.pages,[n]);
 return report;
}

async function exercise(page,command,before,snapshot){
 const proof=await read(page,command,old);
 assert.deepEqual(await snapshot(),before);
 await command('letter_selection');
 const click=name=>page.getByRole('button',{name,exact:true}).click();
 await click('连接所选文字');
 const field=page.getByLabel('选中文字',{exact:true});
 assert.equal(await field.inputValue(),old);
 assert.equal(await field.isEditable(),false);
 await click('预览日期修改');
 await click('取消修改');
 assert.match(await page.innerText('#reviewStatus'),/已取消/);
 // Wait past the production editor's debounce. Absence of immediate writes
 // alone would not establish that cancellation is safe.
 await page.waitForTimeout(310);
 assert.deepEqual(await snapshot(),before);
 await click('预览日期修改');
 await page.evaluate(()=>{mock.moved=true});
 await click('确认只改落款日期');
 await page.waitForFunction(()=>document.querySelector('#reviewStatus').textContent.includes('未能核对'));
 await page.waitForTimeout(310);
 assert.deepEqual(await snapshot(),before);
 await page.evaluate(()=>{mock.moved=false});
 await click('预览日期修改');
 assert.deepEqual(await snapshot(),before);
 await click('确认只改落款日期');
 await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('已同步到当前 Word 文档'));
 const after=await snapshot();
 const last=await page.evaluate(()=>mock.targets.length-1);
 assert.deepEqual(after,{xml:before.xml.replace(old,next),writes:[{i:last,old,value:next}],selection:1,other:0,inserted:false});
 const check=JSON.parse(doc('save',after.xml));
 return {proof,check,last,route:page.url(),writes:after.writes,commands:await page.evaluate(()=>mock.handlers.size)};
}

async function main(){
 py('candidate.py',['check',root]);
 const manifest=hash(path.join(site,'manifest.xml'));
 const assets=hash(path.join(root,'candidate.json'));
 const xml=doc('xml');
 fs.mkdirSync(out,{recursive:true});
 if(!scenario)assert.ok(!fs.existsSync(copy),'choose an unused output path');
 const executablePath=process.env.LA_HEADLESS_SHELL;
 if(executablePath)assert.match(path.basename(executablePath),/^chrome-headless-shell(?:\.exe)?$/);
 const browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']});
 try{
  if(scenario){
   const check=require('./negative.cjs');
   const report=await check({scenario,key,xml,browser,open,install,selectSignature,collect});
   const data={mode:'offline mock Office.js',actualWordAddinTested:false,case:key,scenario,
    manifestSHA256:manifest,assetIndexSHA256:assets,browser:browser.version(),report};
   fs.writeFileSync(path.join(out,key+'-'+scenario+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
   console.log(scenario,JSON.stringify(report));return;
  }
  const first=await open(browser,xml,exercise);
  // Reopen the actual persisted file in a new context with no retained JS state.
  const reopened=await open(browser,doc('reopen'),async(page,command,before,snapshot)=>{
   assert.equal(page.url(),first.route);
   const proof=await read(page,command,next);
   assert.deepEqual(proof,first.proof);
   const delta=await audit(page,fs.readFileSync(original),fs.readFileSync(copy),first.last);
   await command('letter_edit');
   await page.waitForFunction(()=>document.querySelector('#documentKind').textContent==='工作联系函');
   const value=name=>page.getByLabel(name,{exact:true}).inputValue();
   assert.equal(await value('文件编号'),first.check.number);
   assert.equal(await value('发文时间'),first.check.issue);
   assert.equal(await value('落款日期'),next);
   assert.deepEqual(await snapshot(),before);
   return {proof,delta};
  });
  assert.equal(manifest,hash(path.join(site,'manifest.xml')));
  assert.equal(hash(original),first.check.beforeSHA256);
  assert.equal(hash(copy),first.check.afterSHA256);
  const result={mode:'offline mock Office.js',installed:false,actualWordAddinTested:false,
   browser:browser.version(),manifestSHA256:manifest,assetIndexSHA256:assets,inspectWrites:0,cancelWrites:0,movedRangeWrites:0,
   confirmedSelectionWrites:1,otherWrites:0,reopenedWrites:0,referencePartsIdentical:true,...first,reopened};
  fs.writeFileSync(path.join(out,key+'-replay.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log(key,first.commands,'bindings. Mock selection, inspect, cancel, stale target, confirm, reopen, compare OK');
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1});
