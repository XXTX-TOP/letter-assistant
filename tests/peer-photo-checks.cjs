'use strict';
// One in-memory letter. No helper, sockets, UI, saved drafts or fixture output.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const peer=require('../src/peer-state.js'),project=require('../src/project.js');
const seed=require('../collab/internal/direct/testdata/letter.json');
const source=module=>fs.readFileSync(require.resolve(module),'utf8');
const media=source('../src/peer-media.js'),word=source('../src/word-letter.js');
const copy=data=>JSON.parse(JSON.stringify(data));
// Five distinct generated RGB pixels, including one never approved for sharing.
const png=[
 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwrmIEAAHCAL84sm8CAAAAAElFTkSuQmCC',
 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwrmICAAHDAMAvk4qFAAAAAElFTkSuQmCC',
 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwrmIGAAHEAMHGSu6AAAAAAElFTkSuQmCC',
 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwrmIBAAHFAMJDhOW1AAAAAElFTkSuQmCC',
 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwrmIFAAHGAMOtVClsAAAAAElFTkSuQmCC'
];
const pic=i=>({url:'data:image/png;base64,'+png[i],w:1,h:1});
const group=(caption,...ids)=>({kind:'photo',caption,trade:'',drawing:'',place:'',problem:'',advice:'',pics:ids.map(pic)});
const letter=()=>({...seed,attachment:'另附清单',blocks:[group('甲组',0,1),group('乙组',2,3)]});
const bytes=url=>Buffer.from(url.split(',')[1],'base64');
const digest=async blob=>crypto.createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex');
function panel({consent=true,afterPost,hash=digest}={}){
 const packets=[],opened=[],errors=[],jobs=[],prompts=[];
 const env={peerPresentation:peer,wordArchive:{},Blob,from64:bytes,
  setTimeout(fn){jobs.push(fn);return jobs.length},clearTimeout(){jobs.length=0},
  confirm(msg){prompts.push(msg);return consent},
  photoSource:url=>new Blob([bytes(url)],{type:'image/png'}),filing:{photoDigest:digest,digest:hash},
  Image:class{async decode(){
   assert(png.includes(this.src.split(',')[1]));this.naturalWidth=this.naturalHeight=1;
  }}};
 vm.runInNewContext(word+'\n'+media,env);
 const room=env.roomPhotos(async p=>{packets.push(copy(p));afterPost?.(p)},()=>{},
   e=>opened.push(room.unpack(e.draft)),e=>errors.push(e));
 const online=()=>room.status({mode:'guest',phase:'online'});
 const piece=async p=>{await room.chunk(p);jobs.shift()?.()};
 return {room,online,piece,opened,packets,errors,prompts};
}
async function share(d=letter(),options){
 const p=panel(options),checked=peer.check(d,true);
 const note=p.room.notice(checked);
 await p.room.host({cmd:'host',media:true},checked);
 const [first,...parts]=p.packets;
 assert(!JSON.stringify(first).includes('base64'));
 return {...p,note,draft:first.draft,parts};
}
async function load(sent){
 const p=panel();p.online();
 assert(p.room.receive({draft:copy(sent.draft)}));
 for(const part of sent.parts){
  assert.equal(p.opened.length,0);
  assert.deepEqual(p.packets.at(-1),{cmd:'fetch',key:part.key,offset:part.offset});
  await p.piece(part);
 }
 assert.deepEqual(p.errors,[]);assert.equal(p.opened.length,1);
 return p;
}
async function four(){
 const doc=letter(),s=await share(doc),p=await load(s);
 assert.equal(s.parts.length,4);assert.match(s.note,/附件栏只共享文字/);
 assert.deepEqual(copy(p.opened[0].blocks),doc.blocks);
 const saved=JSON.stringify(p.opened[0]);
 const edit=p.opened[0];edit.blocks[1].caption='乙组新说明';
 const out=p.room.wire(edit);assert(!JSON.stringify(out).includes('base64'));
 assert.deepEqual(copy(s.room.unpack(out).blocks),copy(edit.blocks));
 assert.equal(s.packets.length,5);assert.equal(p.packets.length,4);
 assert.deepEqual(peer.check(JSON.parse(saved),true).blocks,doc.blocks);
 assert.deepEqual(peer.check(copy(edit),true).blocks,copy(edit.blocks));
 const repeated={...seed,blocks:[0,1,2,0].map((k,i)=>group('独立组'+i,k))};
 const a=await share(repeated),b=await load(a);
 assert.equal(a.parts.length,3);assert.deepEqual(copy(b.opened[0].blocks),repeated.blocks);
 assert.equal(b.opened[0].blocks[0].pics[0],b.opened[0].blocks[3].pics[0]);
 const form=project.blank(require('../src/forms.js').incident);
 form.sheet.photos=[0,1,2,3].map(pic);
 const f=await share(form),g=await load(f);
 assert.deepEqual(copy(g.opened[0].sheet.photos),form.sheet.photos);
 form.sheet.photos.reverse();assert.throws(()=>f.room.wire(form),/顺序/);
}
async function scope(){
 const d=letter(),p=panel(),checked=peer.check(d,true);
 p.room.notice(checked);d.blocks[1].pics[1]=pic(4);
 await assert.rejects(p.room.host({cmd:'host'},checked),/顺序/);assert.equal(p.packets.length,0);
 const old=letter(),sent=await share(old,{afterPost:m=>{if(m.cmd==='host')old.blocks[0].pics[0].url=pic(4).url}});
 assert.deepEqual(sent.parts.map(p=>p.bytes),png.slice(0,4));
 const denied=panel({consent:false});denied.online();denied.room.receive(sent);denied.online();
 await denied.piece(sent.parts[0]);assert.equal(denied.packets.length+denied.opened.length,0);
 assert.equal(denied.errors.length,1);
 const empty=await share({...seed,blocks:[]});assert.equal(empty.parts.length,0);
 assert.throws(()=>empty.room.wire(letter()),/顺序/);
 const guest=await load(sent);
 for(const swap of [b=>b.reverse(),b=>b[0].pics.reverse(),b=>b[1].pics.pop(),b=>b.push(group(''))]){
  const raw=letter(),message=copy(sent.draft);swap(raw.blocks);swap(message.blocks);
  assert.throws(()=>sent.room.wire(raw),/顺序/);
  assert.throws(()=>guest.room.verify(raw),/顺序/);
  assert.throws(()=>guest.room.unpack(message),/顺序/);
 }
}
function unsupported(){
 for(const change of [
  b=>b[0].pics[0].caption='单图说明',b=>b[1].captions=['左','右'],b=>b[0].problem='不可见内容',
  b=>b.splice(0,2,group('单组四图',0,1,2,3))
 ]){
  const d=letter();change(d.blocks);const before=copy(d);
  assert.throws(()=>peer.check(d,true),/原稿/);
  assert.deepEqual(d,before);
 }
 const form=project.blank(require('../src/forms.js').incident);
 form.sheet.photos=[{...pic(0),caption:'未支持'}];
 assert.throws(()=>peer.check(form,true),/图注/);
 const win={peerPresentation:peer};
 vm.runInNewContext(source('../windows-native/peer.js'),win);
 const rows=[];
 assert.throws(()=>win.desktopPeerEvent(JSON.stringify({event:'draft',draft:letter()}),(...r)=>rows.push(r)),/仅支持文字和表格/);
 assert.equal(rows.length,0);
}
async function stale(){
 const s=await share(),bad=panel();
 bad.online();bad.room.receive(s);
 for(const part of s.parts.slice(0,3))await bad.piece(part);
 await bad.piece({...s.parts[3],bytes:png[4]});
 assert.equal(bad.opened.length,0);assert.equal(bad.errors.length,1);
 const extra=copy(s.draft);extra.blocks[1].pics[0].caption='额外图注';
 const early=panel();early.online();assert.throws(()=>early.room.receive({draft:extra}),/图注/);
 assert.equal(early.prompts.length+early.packets.length,0);
 // A late hash completion from the old room cannot open a draft, even
 // when the new room has the same pictures and the same initial serial.
 let release;
 const gate=new Promise(resolve=>{release=resolve});
 const old=panel({hash:async blob=>{await gate;return digest(blob)}});
 const single=await share({...seed,blocks:[group('图片',0)]});
 old.online();old.room.receive(single);
 const late=old.piece(single.parts[0]);old.room.status({mode:'guest',phase:'ended'});
 const current=await load(single);
 release();await late;
 assert.equal(old.opened.length,0);assert.equal(old.errors.length,1);
 assert.equal(current.opened.length,1);assert.equal(current.errors.length,0);
}
function receipts(){
 const self={name:'甲',id:'a'.repeat(64),applied:5},other={name:'乙',id:'b'.repeat(64),applied:5};
 const s={event:'status',mode:'guest',phase:'online',rev:5,people:[self,other],self,rooms:[],pending:[],conflicts:[],in:100,out:100};
 const win={peerPresentation:peer};vm.runInNewContext(source('../windows-native/peer.js'),win);
 const render=x=>{const rows=[];win.desktopPeerEvent(JSON.stringify(x),(...r)=>rows.push(r));return rows};
 assert.match(peer.description(s),/对方已应用 1\/1/);
 assert.doesNotMatch(peer.description(s,true),/已应用/);
 assert.match(render(s)[2][3],/无法确认对方是否保存/);
 for(const state of [{...s,dirty:true},{...s,choiceKey:'local-test',conflicts:[{field:'照片说明',local:'甲',remote:'乙'}]}]){
  assert.equal(peer.delivery(state).applied,0);
  assert.match(peer.description(state),/同步后核对/);
  const rows=render(state);assert.doesNotMatch(rows[0][7],/已应用/);
  assert.doesNotMatch(rows.at(-1)[2],/已应用/);
 }
 for(const applied of [0,4,6,undefined])assert.equal(peer.delivery({...s,people:[self,{...other,applied}]}).applied,0);
 for(const phase of ['offline','ended','connecting'])assert.equal(peer.delivery({...s,phase}).total,0);
}
const cases={four,scope,unsupported,stale,receipts};
(async()=>{
 const run=require.main===module?process.argv.slice(2):[];
 for(const name of run.length?run:Object.keys(cases)){
  assert(Object.hasOwn(cases,name));await cases[name]();console.log('PASS '+name);
 }
})().catch(err=>{console.error(err);process.exitCode=1});
