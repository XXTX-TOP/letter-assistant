// Exercise the actual diagnostic centre callbacks without opening a window.
'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const nodes=new Map(),exportsMade=[],tabs=new Map();
const byId=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
function element(){
 return {style:{},value:'',options:[{}],children:[],add(){},setAttribute(){},addEventListener(){},
  showModal(){this.open=true},querySelectorAll(){return Array.from(tabs.values())},replaceChildren(){this.children=[]},
  append(...items){this.children.push(...items)},child(){const el=element();this.children.push(el);return el},
  createTHead(){return this.child()},createTBody(){return this.child()},insertRow(){return this.child()},insertCell(){return this.child()}};
}
function flatten(el){return [el.textContent,...el.children.map(flatten)].join(' ')}
for(const tab of ['events','incident','chains','daily','issues','profile','diagnosis'])tabs.set(tab,{...element(),dataset:{logtab:tab}});
const ctx=vm.createContext({navigator:{platform:'MacIntel'},performance,Blob,Option:function(){},
 setTimeout:()=>1,clearTimeout(){},window:{addEventListener(){}},confirm:()=>true,
 document:{getElementById:byId,createElement:element,body:element(),addEventListener(){}},
 download:blob=>exportsMade.push(blob)});
for(const file of ['diagnostics','log-ui'])vm.runInContext(fs.readFileSync('src/'+file+'.js','utf8'),ctx);
const log=ctx.letterLog;
(async()=>{
 byId('logButton').onclick();
 byId('logMode').value='1';byId('logScope').value='补全';byId('logMode').onchange();
 assert(!byId('logExtend').hidden);const end=log.until;
 byId('logExtend').onclick();assert.equal(log.until,end+600000);
 const t=log.beginActivity('form');
 t.step('CP_SHOWN','choose','none',1,15);t.step('CP_ACCEPT','choose','explicit');t.step('CP_FILTER','choose','guard');
 tabs.get('chains').onclick();
 const table=()=>flatten(byId('logList'));
 assert.match(table(),/前文保护/);assert.match(table(),/模型选词/);
 assert.match(table(),/CP_SHOWN · #/);
 assert.doesNotMatch(table(),/\b(CP_[A-Z_]+) · \1\b/);
 byId('logFind').value=String(log.report().proof[0].trace);byId('logFind').oninput();
 assert.match(table(),/明确采纳/);byId('logFind').value='';
 tabs.get('daily').onclick();await new Promise(r=>setImmediate(r));
 assert.match(table(),/100\.0%/);assert.match(table(),/P99/);assert.match(table(),/16 ms/);
 assert.match(table(),/仅为内存/);
 byId('logHistoryExport').onclick();
 const daily=await exportsMade[0].text();
 const day=JSON.parse(daily).days[0];assert(day.counts.length>=3);
 assert(!/session|trace|path|candidate|prompt|prefix|suffix|stack/.test(daily));
 byId('logDay').value='-999';
 byId('logHistoryExport').onclick();
 assert.equal(exportsMade.length,1,'an expired selection must not export all available days');
 tabs.get('profile').onclick();assert.match(table(),/15\.00/);
 console.log('PASS synthetic panel history, extension, chain search, adoption %, exact vs bucket, offline export');
})().catch(error=>{console.error(error);process.exitCode=1});
