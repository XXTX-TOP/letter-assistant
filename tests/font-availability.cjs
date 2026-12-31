'use strict';
// A single in-memory session. No browser, system font scan, or user storage.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const officeFaces=require('../src/font-library');
const source=name=>fs.readFileSync(__dirname+'/../src/'+name+'.js','utf8');
const row=officeFaces.get('sunTtf'),bad=Uint8Array.of(1,2,3);
const fields=new Map(),$=id=>{
 if(!fields.has(id))fields.set(id,{hidden:true,textContent:'',options:[],add(o){this.options.push(o)}});
 return fields.get(id);
};
const seen=new Map([['letter.notice.version','test'],['letter.notice.fonts','宋体、仿宋_GB2312']]);
$('changesButton').textContent='test';
let reads=0;
const indexedDB={open(){
 const req={result:{transaction(store,mode){
  assert.equal(store,'files');assert.equal(mode,'readonly');
  const tx={objectStore:()=>({
   getAllKeys:()=>({result:[row.sha]}),
   get(k){assert.equal(k,row.sha);reads++;return {result:bad}}
  })};
  queueMicrotask(()=>tx.oncomplete());return tx;
 }}};
 queueMicrotask(()=>req.onsuccess());return req;
}};
const document=Object.assign(new EventTarget(),{head:{appendChild(){}},createElement:()=>({}),fonts:new Set()});
const window=Object.assign(new EventTarget(),{FontFace:class{constructor(){throw Error('local access denied')}}});
const env=vm.createContext({$,officeFaces,indexedDB,document,window,Option:class{},FontFace:window.FontFace,
 Uint8Array,TextDecoder,Event,setTimeout,clearTimeout,
 localStorage:{getItem:k=>seen.get(k)??null,setItem:(k,v)=>seen.set(k,v)}});
const run=code=>vm.runInContext(code,env);
async function recheckBytes(){
 // Model a readable record and then corrupt one byte without changing its
 // length or key. Only FontFace rendering is simulated. Digest checks are real.
 const {createHash,webcrypto}=require('node:crypto');
 const bytes=require('./font-permissions.cjs')('SimSun',0);
 const entry={...row,sha:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};
 const faces={...officeFaces,list:[entry],get:id=>id===entry.id?entry:null};
 const store={open(){
  const req={result:{transaction(_,mode){
   assert.equal(mode,'readonly');
   const tx={objectStore:()=>({getAllKeys:()=>({result:[entry.sha]}),get:()=>({result:bytes})})};
   queueMicrotask(()=>tx.oncomplete());return tx;
  }}};
  queueMicrotask(()=>req.onsuccess());return req;
 }};
 const doc=Object.assign(new EventTarget(),{head:{appendChild(){}},createElement:()=>({}),fonts:new Set()});
 const ui=new Map();
 const library=vm.runInNewContext(source('personal-fonts')+'\npersonalFonts',{
  $:id=>{if(!ui.has(id))ui.set(id,{options:[],add(o){this.options.push(o)}});return ui.get(id)},
  officeFaces:faces,window:{},document:doc,indexedDB:store,crypto:webcrypto,Uint8Array,Option:class{},
  FontFace:class{async load(){this.status='loaded';return this}},requestAnimationFrame:()=>1
 });
 await library.catalog();
 assert.equal(library.has(entry),false);
 assert.equal(await library.available(['宋体']),true);
 assert.equal(library.has(entry),true);assert.equal(doc.fonts.size,1);
 bytes[bytes.length-1]^=1;
 assert.equal(await library.available(['宋体']),false);
 assert.equal(library.has(entry),false);assert.equal(doc.fonts.size,0);
 assert.equal(library.cacheRejected('宋体'),true);
 assert.equal(await library.forWord(entry),undefined);
}
(async()=>{
 run([source('personal-fonts'),source('song').split("$('songFile').onchange")[0],
  source('font-availability'),'const songReady=Promise.all([loadSong(),personalFonts.activateBase()]);',source('guide')].join('\n'));
 await run('songReady');await new Promise(resolve=>setImmediate(resolve));
 const check=()=>run("fontAvailability.check(['宋体','仿宋_GB2312'])");
 const initial=Object.fromEntries(await check());
 const note=$('fontReminder'),news=$('officeNews');
 const [loaded]=await run("personalFonts.ensure(['sunTtf'])");
 const after=Object.fromEntries(await check());
 console.log(JSON.stringify({initial,after,reads,status:$('songInfo').textContent,cache:$('fontCount').textContent,
  hidden:news.hidden||note.hidden,banner:note.textContent}));
 assert.equal(loaded,false);assert.equal(reads,1);assert.deepEqual([...bad],[1,2,3]);
 assert.deepEqual(initial,{'宋体':'unconfirmed','仿宋_GB2312':'unconfirmed'});
 assert.deepEqual(after,initial);
 assert.equal(news.hidden||note.hidden||$('remindImport').hidden,false);
 assert.match(note.textContent,/未确认.*宋体.*重新导入/);
 // A resolved notice should react to a live UI change without a second font
 // scan. Dismissing it and the persisted finding are independent of UI text.
 const messages=require('../src/app-locale/labels.json'),savedMark=seen.get('letter.notice.fonts');
 const choose=(ui,column)=>{
  window.letterAppLocale={get:()=>({ui}),text:(key,fallback,values={})=>
   (messages[key]?.[column]||fallback).replace(/\{([A-Za-z]+)\}/gu,(_,k)=>String(values[k]))};
  document.dispatchEvent(new Event('la-locale-change'));
 };
 choose('pt-MO',4);
 assert.match(note.textContent,/versões.*宋体, 仿宋_GB2312.*cache.*navegador/u);
 assert.doesNotMatch(note.textContent,/未确认|undefined|\{\w+\}/u);
 choose('zh-Hant-HK',1);assert.match(note.textContent,/尚未確認.*宋体、仿宋_GB2312.*瀏覽器/u);
 choose('zh-Hant-TW',2);assert.match(note.textContent,/快取.*瀏覽器/u);
 choose('en-GB',3);assert.match(note.textContent,/versions.*cache.*browser/u);
 assert.equal(seen.get('letter.notice.fonts'),savedMark);
 assert.equal(reads,1);
 $('dismissNews').onclick();
 choose('zh-Hans-CN',0);
 assert.equal(news.hidden,true);
 delete window.letterAppLocale;
 assert.match($('songInfo').textContent,/未确认.*备用/);
 assert.doesNotMatch(note.textContent+$('songInfo').textContent,/缺失|未检出|未安装/);
 assert.notEqual(seen.get('letter.notice.fonts'),'宋体、仿宋_GB2312');
 assert.match($('fontCount').textContent,/校验失败/);
 assert.equal(run("personalFonts.has(officeFaces.get('sunTtf'))"),false);
 assert.equal(await run("personalFonts.forWord(officeFaces.get('sunTtf'))"),undefined);
 assert.equal(reads,1);
 window.FontFace=class{async load(){this.status='loaded'}};
 const hinted=await check();
 assert.equal(hinted.get('宋体'),'web');assert.equal(hinted.get('仿宋_GB2312'),'web');
 Object.defineProperty(window,'FontFace',{get(){throw Error('denied')}});
 assert.deepEqual(Object.fromEntries(await check()),initial);
 window.webkit={messageHandlers:{fontStatus:{postMessage:async()=>['SimSun','unused']}}};
 assert.deepEqual(Object.fromEntries(await check()),{'宋体':'system','仿宋_GB2312':'unconfirmed'});
 const others=await run("fontAvailability.check(['Songti SC','Sim Sun','仿宋','Letter Song','Letter Fang'])");
 assert([...others.values()].every(state=>state==='unconfirmed'));
 delete window.webkit;
 let bound=true;
 const library={async catalog(){},async available(names){
  if(names.includes('宋体'))return bound;
  bound=false;return false;
 },has:r=>bound&&r.id===row.id,cacheRejected:()=>false};
 const api=vm.runInNewContext(source('font-availability')+'\nfontAvailability',{window,officeFaces,personalFonts:library});
 assert.equal((await api.check(['SimSun'])).get('SimSun'),'library');
 assert.equal((await api.check(['SimSun','仿宋_GB2312'])).get('SimSun'),'unconfirmed');
 const ordinary=api.reminder(['宋体','仿宋_GB2312']);
 assert.match(ordinary.text,/浏览器.*未确认|未确认.*浏览器/);
 assert.doesNotMatch(ordinary.text,/未检出|缺失|未安装|重新导入/);
 assert.equal(ordinary.mark,'宋体、仿宋_GB2312');
 choose('en-US',3);
 window.webkit={messageHandlers:{saveFile:{}}};
 assert.match(api.reminder(['宋体']).text,/system.*document/u);
 window.linuxFonts={};
 assert.match(api.reminder(['宋体']).text,/embedding/u);
 assert.doesNotMatch(api.reminder(['宋体']).text,/cache/u);
 delete window.linuxFonts;
 delete window.webkit;
 delete window.letterAppLocale;
 await recheckBytes();
 console.log('PASS: blocked lookup, cache rejection, hint, native name, stale binding, ordinary reminder, changed bytes');
})().catch(err=>{console.error(err);process.exitCode=1});
