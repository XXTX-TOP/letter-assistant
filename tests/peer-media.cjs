'use strict';
// Deterministic roomPhotos tests. Two pieces for each original. Only the native
// pipe, the image decoder and the scheduling boundary are simulated.
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{inflateSync}=require('node:zlib');
const {readFileSync}=require('node:fs'),vm=require('node:vm');
const peer=require('../src/peer-state.js');
const source=file=>readFileSync(require.resolve('../src/'+file+'.js'),'utf8');
const program=new vm.Script(source('word-letter')+'\n'+source('peer-media'));
const {step,w,h,picture,original,bytes}=require('./peer-pictures.cjs');
const hash=async blob=>createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex');
const copy=value=>JSON.parse(JSON.stringify(value));
function end({consent=true,post,digest=hash,decode}={}){
 const sent=[],opened=[],errors=[],jobs=[];
 const ctx={peerPresentation:peer,wordArchive:{},Blob,from64:url=>bytes({url}),
  photoSource:url=>new Blob([bytes({url})],{type:'image/png'}),filing:{photoDigest:hash,digest},
  Image:class{async decode(){
   if(decode)return decode(this);
   const png=bytes({url:this.src});
   assert.equal(inflateSync(png.subarray(41,41+png.readUInt32BE(33))).length,(w*3+1)*h);
   this.naturalWidth=png.readUInt32BE(16);this.naturalHeight=png.readUInt32BE(20);
  }},
  confirm:()=>typeof consent==='function'?consent():consent,setTimeout:cb=>jobs.push(cb),clearTimeout:()=>{jobs.length=0}};
 vm.createContext(ctx);program.runInContext(ctx);
 const media=ctx.roomPhotos(async msg=>{sent.push(copy(msg));return post?.(msg)},()=>{},
  e=>opened.push(media.unpack(e.draft)),reason=>errors.push(reason));
 const status=phase=>media.status({mode:'guest',phase});
 const piece=async data=>{await media.chunk(data);jobs.shift()?.()};
 return {media,sent,opened,errors,status,piece};
}
async function pair(options){
 const draft=original(),sender=end(),guest=end(options);
 sender.media.notice(draft);
 await sender.media.host({cmd:'host'},draft);
 const [msg,...parts]=sender.sent;
 assert.equal(parts.length,8);assert.equal(new Set(parts.map(p=>p.key)).size,4);
 assert(!JSON.stringify(msg).includes('base64'));
 guest.status('online');assert(guest.media.receive({draft:copy(msg.draft)}));
 return {draft,sender,guest,parts,wire:msg.draft};
}
function verify(guest,draft){
 assert.deepEqual(guest.errors,[]);assert.equal(guest.opened.length,1);
 const got=guest.opened[0];
 assert.equal(got.blocks.length,draft.blocks.length);
 for(const [i,b] of got.blocks.entries()){
  assert.equal(b.caption,draft.blocks[i].caption);
  assert.equal(b.pics.length,1);
  assert(bytes(b.pics[0]).equals(bytes(draft.blocks[i].pics[0])),'original bytes changed at '+i);
 }
}
test('four originals resume at the requested offset with matching captions after a late failure',async t=>{
 let reject;
 const {draft,guest,parts}=await pair({post:msg=>{
  if(msg.offset===step&&!reject)return new Promise((_,fail)=>{reject=fail});
 }});
 const requested=p=>assert.deepEqual(guest.sent.at(-1),{cmd:'fetch',key:p.key,offset:p.offset});
 for(const [i,part] of parts.entries()){
  assert.equal(guest.opened.length,0);requested(part);
  if(i===1){
   guest.status('offline');guest.status('online');requested(part);
   reject(Error('obsolete request'));await new Promise(ok=>setImmediate(ok));
   assert.deepEqual(guest.errors,[],'a late pipe error cancelled the replacement request');
  }
  await guest.piece(part);
 }
 verify(guest,draft);
 assert.equal(guest.sent.length,9);
 const sizes=guest.opened[0].blocks.map(b=>bytes(b.pics[0]).length);
 t.diagnostic('verified originals and captions='+sizes.length+' bytes='+sizes.reduce((n,x)=>n+x,0)+
  ' chunks='+parts.length+' fetches='+guest.sent.length+' resume='+guest.sent[2].offset);
});
test('disconnect during final verification waits for reconnection without requesting another copy',async()=>{
 let finish,n=0;
 const {draft,guest,parts}=await pair({digest:blob=>++n===4?new Promise(ok=>{finish=()=>ok(hash(blob))}):hash(blob)});
 for(const part of parts.slice(0,-1))await guest.piece(part);
 const pending=guest.piece(parts.at(-1));
 guest.status('offline');finish();await pending;
 assert.equal(guest.opened.length,0,'opened a draft after losing the connection');
 assert(guest.media.busy);
 guest.status('online');guest.status('online');
 verify(guest,draft);assert.equal(guest.sent.length,8);assert(!guest.media.busy);
});
test('a delayed piece while offline cannot release or corrupt the next request',async()=>{
 const {draft,guest,parts}=await pair();
 await guest.piece(parts[0]);guest.status('offline');
 await guest.piece(parts[1]);
 assert.deepEqual(guest.errors,[]);assert.equal(guest.sent.length,2);assert.equal(guest.opened.length,0);
 guest.status('online');assert.deepEqual(guest.sent[1],guest.sent[2]);
 for(const part of parts.slice(1))await guest.piece(part);
 verify(guest,draft);
});
test('slot and group identity stay fixed while captions remain editable',async()=>{
 const {draft,guest,sender,wire,parts}=await pair();
 for(const part of parts)await guest.piece(part);
 verify(guest,draft);
 const next=copy(wire);next.blocks[2].caption='南侧复验';
 const updated=guest.media.unpack(next);
 assert.equal(updated.blocks[2].caption,'南侧复验');
 assert(!JSON.stringify(guest.media.wire(updated)).includes('base64'));
 [next.blocks[1].pics,next.blocks[2].pics]=[next.blocks[2].pics,next.blocks[1].pics];
 assert.throws(()=>guest.media.unpack(next),'accepted a photo under the wrong caption');
 const changed=copy(draft);
 changed.blocks[0].pics.push(changed.blocks[1].pics.pop());
 assert.throws(()=>sender.media.wire(changed),'accepted changed group boundaries');
 verify(guest,draft);
});
test('a refusal or wrong final byte cannot publish a partial draft',async()=>{
 const refused=await pair({consent:false});
 assert.equal(refused.guest.sent.length,0);assert.equal(refused.guest.opened.length,0);
 const {guest,parts}=await pair();
 for(const part of parts.slice(0,-1))await guest.piece(part);
 const last=parts.at(-1),bad=Buffer.from(last.bytes,'base64');
 bad[bad.length-1]^=1;
 await guest.piece({...last,bytes:bad.toString('base64')});
 guest.status('online');await guest.piece(last);
 assert.equal(guest.opened.length,0);assert.equal(guest.errors.length,1);assert(!guest.media.busy);
});
test('the host never sends a replacement original that was not in the consented draft',async()=>{
 const draft=original(),sender=end();
 sender.media.notice(draft);
 draft.blocks[0].pics[0]=picture(9);
 await assert.rejects(sender.media.host({cmd:'host'},draft));
 assert.equal(sender.sent.length,0);
});

test('a repeated piece is idempotent and ending a room cancels the final pending decode',async()=>{
 let finish,n=0;
 const {guest,parts}=await pair({digest:blob=>++n===4?new Promise(ok=>{finish=()=>ok(hash(blob))}):hash(blob)});
 await guest.piece(parts[0]);guest.status('offline');guest.status('online');
 const tries=guest.sent.length;
 await guest.piece(parts[0]);
 assert.equal(guest.sent.length,tries);assert.deepEqual(guest.errors,[]);
 for(const part of parts.slice(1,-1))await guest.piece(part);
 const pending=guest.piece(parts.at(-1));guest.status('ended');finish();await pending;
 guest.status('online');
 assert.equal(guest.errors.length,1);assert(!guest.media.busy);assert.equal(guest.opened.length,0);
});

test('per-image descriptions and hidden fields are refused before making a reference',()=>{
 const draft=original();
 draft.blocks[0].pics[0].caption='单张附加说明';
 assert.throws(()=>peer.check(draft,true),/图注/);
 assert.equal(draft.blocks[0].pics[0].caption,'单张附加说明');
 delete draft.blocks[0].pics[0].caption;
 draft.blocks[0].problem='不应随图片发送';
 assert.throws(()=>peer.check(draft,true),/无法显示/);
});

test('late earlier blocks cannot cancel the fourth original after reconnect',async()=>{
 const {guest,parts,draft}=await pair();
 for(const part of parts.slice(0,6))await guest.piece(part);
 guest.status('offline');guest.status('online');
 const pending=copy(guest.sent.at(-1)),tries=guest.sent.length;
 for(const i of [3,0,4,1,3])await guest.piece(parts[i]);
 assert.deepEqual(guest.errors,[],'an already verified piece cancelled the outstanding request');
 assert.equal(guest.sent.length,tries);assert.deepEqual(guest.sent.at(-1),pending);
 assert.equal(guest.opened.length,0);
 for(const part of parts.slice(6))await guest.piece(part);
 verify(guest,draft);assert.equal(guest.sent.length,9);
});

test('a changed replay and an unrequested future piece both leave the local draft intact',async()=>{
 const {guest,parts}=await pair();
 for(const part of parts.slice(0,5))await guest.piece(part);
 const bad={...parts[0],bytes:parts[0].bytes.replace(/^./,v=>v==='A'?'B':'A')};
 await guest.piece(bad);
 assert.equal(guest.errors.length,1);assert.equal(guest.opened.length,0);assert(!guest.media.busy);
 const future=await pair();
 await future.guest.piece(future.parts[6]);
 assert.equal(future.guest.errors.length,1);assert.equal(future.guest.opened.length,0);
 assert(!future.guest.media.busy);
});

const {nativeDispatch,noticeWithFigures}=require('./peer-dispatch.cjs');
test('joint dispatch Web to Win32 adapter resumes four originals and reopens every caption',async t=>{
 const d=noticeWithFigures(),sender=end(),win=nativeDispatch();
 win.call('init','印发通知');
 win.call('set',{'title':'接收前本机稿'});
 const before=win.call('draft');
 sender.media.notice(d);await sender.media.host({cmd:'host'},d);
 const [msg,...parts]=sender.sent,frame=win.frame(msg.draft);
 assert.equal(parts.length,8);assert(!JSON.stringify(msg).includes('base64'));
 win.status('online');win.call('peerEvent',frame);
 assert.equal(win.rows[0][0],'offerPhotos');assert.equal(win.call('peerFetch'),'');
 let next=win.call('peerFetch','accept'),requests=1;
 for(const [i,part] of parts.entries()){
  if(i===3){
   win.status('offline');assert.equal(win.call('peerFetch'),'');
   win.status('online');assert.equal(win.call('peerFetch'),next);requests++;
   assert.equal(win.call('peerEvent',frame),'');assert.equal(win.rows[0][0],'photoIdle');
   assert.equal(win.call('peerFetch'),'','replayed invitation reset the cursor');
   assert.equal(win.call('peerEvent',{...parts[0],event:'chunk'}),'');
  }
  assert.equal(win.call('draft'),before,'replaced local draft before verification');
  assert.deepEqual(JSON.parse(next),{cmd:'fetch',key:part.key,offset:part.offset});
  next=win.call('peerEvent',{...part,event:'chunk'});if(next)requests++;
 }
 assert.equal(win.rows[0][0],'photosReady');assert.equal(next,'');
 const input=win.call('peerEvent',frame);assert.equal(win.rows[0][0],'draft');assert(!input.includes('base64'));
 assert.equal(win.call('draft'),before);
 win.call('peerLoad',input);
 const nextDoc=copy(msg.draft);nextDoc.blocks[2].caption='南侧复核';nextDoc.dispatch.note=false;
 const update=win.call('peerEvent',win.frame(nextDoc,2));win.call('peerLoad',update);
 win.call('set',{'blocks.0.caption':'北侧复核','dispatch.serial':'12'});
 const edited=JSON.parse(win.call('peerEdit',['joint-2',1,0]));
 assert(!JSON.stringify(edited).includes('base64'));
 const returned=sender.media.unpack(edited.draft);
 assert.equal(returned.blocks[0].caption,'北侧复核');assert.equal(returned.blocks[2].caption,'南侧复核');
 assert.equal(returned.dispatch.note,false);assert.equal(returned.dispatch.serial,'12');
 const saved=win.call('draft');win.call('peerReset');win.call('init','印发通知');win.call('load',saved);
 const reopened=JSON.parse(win.call('draft'));assert.deepEqual(reopened.blocks,returned.blocks);
 win.call('preview');assert.equal(win.rows.filter(([key])=>key==='dispatchPhoto').length,4);
 win.call('docx');const xml=win.parts.get('word/document.xml');
 assert.equal((xml.match(/<w:drawing>/g)||[]).length,4);
 assert.equal((xml.match(/<w:pageBreakBefore/g)||[]).length,4);
 const rel=win.parts.get('word/_rels/document.xml.rels');
 const ids=Array.from(xml.matchAll(/r:embed="rId(\d+)"/g),m=>m[1]);
 assert.equal(ids.length,4);
 for(const [i,b] of reopened.blocks.entries()){
  const segment=xml.split('<w:drawing>')[i+1];assert(segment.includes(b.caption));
  const target=rel.match(new RegExp('Id="rId'+ids[i]+'"[^>]*Target="([^"]+)"'))?.[1];
  assert(win.parts.get('word/'+target).equals(bytes(d.blocks[i].pics[0])));
 }
 t.diagnostic('4 originals / 8 chunks / '+requests+' fetches / no partial replacement / 4 DOCX image relations with matching captions');
});

test('joint dispatch Win32 to Web preserves repeated pictures as independent occurrences',async t=>{
 const win=nativeDispatch(),d=noticeWithFigures(),guest=end(),pics=d.blocks.map(b=>b.pics[0]);
 delete d.blocks;win.call('load',d);
 for(const i of [0,1,0,3])win.call('figure',pics[i].url);
 win.call('set',{'blocks.0.caption':'同图甲','blocks.1.caption':'东侧','blocks.2.caption':'同图乙','blocks.3.caption':'西侧','dispatch.note':'false'});
 const before=JSON.parse(win.call('draft'));
 win.call('figure','figure:up:'+before.blocks[3].id);
 const pinned=JSON.parse(win.call('draft'));
 assert.deepEqual(pinned.blocks.map(b=>b.caption),['同图甲','东侧','西侧','同图乙']);
 assert.equal(new Set(pinned.blocks.map(b=>b.id)).size,4);
 assert.equal(pinned.dispatch.note,false);
 const draft=JSON.parse(win.call('peerWire'));
 assert.deepEqual(win.rows,[['photos',4,3]]);
 const parts=[];
 for(let s=win.call('peerSeed');s;s=win.call('peerSeed'))parts.push(JSON.parse(s));
 assert.equal(parts.length,6);
 const ready=()=>{guest.status('online');assert(guest.media.receive({draft:copy(draft)}))};
 ready();
 for(const [i,part] of parts.entries()){
  assert.equal(guest.opened.length,0);
  if(i===1){guest.status('offline');guest.status('online');await guest.piece(parts[0])}
  await guest.piece(part);
 }
 verify(guest,pinned);
 win.call('set',{'blocks.0.caption':'','blocks.3.caption':'同图乙改稿'});
 const update=JSON.parse(win.call('peerEdit',['s',1,0])).draft;
 const revised=guest.media.unpack(update);
 assert.equal(revised.blocks[0].caption,'');assert.equal(revised.blocks[3].caption,'同图乙改稿');
 const repeated=copy(update);
 [repeated.blocks[0],repeated.blocks[3]]=[repeated.blocks[3],repeated.blocks[0]];
 assert.throws(()=>guest.media.unpack(repeated),'duplicate image slot exchange');
 assert.throws(()=>win.call('peerEvent',win.frame(repeated,2)));
 const saved=win.call('draft');win.call('peerReset');win.call('load',saved);
 assert.deepEqual(JSON.parse(win.call('draft')).blocks,revised.blocks);
 win.call('figure','figure:remove:'+pinned.blocks[1].id);
 const remaining=JSON.parse(win.call('draft')).blocks;
 assert.deepEqual(remaining,revised.blocks.filter((_,i)=>i!==1));
 t.diagnostic('4 positions / 3 unique originals / 6 chunks / duplicate positions stay independent');
});
test('joint dispatch refuses corruption, malformed slots and unapproved files before replacing the native draft',async()=>{
 const sender=end(),d=noticeWithFigures(),win=nativeDispatch();
 sender.media.notice(d);await sender.media.host({cmd:'host'},d);
 const [msg,...parts]=sender.sent;
 win.call('init','印发通知');win.call('set',{title:'本机草稿'});const local=win.call('draft');
 const offer=()=>{win.call('peerReset');win.status('online');win.call('peerEvent',win.frame(msg.draft))};
 const receive=part=>win.call('peerEvent',{...part,event:'chunk'});
 const bad=copy(msg.draft);bad.blocks[1].id=bad.blocks[0].id;
 assert.throws(()=>win.call('peerEvent',win.frame(bad)));
 assert.throws(()=>win.call('load',{...d,blocks:[{...d.blocks[0],unexpected:'unknown'}]}));
 offer();assert.equal(win.call('peerFetch'),'');assert.throws(()=>receive(parts[0]));
 offer();win.call('peerFetch','accept');receive(parts[0]);
 const swap=copy(msg.draft);[swap.blocks[0],swap.blocks[1]]=[swap.blocks[1],swap.blocks[0]];
 assert.throws(()=>win.call('peerEvent',win.frame(swap)),'replayed offer with different slots');
 assert.throws(()=>win.call('peerEvent',win.frame(msg.draft,2)),'unrelated delivery');
 offer();win.call('peerFetch','accept');assert.throws(()=>receive(parts[1]));
 offer();win.call('peerFetch','accept');receive(parts[0]);
 const changed=part=>({...part,bytes:part.bytes.slice(0,12)+(part.bytes[12]==='A'?'B':'A')+part.bytes.slice(13)});
 assert.throws(()=>receive(changed(parts[0])),'mismatched duplicate');
 offer();win.call('peerFetch','accept');
 for(const part of parts.slice(0,-1))receive(part);
 assert.throws(()=>receive(changed(parts.at(-1))),'bad SHA');
 assert.throws(()=>win.call('peerLoad',msg.draft),'premature load');
 assert.equal(win.call('draft'),local);
 const old=copy(d);delete old.blocks;
 win.call('peerReset');win.call('load',old);
 assert(!Object.hasOwn(JSON.parse(win.call('peerWire')),'blocks'));
});

test('joint dispatch editor keeps the caption with its original across moves, sharing and reopening',async()=>{
 const api=require('../src/project.js'),local=noticeWithFigures(),controls=new Map();
 class Element{
  children=[];dataset={};value='';checked=false;
  set id(name){this.name=name;controls.set(name,this)}
  get id(){return this.name}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items}
  closest(){return this}
  setAttribute(){}
 }
 const $=key=>{if(!controls.has(key))controls.set(key,new Element());return controls.get(key)};
 let locked=false,edits=0;
 const warnings=[],moves=[];
 const ctx={$,formatUI:{reindex:(...args)=>moves.push(args)},window:{letterPeers:{guard:()=>locked}},document:{createElement:()=>new Element()},
  wordArchive:{},from64:url=>bytes({url}),photoURL:p=>p.url,releasePhotos:()=>{},confirm:()=>true,
  pending:0,ready:()=>!ctx.pending,notify:text=>warnings.push(text),
  FileReader:class{readAsDataURL(file){this.result=file.url;this.onload()}},
  Image:class{async decode(){this.naturalWidth=w;this.naturalHeight=h}}};
 vm.runInNewContext(source('word-letter')+'\n'+source('notice-editor'),ctx);
 const editor=ctx.makeDispatchEditor({api,input:$,visible:()=>{},kind:()=>local.kind,changedDoc:()=>edits++});
 const index=i=>$('dispatchPhotos').children[i],read=()=>{const d=api.blank(local.kind);editor.get(d);return copy(d.blocks||[])};
 const click=(i,name)=>index(i).children.find(el=>el.textContent===name).onclick();
 const d=copy(local);delete d.blocks;editor.write(d);
 const picker=$('dispatchPicker');
 picker.files=local.blocks.map(({pics:[p]})=>({...p,size:bytes(p).length}));
 await picker.onchange();
 assert.deepEqual(warnings,[]);assert.equal(ctx.pending,0);assert.equal(read().length,4);
 for(const [i,b] of local.blocks.entries()){
  const el=$('dispatchPhoto'+i);el.value=b.caption;el.oninput({});
 }
 const first=read();assert.equal(new Set(first.map(b=>b.id)).size,4);
 assert.equal($('dispatchPhoto2').dataset.richPath,'blocks.2.caption');
 click(2,'前移');const sorted=read();
 assert.deepEqual(moves,[['blocks',2,1,0,true,true]]);
 assert.deepEqual(sorted,[first[0],first[2],first[1],first[3]]);
 assert.equal(index(1).children[0].src,local.blocks[2].pics[0].url);
 locked=true;
 const count=edits;click(3,'移除');click(1,'前移');assert.equal(edits,count);assert.deepEqual(read(),sorted);
 const update=copy(sorted);update[1].caption='南侧复核';update[2].caption='';
 editor.captions({...local,blocks:update});
 assert.equal($('dispatchPhoto1').value,'南侧复核');assert.equal($('dispatchPhoto2').value,'');
 assert.deepEqual(read(),update);
 assert.throws(()=>editor.captions({...local,blocks:first}));
 assert.deepEqual(read(),update);
 locked=false;editor.write({...local,blocks:update});click(1,'移除');
 assert.deepEqual(read(),[update[0],update[2],update[3]]);
 assert.deepEqual(moves[1],['blocks',1,1,0,false,true]);
 // A pending file read from a different document cannot enter the next one.
 const outstanding=picker.onchange();
 editor.write(local);await outstanding;
 assert.deepEqual(read(),local.blocks);assert.equal(ctx.pending,0);
});

test('joint dispatch retains a formatted caption through reordering, reconnect and deletion',()=>{
 const win=nativeDispatch(),guest=nativeDispatch(),d=noticeWithFigures();
 win.call('load',d);win.call('mark',['blocks.3.caption',0,2,'bold']);
 win.call('figure','figure:up:pos-4');
 const draft=JSON.parse(win.call('peerWire')),event=guest.frame(draft);
 assert.deepEqual(Object.keys(draft.marks),['blocks.2.caption']);
 guest.call('init','工作联系函');guest.status('online');
 guest.call('peerEvent',event);guest.call('peerFetch','accept');
 for(let part=win.call('peerSeed'),i=0;part;part=win.call('peerSeed'),i++){
  if(i===5){guest.status('offline');guest.status('online');guest.call('peerFetch')}
  guest.call('peerEvent',{event:'chunk',...JSON.parse(part)});
 }
 assert.equal(guest.rows[0][0],'photosReady');
 const accepted=guest.call('peerEvent',event);guest.call('peerLoad',accepted);
 guest.call('peerReset');guest.call('figure','figure:remove:pos-1');
 guest.call('load',guest.call('draft'));
 const saved=JSON.parse(guest.call('draft'));
 assert.deepEqual(Object.keys(saved.marks),['blocks.1.caption']);
 assert.deepEqual(saved.blocks[1],d.blocks[3]);
 guest.call('docx');
 const xml=guest.parts.get('word/document.xml');
 const figures=xml.split('<w:drawing>').slice(1);
 assert.equal(figures.length,3);
 const styled=figures[1].split('<w:r>').find(run=>run.includes('>西侧</w:t>'));
 assert(styled.includes('<w:b/>'));
 assert(!figures[2].includes('<w:b/>'));
 guest.call('figure','figure:remove:pos-4');
 assert.equal(JSON.parse(guest.call('draft')).marks,undefined);
});

test('joint dispatch checks the full header and XML before consent and fetch',async t=>{
 const docs=require('../src/project.js'),d=noticeWithFigures(),win=nativeDispatch(),sender=end();
 const limit='甲'.repeat(238)+'\ud83d\ude00',cut='甲'.repeat(239)+'\ud83d';
 d.blocks[1].caption=limit;d.marks={'blocks.1.caption':[[238,240,1,'']]};
 win.call('load',d);const prior=win.call('draft');
 win.call('docx');assert(Buffer.from(win.parts.get('word/document.xml')).toString().includes('\ud83d\ude00'));
 sender.media.notice(d);await sender.media.host({cmd:'host'},d);
 const [msg,...parts]=sender.sent;
 assert.equal(parts.length,8);
 let prompts=0;
 const invalid=[
  x=>x.dispatch.year='12345',x=>x.dispatch.year='20x6',x=>x.dispatch.year='0000',
  x=>x.dispatch.prefix='甲'.repeat(37),x=>x.dispatch.prefix='甲\n发',x=>x.dispatch.prefix='甲〔',
  x=>x.dispatch.serial='1'.repeat(21),x=>x.dispatch.serial='0',x=>x.dispatch.serial='1号',
  x=>x.dispatch.note='false',x=>x.date='2026-02-30',x=>x.issuer='甲\udc00',
  x=>x.body='中\ud800文',x=>x.blocks[1].caption=cut,x=>x.blocks[1].caption='甲'.repeat(239)+'\ud83d\ude00',
  x=>x.marks['blocks.1.caption'][0][0]=239,x=>x.marks['blocks.4.caption']=[[0,1,1,'']]
 ];
 for(const mutate of invalid){
  const bad=copy(msg.draft),guest=end({consent:()=>{prompts++;return true}});
  mutate(bad);guest.status('online');
  assert.throws(()=>guest.media.receive({draft:bad}),mutate.toString());
  assert.equal(guest.sent.length+guest.opened.length+prompts,0);
  win.call('peerReset');win.status('online');
  assert.throws(()=>win.call('peerEvent',win.frame(bad)),mutate.toString());
  assert.equal(win.call('peerFetch','accept'),'');assert.equal(win.call('draft'),prior);
  const local=copy(d);mutate(local);assert.throws(()=>peer.check(local,true),mutate.toString());
 }
 for(const caption of [cut,'\udddd','\ud83d\ud83d','含\uffff字']){
  const bad=copy(d);delete bad.marks;bad.blocks[1].caption=caption;
  assert.throws(()=>docs.prepare(bad));assert.throws(()=>win.call('load',bad));
  assert.throws(()=>win.call('set',{'title':'不能部分修改','blocks.1.caption':caption}));
  assert.equal(win.call('draft'),prior);
 }
 for(const q of [{prefix:'',year:'',serial:''},{prefix:'甲发',year:'２０２６',serial:'００１'}])
  peer.checkOffer({...msg.draft,dispatch:{...q,note:false}});
 const guest=end();guest.status('online');guest.media.receive(msg);
 for(const part of parts)await guest.piece(part);
 assert.equal(guest.opened.length,1);assert.deepEqual(copy(guest.opened[0].blocks),d.blocks);
 assert.deepEqual(copy(guest.opened[0].marks),d.marks);
 t.diagnostic(invalid.length+' invalid manifests, zero prompts or fetches; 240 UTF-16 with intact emoji and four originals preserved');
});
test('joint dispatch rejects wrong dimensions and incomplete originals before sending',async t=>{
 const docs=require('../src/project.js'),win=nativeDispatch(),d=noticeWithFigures();
 win.call('load',d);const before=win.call('draft');
 for(const edit of [p=>{[p.w,p.h]=[p.h,p.w]},p=>p.url='data:image/png;base64,iVBORw0KGgoAAAAA',
  p=>p.url='data:image/png;base64,'+bytes(p).subarray(0,-1).toString('base64'),
  p=>p.url='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==']){
  const local=copy(d),s=end();edit(local.blocks.at(-1).pics[0]);
  assert.throws(()=>docs.prepare(local));assert.throws(()=>win.call('load',local));
  assert.equal(win.call('draft'),before);
  await assert.rejects(async()=>{s.media.notice(local);await s.media.host({cmd:'host'},local)});
  assert.equal(s.sent.length,0);
 }
 for(const decode of [()=>{throw Error('corrupt pixels')},im=>{im.naturalWidth=h;im.naturalHeight=w}]){
  const s=end({decode});s.media.notice(d);await assert.rejects(s.media.host({cmd:'host'},d));
  assert.equal(s.sent.length,0);
 }
 let release;
 const owner=end({decode:im=>new Promise(done=>{release=()=>{im.naturalWidth=w;im.naturalHeight=h;done()}})});
 owner.media.notice(d);const uploading=owner.media.host({cmd:'host'},d);
 owner.media.close();release();await uploading;assert.equal(owner.sent.length,0);
 t.diagnostic('wrong dimensions, PNG/JPEG truncation, decode mismatch and cancellation: zero host frames');
});

test('joint dispatch cancelled recovery cannot apply or persist a stale view',async t=>{
 const docs=require('../src/project.js'),d=noticeWithFigures();
 const code=source('project-editor'),from=code.indexOf('let opening=0;'),until=code.indexOf('function mayReplace(',from);
 assert(from>=0&&until>from);
 const tick=()=>new Promise(done=>setImmediate(done));
 let finish,switches=0,failures=0,original=JSON.stringify(d);
 const api={...docs,dispatch:{...docs.dispatch,verifyImages:(doc,_,valid)=>docs.dispatch.verifyImages(doc,()=>({
  naturalWidth:w,naturalHeight:h,decode:()=>new Promise(r=>{finish=r})
 }),valid)}};
 const ctx={api,kind:'工作联系函',stamp:0,revision:0,items:docs.catalog.items,window:{},
  photoDrafts:{active:()=>false},draftKey:()=>'',read:()=>original,browse:()=>{},workspace:{leave(){}},
  canSwitch(){switches++;return false},say(){failures++}};
 vm.runInNewContext(code.slice(from,until),ctx);
 for(const cancel of [()=>ctx.choose(ctx.kind),()=>ctx.revision++,()=>ctx.stamp++]){
  ctx.choose(d.kind);assert.equal(typeof finish,'function');const done=finish;finish=null;
  cancel();done();await tick();assert.equal(finish,null);assert.equal(switches,0);
 }
 ctx.choose(d.kind);const pending=finish;original='';pending();
 for(let i=1;i<4;i++){await tick();finish()}
 await tick();assert.equal(switches,0);assert.equal(failures,0);
 original=JSON.stringify(d);ctx.choose(d.kind);
 for(let i=0;i<4;i++){finish();await tick()}
 assert.equal(switches,1,'unchanged restore must reach the normal replacement guard');
 assert.equal(ctx.kind,'工作联系函','denied switch must leave the editor unchanged');
 const sender=end();sender.media.notice(d);await sender.media.host({cmd:'host'},d);
 const [frame,...parts]=sender.sent;
 let release,n=0;
 const guest=end({digest:b=>++n===4?new Promise(done=>{release=()=>done(hash(b))}):hash(b)});
 guest.status('online');guest.media.receive(frame);
 for(const part of parts.slice(0,-1))await guest.piece(part);
 const last=guest.piece(parts.at(-1));guest.status('ended');release();await last;guest.status('online');
 assert.equal(guest.opened.length,0);assert.equal(guest.errors.length,1);
 assert.equal(guest.sent.length,8);assert(!guest.media.busy);
 t.diagnostic('no switch after cancellation, typing, slot revision or replacement; ended while last digest pending: no reopen');
});
