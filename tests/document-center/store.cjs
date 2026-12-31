'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../../src/document-center/store.js'),'utf8');
const project=require('../../src/project.js'),contract=require('../../src/contract.js'),letter=require('../../src/letter.js');
const LETTER='bfwy.letter.draft.1',P='bfwy.project.document.1.',SHELF='bfwy.draft.recent.1',META='bfwy.document.center.1',PHOTO='bfwy.photo-drafts.1';
const json=JSON.stringify,portable=v=>JSON.parse(json(v));
function memory(){
 const map=new Map(),writes=[],reads=[];
 return {
  map,writes,reads,get length(){return map.size},key:i=>Array.from(map.keys())[i],
  getItem(k){reads.push(k);return map.get(k)??null},
  setItem(k,v){writes.push(k);if(this.deny)throw Error('quota');map.set(k,v)}
 };
}
function env(storage,extra={}){
 const attempts=[];
 const outbound=()=>{attempts.push(true);throw Error('Unexpected network request')};
 const sandbox={crypto:webcrypto,TextEncoder,setTimeout,clearTimeout,fetch:outbound,WebSocket:outbound,
  XMLHttpRequest:outbound,navigator:{sendBeacon:outbound},...extra};
 vm.createContext(sandbox);vm.runInContext(code,sandbox);
 const open=options=>sandbox.createLetterCenterStore({storage,...options});
 return {sandbox,attempts,open};
}
const blank=()=>({...letter.defaults(),version:1,level:'普通',embed:true,sync:true,blocks:[]});
const draft=(title='演示主题',body='未许可传出的合成正文')=>({...blank(),subject:title,body});
const shelved=(d,time=100,reason='手动保存')=>({raw:json(d),label:'未使用的旧显示名',time,reason});
const stale=async p=>assert.rejects(p,e=>e.code==='STALE');
const uuid='3d140a26-301a-409f-8141-596dc414d358';

test('cold view reads only the known local keys, suppresses untouched seeded forms, refreshes after editor load',async()=>{
 const s=memory(),{open,sandbox,attempts}=env(s),store=open();
 s.map.set(LETTER,json(blank()));
 const kinds=['会议通知','人员分工','工作日报','整改通知书','项目请示','户内整改日报','工程维改工作报告','承接查验及整改进度汇报',
  '工程整改进度汇报（集团版）','电梯保养通知','全域消杀温馨提示','节假日装修停工通知','装修用水防渗漏温馨提示','装修施工温馨提示',
  '印发通知','会议纪要'];
 for(const k of kinds)s.map.set(P+k,json(project.normalize(project.blank(k))));
 for(const type of ['service','pump','sump']){
  const d=project.blank('项目合同');d.contract=contract.blank(type);
  s.map.set(P+d.kind+'.'+type,json(project.normalize(d)));
 }
 for(const k of ['unrelated',P+'last',P+'profiles',P+'项目合同.last'])s.map.set(k,'private');
 s.map.set(SHELF,json([shelved(blank())]));
 assert.equal((await store.list()).length,0);
 assert.deepEqual(portable(store.status()),{persistent:true,issues:[]});
 assert.equal(await store.recordSave(LETTER,s.map.get(LETTER)),null);
 assert.deepEqual(s.writes,[]);
 assert.ok(!s.reads.some(k=>s.map.get(k)==='private'));
 const q=project.blank('户内整改日报');q.daily.project='虚构园区';
 s.map.set(P+q.kind,json(project.normalize(q)));
 const d=project.blank('会议通知');d.body+='\n补充合成议程。';s.map.set(P+d.kind,json(d));
 const rows=await store.list();
 assert.equal(rows.length,2);
 assert.equal(rows.find(x=>x.kind===q.kind).project,'虚构园区');
 assert.ok(rows.every(r=>r.source==='recovery'&&r.accessed===0&&r.modified===0));
 sandbox.projectDocs=project;sandbox.projectContract=contract;
 assert.deepEqual(portable(await store.list()),portable(rows));
 assert.deepEqual(attempts,[]);
});

test('center refresh reuses verified shelf labels, never a body, pin or timestamp from an older row',async()=>{
 const s=memory();
 const one=shelved(draft('合成甲','甲'.repeat(2304)),102);
 const two=shelved(draft('合成乙','乙'.repeat(2304)),101);
 const three=shelved(draft('合成丙','丙'.repeat(2304)),103);
 const bodies=new Set([one.raw,two.raw,three.raw]);
 let parses=0,checks=0;
 const {open,sandbox}=env(s,{
  JSON:{stringify:json,parse(raw){if(bodies.has(raw))parses++;return JSON.parse(raw)}},
  crypto:{subtle:{digest(name,bytes){checks++;return webcrypto.subtle.digest(name,bytes)}}}
 });
 const store=open();
 s.map.set(SHELF,json([one,two,three]));
 const original=portable(await store.list());
 assert.equal(original.length,3);assert.equal(parses,3);
 parses=checks=0;
 s.map.set(SHELF,json([three,two,one]));
 const refreshed=portable(await store.list());
 assert.deepEqual(refreshed,original);
 assert.equal(parses,0,'unchanged bodies should not be parsed again');
 assert.equal(checks,3,'each shelf body must still be verified');
 const before=original.find(r=>r.title==='合成乙');
 const changed=shelved(draft('合成丁','丁'.repeat(2304)),101);
 assert.equal(changed.raw.length,two.raw.length);
 bodies.add(changed.raw);
 s.map.set(SHELF,json([three,changed,one]));
 const update=await store.list();
 assert.equal(parses,1,'only one changed label needs to be derived');
 await stale(store.resolve(before.id,before.version));
 const current=update.find(r=>r.title==='合成丁');
 assert.equal((await store.resolve(current.id,current.version)).body,'丁'.repeat(2304));
 assert.equal(parses,2,'a real open must read the current body');
 const unpinned={...changed,reason:'自动保存'};
 s.map.set(SHELF,json([unpinned]));
 const [automatic]=await store.list();
 assert.equal(automatic.pinned,false);
 s.map.set(SHELF,json([{...changed,time:104}]));
 const [retimed]=await store.list();
 assert.equal(retimed.pinned,true);assert.equal(retimed.modified,104);
 assert.notEqual(retimed.version,current.version);
 await stale(store.resolve(current.id,current.version));
 const prior=parses;
 sandbox.projectDocs=project;
 await store.list();
 assert.equal(parses,prior+1,'metadata from another template library was not reused');
 s.map.set(SHELF,json([{...one,raw:'{}'},three]));
 assert.equal((await store.list()).length,1);
 assert.ok(store.status().issues.includes('shelfInvalid'));
 assert.equal(s.writes.length,0,'refreshing or reading must leave storage untouched');
});

test('manual and recovery versions are distinct, duplicated shelf contents collapse, changed slots are never opened',async()=>{
 const s=memory(),{open,attempts}=env(s),store=open();
 const d=draft(),before=json(d),next=json(draft('另一个版本'));
 s.map.set(LETTER,before);
 s.map.set(SHELF,json([shelved(d,90),shelved(d,120),shelved(draft('保存的另一稿'),100,'替换前')]));
 const rows=await store.list();
 assert.equal(rows.length,3);
 assert.equal(new Set(rows.map(r=>r.id)).size,3);
 assert.equal(rows[0].source,'shelf');assert.equal(rows[0].pinned,true);
 assert.equal(rows[0].modified,120);assert.equal(rows[0].accessOrigin,'saved');
 assert.equal(rows[1].pinned,false);
 assert.ok(rows.every(r=>/^[rs]-[0-9a-f]{64}$/.test(r.id)&&/^[0-9a-f]{64}$/.test(r.version)));
 assert.ok(!json(rows).includes(d.body));assert.deepEqual(s.writes,[]);
 const r=rows.find(x=>x.source==='recovery');
 assert.deepEqual(portable(await store.resolve(r.id,r.version)),d);
 assert.deepEqual(portable(await store.resolve(rows[0].id,rows[0].version)),d);
 s.map.set(LETTER,next);
 await stale(store.resolve(r.id,r.version));await stale(store.toggle(r.id,r.version));await stale(store.touch(r.id,r.version));
 assert.equal(await store.recordSave(LETTER,before),null);
 const fresh=await store.recordSave(LETTER,next,340);
 assert.equal(fresh.id,r.id);assert.notEqual(fresh.version,r.version);
 assert.equal(fresh.accessed,340);assert.equal(fresh.modified,340);
 await stale(store.resolve(fresh.id));await stale(store.resolve(fresh.id,r.version));
 s.map.set(SHELF,json([shelved(d,210)]));
 await stale(store.resolve(rows[0].id,rows[0].version));
 s.map.delete(LETTER);await stale(store.resolve(fresh.id,fresh.version));
 assert.ok(s.writes.every(k=>k===META));assert.deepEqual(attempts,[]);
});

test('visit and star persist, history clearance survives restart without removing originals',async()=>{
 const s=memory(),{open}=env(s);let tick=800;
 const start=()=>open({now:()=>tick});
 const a=start(),old=draft(),raw=json(old),shelf=json([shelved(old),shelved(draft('只读初稿'),150)]);
 s.map.set(SHELF,shelf);s.map.set(LETTER,raw);
 const saved=await a.recordSave(LETTER,raw,200);
 const first=(await a.list()).find(r=>r.modified===100);
 assert.equal(await a.toggle(first.id),true);
 assert.equal((await a.touch(first.id,first.version)).accessOrigin,'opened');
 const b=start(),ordered=await b.list();
 assert.equal(ordered[0].id,first.id);assert.equal(ordered[0].accessed,800);assert.equal(ordered[0].favorite,true);
 assert.equal(ordered[1].id,saved.id);
 assert.ok(!s.map.get(META).includes(old.subject)&&!s.map.get(META).includes(old.body));
 tick=900;assert.equal(await b.clearHistory(),true);
 const c=start(),cleared=await c.list();
 assert.equal(cleared.length,3);assert.ok(cleared.every(r=>r.accessed===0&&r.accessOrigin==='none'));
 assert.ok(cleared.find(r=>r.id===first.id).favorite);assert.equal(s.map.get(LETTER),raw);assert.equal(s.map.get(SHELF),shelf);
 tick=950;await a.touch(saved.id,saved.version);
 const listed=await c.list();assert.equal(listed.filter(r=>r.accessed).length,1);assert.equal(listed[0].accessed,950);
 assert.equal(await a.toggle(first.id,first.version),false);
});

function photoDB(headers,events){
 return {
  databases:async()=>[{name:PHOTO}],
  open(name){
   events.push(name);
   const req={result:{
    objectStoreNames:{contains:key=>key==='heads'},close(){events.push('close')},
    transaction(keys,mode){
     events.push(Array.from(keys).join(',')+' '+mode);
     const tx={objectStore(key){return {get(id){
      events.push(key+' get '+id);queueMicrotask(()=>tx.oncomplete());
      return {result:headers.find(h=>h.id===id)};
     },getAll(query,count){
      events.push(key+' '+count);queueMicrotask(()=>tx.oncomplete());return {result:headers.slice(0,count)};
     }}}};
     return tx;
    }
   }};
   queueMicrotask(()=>req.onsuccess());return req;
  }
 };
}
test('cold photo list reads bounded headers only, verifies pinned and active versions via the original reader',async()=>{
 const s=memory(),events=[],read=[],body=draft(),rev='a'.repeat(64);
 const h={id:'work:工作联系函',revision:rev,kind:'工作联系函',time:120,pinned:false,label:'带图合成稿',photos:['b'.repeat(64)]};
 const headers=[h,{...h,id:'pin:1-22-333-4444',time:128,pinned:true}];
 s.map.set(LETTER,json(body));s.map.set(PHOTO+'.active.'+h.kind,rev);
 const {open,sandbox}=env(s,{indexedDB:photoDB(headers,events)}),store=open();
 const rows=await store.list();
 assert.equal(rows.length,2);assert.ok(rows.every(r=>r.source==='photo'));assert.equal(rows[0].pinned,true);
 assert.deepEqual(events,[PHOTO,'heads readonly','heads 193','close']);
 assert.ok(!json(rows).includes(h.photos[0]));
 const r=rows[1];await assert.rejects(store.resolve(r.id,r.version),e=>e.code==='NOT_READY');
 sandbox.photoDrafts={read:async(id,expected)=>{read.push([id,expected]);return body}};
 assert.deepEqual(portable(await store.resolve(r.id,r.version)),body);
 assert.deepEqual(read,[[h.id,rev]]);
 sandbox.photoDrafts.read=async()=>{h.revision='b'.repeat(64);return body};
 await stale(store.resolve(r.id,rev));
 await stale(store.resolve(r.id,rev));
 headers.pop();await stale(store.resolve(rows[0].id,rev));
 assert.deepEqual(s.writes,[]);
});

test('missing photo database is never created, failures do not remove accessible text drafts',async()=>{
 const s=memory();s.map.set(LETTER,json(draft()));
 let opens=0;
 const {open}=env(s);
 const store=open({indexedDB:{databases:async()=>[],open(){opens++}}});
 assert.equal((await store.list()).length,1);assert.equal(opens,0);
 const failed=open({listPhotos:async()=>{throw Error('denied')}});
 assert.equal((await failed.list()).length,1);assert.ok(failed.status().issues.includes('photoUnavailable'));
});

test('external references contain exact UUIDs and names only, clear drops unstarred links',async()=>{
 const s=memory(),{open}=env(s),store=open({now:()=>340});
 const record={uuid,format:'DOCX',title:'演示材料.docx',modified:120,path:'/private/should-not-appear',body:'never stored'};
 const a=await store.rememberFile(record);
 assert.deepEqual(portable(await store.resolve(a.id,a.version)),{external:true,uuid,format:'docx'});
 await store.toggle(a.id,a.version);
 await store.rememberFile({...record,uuid:'d'+uuid.slice(1),title:'临时材料.docx'});
 for(const bad of [{uuid:'../bad'},{title:'C:\\private'},{title:'/private/file'},{title:'bad\nname'},{kind:'file://private'},{format:'x/xx'}]){
  await assert.rejects(store.rememberFile({...record,...bad}),e=>e.code==='INVALID');
 }
 assert.ok(!s.map.get(META).includes('private')&&!s.map.get(META).includes(record.body));
 await store.clearHistory();
 const reopened=open(),rows=await reopened.list();
 assert.equal(rows.length,1);assert.equal(rows[0].accessed,0);assert.ok(rows[0].favorite);
 await reopened.rememberFile({...record,missing:true});
 await assert.rejects(reopened.resolve(a.id,a.version),e=>e.code==='MISSING');
 await reopened.rememberFile({...record,modified:180});
 await stale(reopened.resolve(a.id,a.version));
});

test('blocked storage, full quota, corrupted data and over-budget keys fail locally',async()=>{
 const s=memory();s.map.set(SHELF,json([shelved(draft())]));s.deny=true;
 const {open,attempts}=env(s),a=open();
 const row=(await a.list())[0];
 assert.equal(await a.toggle(row.id),true);
 assert.ok((await a.list())[0].favorite);
 assert.equal(a.status().persistent,false);assert.ok(a.status().issues.includes('quota'));
 assert.equal(await a.clearHistory(),false);assert.equal((await a.list())[0].accessed,0);
 assert.equal(s.map.has(META),false);
 const denied=open({storage:null});assert.equal((await denied.list()).length,0);assert.equal(denied.status().persistent,false);
 await denied.rememberFile({uuid,format:'json',title:'调试稿.json'});
 assert.equal((await denied.list()).length,1);
 const invalid=memory();invalid.map.set(META,'not metadata');invalid.map.set(LETTER,'{');invalid.map.set(SHELF,'[{}]');
 const c=open({storage:invalid});assert.equal((await c.list()).length,0);assert.equal(c.status().persistent,false);
 await c.clearHistory();assert.equal(invalid.map.get(META),'not metadata');
 let lookups=0;
 const bounded=open({storage:{length:10000000,key(){lookups++;return 'foreign'},getItem(){return null}}});
 await bounded.list();assert.equal(lookups,2048);assert.ok(bounded.status().issues.includes('truncated'));
 assert.deepEqual(attempts,[]);
});

test('automatic replacement snapshots collapse against recovery while explicit retained versions stay distinct',async()=>{
 const s=memory(),{open}=env(s),d=draft(),store=open();
 s.map.set(LETTER,json(d));s.map.set(SHELF,json([shelved(d,150,'替换前')]));
 const only=await store.list();assert.equal(only.length,1);assert.equal(only[0].source,'recovery');
 s.map.set(SHELF,json([shelved(d,170,'另存时')]));
 const both=await store.list();assert.equal(both.length,2);assert.ok(both[0].pinned);
});

test('the original slot is checked again after asynchronous work, including successful save callbacks',async()=>{
 const s=memory(),a=json(draft()),b=json(draft('第二版本'));
 let replace=false;
 const crypto={subtle:{async digest(method,input){
  const result=await webcrypto.subtle.digest(method,input);
  if(replace){replace=false;s.map.set(LETTER,b)}
  return result;
 }}};
 const store=env(s,{crypto}).open();
 s.map.set(LETTER,a);
 const row=(await store.list())[0];
 replace=true;await stale(store.resolve(row.id,row.version));
 s.map.set(LETTER,a);
 replace=true;assert.equal(await store.recordSave(LETTER,a),null);
 assert.deepEqual(s.writes,[]);
 s.map.set(LETTER,a);
 const key=PHOTO+'.active.工作联系函';s.map.set(key,'c'.repeat(64));
 const shadow=env(s).open({listPhotos:async()=>[{kind:'工作联系函',id:'work:工作联系函',revision:'c'.repeat(64),pinned:false,time:300}]});
 const hidden=await shadow.list();assert.equal(hidden.length,1);assert.equal(hidden[0].source,'photo');
 const recovery=env(s).open({listPhotos:async()=>[]});
 const fallback=(await recovery.list())[0];
 assert.deepEqual(portable(await recovery.resolve(fallback.id,fallback.version)),draft());
});

test('clearing a future-dated old save still works after a clock correction, new saves remain usable',async()=>{
 const s=memory(),{open}=env(s),older=shelved(draft(),800);
 s.map.set(SHELF,json([older]));
 const store=open({now:()=>450});
 await store.list();await store.clearHistory();
 const resumed=open({now:()=>460});
 assert.equal((await resumed.list())[0].accessed,0);
 s.map.set(SHELF,json([older,shelved(draft('新保存'),950)]));
 const rows=await resumed.list();assert.equal(rows[0].accessed,950);assert.equal(rows[1].accessed,0);
});

test('older storage implementations abort a fresh database upgrade without creating any stores',async()=>{
 const events=[];
 const indexedDB={open(name){
  events.push(name);
  const req={transaction:{abort(){events.push('abort')}}};
  queueMicrotask(()=>req.onupgradeneeded());return req;
 }};
 const store=env(memory(),{indexedDB}).open();
 assert.equal((await store.list()).length,0);assert.deepEqual(events,[PHOTO,'abort']);
 assert.deepEqual(portable(store.status().issues),[]);
});

test('equal timestamp opens preserve chronology across restart without a star reordering it',async()=>{
 const s=memory(),{open}=env(s),store=open({now:()=>650});
 s.map.set(SHELF,json([shelved(draft('第一稿'),100),shelved(draft('第二稿'),110)]));
 const [a,b]=await store.list();
 await store.touch(a.id);await store.touch(b.id);await store.toggle(a.id);
 const rows=await open().list();assert.equal(rows[0].id,b.id);assert.equal(rows[1].favorite,true);
});

test('overlapping writer receipts retain only a verified live document star',async()=>{
 for(const scenario of ['rapid','committed','new','cut','unstar','stale']){
  const s=memory(),tasks=[];
  s.removeItem=k=>s.map.delete(k);
  const {open,sandbox}=env(s,{localStorage:s,filing:{},pending:task=>tasks.push(task),
   dispatchRules:{ensure(ok,message){assert.ok(ok,message)}}});
  const read=name=>fs.readFileSync(path.join(__dirname,'../../src/'+name+'.js'),'utf8');
  const home=read('document-center/home'),store=sandbox.store=open();
  const start=home.indexOf('function saved(key,raw,prior)'),end=home.indexOf('// File objects are session-scoped',start);
  assert.ok(start>0&&end>start);
  sandbox.letterDocumentCenter=vm.runInContext('let activeSave;'+home.slice(start,end)+';({saved})',sandbox);
  const writer=vm.runInContext(read('photo-drafts')+';photoDrafts',sandbox);
  const kind='工作联系函',encode=body=>json(draft('相同主题',body));
  const save=body=>writer.saveText(kind,LETTER,encode(body));
  s.map.set(LETTER,encode('甲'));
  const original=(await store.list())[0];
  await store.toggle(original.id,original.version);
  if(scenario==='stale')s.map.set(LETTER,encode('非原收藏内容'));
  writer.watchText(kind,LETTER,s.map.get(LETTER),scenario!=='new');
  if(scenario==='committed'){
   // A writer can act between the synchronous metadata commit and Promise.then.
   const set=s.setItem;
   s.setItem=function(k,v){
    set.call(s,k,v);
    if(k===META){this.setItem=set;queueMicrotask(()=>save('丙'))}
   };
  }
  if(scenario==='unstar')await store.toggle(original.id,original.version);
  save('乙');
  if(scenario==='cut')writer.restoredLetter(false);
  if(scenario!=='committed'){save('乙二');save('丙')}
  for(const task of tasks)await task;
  assert.ok(tasks.length>=2);
  const fresh=open(),latest=(await fresh.list())[0];
  assert.equal(latest.id,original.id);
  assert.equal(latest.version,await store.versionOf(encode('丙')));
  assert.equal((await fresh.resolve(latest.id,latest.version)).body,'丙');
  assert.equal(latest.favorite,['rapid','committed'].includes(scenario),scenario);
  assert.ok(!s.map.get(META).includes('相同主题'));
 }
});

test('centre continuation: require an exact prior revision to keep a star on edited text',async()=>{
 const s=memory(),{open}=env(s),store=open();
 const save=async (body,previous)=>{
  const raw=json(draft('同一主题',body));
  s.map.set(LETTER,raw);
  return store.recordSave(LETTER,raw,200,previous);
 };
 const a=await save('第一段');
 await store.toggle(a.id,a.version);
 const b=await save('第一段补充',a.version);
 assert.equal(b.id,a.id);assert.notEqual(b.version,a.version);
 assert.ok(b.favorite,'same draft lost its star');
 assert.equal(await store.versionOf(s.map.get(LETTER)),b.version);
 assert.equal((await open().list())[0].favorite,true);
 await stale(store.resolve(b.id,a.version));
 const c=await save('另一个文稿',a.version);
 assert.equal(c.favorite,false,'an old revision is not proof of continuing the current draft');
 await store.toggle(c.id,c.version);
 const d=await save('同标题新稿');
 assert.equal(d.favorite,false,'never transfer a star based only on the slot or title');
 assert.equal((await open().list())[0].favorite,false);
 assert.ok(!s.map.get(META).includes('同一主题'));
});

test('centre metadata: damaged neighbours cannot hide a valid file or its star',async()=>{
 const s=memory(),{open}=env(s),a=open();
 const r=await a.rememberFile({uuid,format:'json',title:'正常文件.json',modified:300});
 await a.toggle(r.id,r.version);a.clearHistory();
 const data=JSON.parse(s.map.get(META));
 data.files.unshift({...data.files[0],title:'../invalid'});
 data.items.unshift(null,{id:'invalid',version:'invalid'});
 const damaged=json(data);s.map.set(META,damaged);
 const b=open(),rows=await b.list();
 assert.equal(rows.length,1);assert.equal(rows[0].id,r.id);assert.ok(rows[0].favorite);
 assert.equal(rows[0].accessed,0);
 assert.ok(b.status().issues.includes('metadataInvalid'));
 assert.equal(b.status().persistent,false);
 await b.toggle(r.id,r.version);
 assert.equal(s.map.get(META),damaged,'do not rewrite damaged metadata or discard unknown records');
});

test('centre shelf: an oversized corrupt item does not consume the next record’s budget',async()=>{
 const s=memory(),{open}=env(s),a=open();
 const second=shelved(draft('仍可恢复'),70);
 const raw=json([{time:100,raw:'z'.repeat(550001)},second]);
 s.map.set(SHELF,raw);
 const rows=await a.list();
 assert.equal(rows.length,1);
 assert.equal((await a.resolve(rows[0].id,rows[0].version)).subject,'仍可恢复');
 assert.ok(a.status().issues.includes('shelfInvalid'));
 assert.equal(s.map.get(SHELF),raw);
});

test('centre clear: an older save or visit cannot repopulate history after a clear',async()=>{
 const s=memory(),{open}=env(s),opts={now:()=>250};
 const editor=open(opts),centre=open(opts);
 const raw=json(draft('延迟保存'));s.map.set(LETTER,raw);
 const save=editor.recordSave(LETTER,raw,220);
 assert.ok(centre.clearHistory());
 await save;
 const [row]=await open(opts).list();
 assert.equal(row.accessed,0,'late save restored cleared history');
 await editor.touch(row.id,row.version);
 const visit=editor.touch(row.id,row.version);
 assert.ok(centre.clearHistory());
 await visit;
 assert.equal((await open(opts).list())[0].accessed,0,'late visit restored cleared history');
 await editor.touch(row.id,row.version);
 assert.equal((await open(opts).list())[0].accessed,250,'genuine later open should still register');
 const file=editor.rememberFile({uuid,title:'刚打开的文件.json',format:'json'});
 centre.clearHistory();
 await file;
 assert.ok((await open(opts).list()).every(r=>r.source!=='external'&&!r.accessed));
 const updated=json(draft('更新后的同一稿'));
 await editor.toggle(row.id,row.version);
 s.map.set(LETTER,updated);
 const delivery=editor.recordSave(LETTER,updated,250,row.version);
 centre.clearHistory();
 await delivery;
 const [kept]=await open(opts).list();
 assert.ok(kept.favorite);
 assert.equal(kept.accessed,0);
});

test('centre rescan: reuse verified summaries but detect equal-length edits and stale choices',async()=>{
 const s=memory(),{open}=env(s),kind='会议通知';
 let normalizations=0;
 const store=open({blank:k=>{normalizations++;return project.blank(k)}});
 const raw=body=>json({...project.blank(kind),body});
 s.map.set(P+kind,raw('甲'));
 const [a]=await store.list();
 assert.equal(normalizations,1);
 assert.deepEqual(portable(await store.list()),portable([a]));
 assert.equal(normalizations,1,'unchanged draft was parsed against the template again');
 s.map.set(P+kind,raw('乙'));
 const [b]=await store.list();
 assert.notEqual(b.version,a.version);
 assert.equal((await store.resolve(b.id,b.version)).body,'乙');
 await stale(store.toggle(a.id,a.version));
 s.reads.length=0;
 await stale(store.resolve('r-'+'a'.repeat(64),a.version));
 assert.ok(!s.reads.includes(P+kind),'an absent row forced another catalogue scan');
});

test('reuse only carry-over photo slot identities, never mutable header fields or a stale body',async()=>{
 const s=memory(),events=[],kind='工作联系函',id='work:'+kind;
 const headers=[
  {id,kind,revision:'a'.repeat(64),label:'演示原件',time:100},
  {id:'pin:1-2-3-4',kind,revision:'b'.repeat(64),label:'固定样本一',time:55,pinned:true},
  {id:'pin:3-4-5-6',kind,revision:'c'.repeat(64),label:'固定样本二',time:50,pinned:true}
 ];
 let hashes=0,reads=0;
 const crypto={subtle:{digest(...args){hashes++;return webcrypto.subtle.digest(...args)}}};
 const store=env(s,{crypto,indexedDB:photoDB(headers,events)}).open({readPhoto:async()=>{reads++;return draft()}});
 const initial=await store.list(),key=initial[0].id;
 assert.equal(hashes,3);
 initial[0].id='p-'+'0'.repeat(64);
 headers[0]={...headers[0],label:'演示改稿',revision:'e'.repeat(64),time:121};
 headers.reverse();hashes=0;
 const latest=await store.list();
 assert.equal(hashes,0,'same original slots were hashed again on return');
 assert.equal(latest[0].id,key);assert.equal(latest[0].version,'e'.repeat(64));
 assert.equal(latest[0].modified,121);assert.equal(latest[0].title,'演示改稿');
 assert.equal(reads,0);await stale(store.resolve(key,'a'.repeat(64)));
 headers[0]={...headers[0],id:'pin:8-8-8-8'};
 headers[1]={...headers[1],revision:'bad'};
 hashes=0;
 const after=await store.list();
 assert.equal(hashes,1);assert.equal(after.length,2);
 assert.ok(!initial.some(r=>r.id===after[1].id));
 assert.ok(store.status().issues.includes('photoInvalid'));
 headers[2].revision='f'.repeat(64);
 await stale(store.resolve(key,'e'.repeat(64)));
 assert.equal(reads,0,'displaced revision must be rejected before opening photo bytes');
});

test('centre photo selection: bookmark and recheck one image draft without rescanning its neighbours',async()=>{
 const s=memory(),events=[],kind='工作联系函',key='work:'+kind,rev='a'.repeat(64);
 const headers=[
  {id:'pin:1-2-3-4',kind,revision:'c'.repeat(64),pinned:true,time:5},
  {id:key,kind,revision:rev,pinned:false,time:10}
 ];
 const store=env(s,{indexedDB:photoDB(headers,events)}).open({readPhoto:async()=>draft()});
 const [row]=await store.list();
 events.length=0;
 assert.ok(await store.toggle(row.id,rev));
 assert.equal((await store.resolve(row.id,rev)).subject,'演示主题');
 assert.deepEqual(events.filter(line=>line.startsWith('heads ')&&line!=='heads readonly'),Array(3).fill('heads get '+key));
 headers[1].revision='b'.repeat(64);
 await stale(store.resolve(row.id,rev));
});
