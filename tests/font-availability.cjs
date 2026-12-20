'use strict';
// One synthetic browser session. Use the real cache reader and reminder,
// without opening a browser, reading system fonts or mutating a user store.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const officeFaces=require('../src/font-library'),letterSfnt=require('../src/font-sfnt');
const source=name=>fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8');
const key=officeFaces.get('sunTtf').sha,bad=Uint8Array.of(1,2,3);
const seen=new Map([['letter.notice.version','test'],['letter.notice.fonts.2','宋体、仿宋_GB2312']]);
const fields=new Map(),$=id=>{
 if(!fields.has(id))fields.set(id,{hidden:true,textContent:'',options:[],add(o){this.options.push(o)}});
 return fields.get(id);
};
$('changesButton').textContent='test';
let reads=0;
const indexedDB={open(){
 const req={result:{transaction(store,mode){
  assert.equal(store,'files');assert.equal(mode,'readonly');
  const tx={objectStore:()=>({
   getAllKeys:()=>({result:[key]}),
   get(k){assert.equal(k,key);reads++;return {result:bad}}
  })};
  queueMicrotask(()=>tx.oncomplete());return tx;
 }}};
 queueMicrotask(()=>req.onsuccess());return req;
}};
const document=Object.assign(new EventTarget(),{head:{appendChild(){}},createElement:()=>({}),fonts:new Set()});
const window=Object.assign(new EventTarget(),{FontFace:class{constructor(){throw Error('local access unavailable')}}});
const env=vm.createContext({$,officeFaces,letterSfnt,indexedDB,document,window,Option:class{},originalFace:null,
 FontFace:window.FontFace,Uint8Array,TextDecoder,Event,setTimeout,clearTimeout,
 localStorage:{getItem:k=>seen.get(k)??null,setItem:(k,v)=>seen.set(k,v)}});
const run=code=>vm.runInContext(code,env);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
// Exercise the real strict preflight with in-memory font metadata. There
// are no font or DOCX bytes here. A rejected export must not reach write().
async function strictGate(){
 const title={type:'p',role:'title',text:'标题'},body={type:'p',role:'body',text:'正文'};
 const draft={project:true,family:'仿宋_GB2312',items:[title,body]};
 const element=()=>({dataset:{},append(){},replaceChildren(){},setAttribute(){},scrollIntoView(){}});
 const nodes=new Map(),get=id=>{
  if(!nodes.has(id))nodes.set(id,element());
  return nodes.get(id);
 };
 get('proofStrict').checked=get('proofRights').checked=true;
 get('sheets').querySelectorAll=selector=>[selector==='.docP.docMainTitle'?title:body];
 const dom={body:{classList:{contains:()=>false}},fonts:{ready:Promise.resolve()},createElement:element,
  addEventListener(){},createTreeWalker(node){
   const leaves=[{parentNode:node,data:node.text}];return {nextNode:()=>leaves.pop()};
  }};
 let restricted=false,fallback=false,writes=0;
 const fonts={serial:0,strip:x=>x,bound(name){
  const fsType=restricted&&name===draft.family?2:0;
  const meta={family:[name],postscript:name,fsType,...letterSfnt.embedding(fsType),match:target=>name===target,
   missing:text=>text.includes('𠮷')?{count:1,examples:['U+20BB7']}:{count:0,examples:[]}};
  return {meta,name,hash:'synthetic',known:!fallback,origin:fallback?'open':'import'};
 }};
 const api=vm.runInNewContext(source('font-roles')+'\n'+source('font-proof')+'\n;({fontRoles,fontProof})',{
  document:dom,$:get,officeFaces,fontSources:fonts,NodeFilter:{SHOW_TEXT:4},revision:1,projectUI:{},
  MutationObserver:class{observe(){}},getComputedStyle:n=>({fontFamily:n===title?'宋体':draft.family}),
  DOMException,clearTimeout,personalFonts:{recheck:async()=>{}},exportThread:{write(){writes++}}
 });
 assert.equal((await api.fontRoles.inspect(draft)).ready,true);
 async function reject(reason){
  const plan=await api.fontRoles.inspect(draft);
  assert.match(plan.roles.body.issues.join(' '),reason);
  await assert.rejects(api.fontProof.write(draft,'strict'),{name:'AbortError'});
  assert.equal(get('proofBadge').textContent,'精确导出已停止');
  assert.equal(writes,0);
 }
 body.text+='𠮷';await reject(/U\+20BB7/);
 body.text='正文';restricted=true;await reject(/嵌入权限/);
 restricted=false;fallback=true;await reject(/备用字库/);
 console.log('Strict gate rejected missing glyph, restricted embedding and fallback. Writer calls:',writes);
}
(async()=>{
 run(source('font-sources')+'\n'+source('personal-fonts')+'\n'+source('font-availability')+
  '\nconst songReady=personalFonts.activateBase();\n'+source('guide'));
 await run('songReady');await tick();
 const check=()=>run("fontAvailability.check(['宋体','仿宋_GB2312'])");
 const result=Object.fromEntries(await check());
 assert.deepEqual(result,{'宋体':'unconfirmed','仿宋_GB2312':'unconfirmed'});
 assert.equal(reads,1);assert.deepEqual([...bad],[1,2,3]);
 assert.match($('fontCount').textContent,/校验失败/);
 const note=$('fontReminder'),news=$('officeNews');
 console.log(JSON.stringify({result,reads,cache:$('fontCount').textContent,hidden:news.hidden||note.hidden,banner:note.textContent}));
 // A later read may invalidate the first binding while a second name is
 // being checked. Neither a stale answer nor a browser hint verifies bytes.
 let bound=true,fang=false;
 const sources={current:null};
 const library={
  async catalog(){},
  cacheRejected:()=>false,hasOriginalFang:()=>fang,
  async available(names){
   if(names.includes('宋体'))return bound;
   bound=false;return false;
  },
  has:row=>bound&&row.id==='sunTtf'
 };
 const availability=vm.runInNewContext(source('font-availability')+'\nfontAvailability',
  {window,officeFaces,letterSfnt,personalFonts:library,fontSources:sources});
 assert.equal((await availability.check(['SimSun'])).get('SimSun'),'library');
 const stale=await availability.check(['SimSun','仿宋_GB2312']);
 console.log('Revoked while checking:',stale.get('SimSun'));
 assert.equal(stale.get('SimSun'),'unconfirmed');
 assert.equal(news.hidden||note.hidden,false,'an old generic notice hid a new cache verification failure');
 assert.match(note.textContent,/未确认/);assert.match(note.textContent,/宋体.*重新导入/);
 assert.doesNotMatch(note.textContent,/未检出|未安装|未检测到|已核验/);
 assert.equal($('remindImport').hidden,false);
 assert.equal(seen.get('letter.notice.version'),'test');
 assert.notEqual(seen.get('letter.notice.fonts.2'),'宋体、仿宋_GB2312');
 $('dismissNews').onclick();document.dispatchEvent(new Event('la-font-change'));await tick();
 assert(news.hidden);
 const ordinary=availability.reminder();
 assert.equal(ordinary.mark,'宋体、仿宋_GB2312');
 assert.match(ordinary.text,/未确认.*浏览器/);
 assert.doesNotMatch(ordinary.text,/未检出|未安装|重新导入/);
 sources.current={known:false};fang=true;
 assert.equal(availability.reminder().mark,'宋体');
 sources.current={known:true};
 assert.equal(availability.reminder().text,'');
 const substitutes=await availability.check(['Songti SC','仿宋','Letter Song','Letter Fang']);
 assert([...substitutes.values()].every(status=>status==='unconfirmed'));
 // A positive browser hint is only a name. Denied access to the name
 // or store must still return a result, and must not erase other hints.
 window.FontFace=class{async load(){this.status='loaded'}};
 const names=['宋体','SimSun','仿宋_GB2312','仿宋','Songti SC','Letter Song'];
 const hinted=await run('fontAvailability.check('+JSON.stringify(names)+')');
 assert(names.every(name=>hinted.get(name)==='web'));
 library.available=async()=>{throw Error('blocked read')};
 assert.equal((await availability.check(['宋体'])).get('宋体'),'web');
 Object.defineProperty(window,'FontFace',{get(){throw Error('denied')}});
 assert.deepEqual(Object.fromEntries(await check()),result);
 library.catalog=async()=>{throw Error('unreadable')};
 window.webkit={messageHandlers:{fontStatus:{postMessage:async()=>['SimSun','unused']}}};
 const native=await availability.check(['宋体','仿宋_GB2312']);
 assert.deepEqual(Object.fromEntries(native),{'宋体':'system','仿宋_GB2312':'unconfirmed'});
 console.log('Browser name only, blocked access, native names and stale bindings checked.');
 await strictGate();
})().catch(err=>{console.error(err);process.exitCode=1});
