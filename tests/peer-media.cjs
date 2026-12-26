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
function end({consent=true,post,digest=hash}={}){
 const sent=[],opened=[],errors=[],jobs=[];
 const ctx={peerPresentation:peer,wordArchive:{},Blob,from64:url=>bytes({url}),
  photoSource:url=>new Blob([bytes({url})],{type:'image/png'}),filing:{photoDigest:hash,digest},
  Image:class{async decode(){
   const png=bytes({url:this.src});
   assert.equal(inflateSync(png.subarray(41,41+png.readUInt32BE(33))).length,(w*3+1)*h);
   this.naturalWidth=png.readUInt32BE(16);this.naturalHeight=png.readUInt32BE(20);
  }},
  confirm:()=>consent,setTimeout:cb=>jobs.push(cb),clearTimeout:()=>{jobs.length=0}};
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
