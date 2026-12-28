'use strict';
// A single editor and an in-memory AppKit pipe. No browser, sockets or real drafts.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const test=require('node:test');
const peer=require('../src/peer-state.js'),letter=require('../src/letter.js'),project=require('../src/project.js');
const source=name=>readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8');
const editor=source('editor'),begin=editor.indexOf('let savedRevision='),end=editor.indexOf('function resumeLetter(',begin);
assert(begin>=0&&end>begin,'check the editor save boundary');
const controller=new vm.Script([editor.slice(begin,end),source('draft-shelf'),source('peer-media'),source('peer')].join('\n'));
const noop=()=>{},tick=()=>new Promise(resolve=>setImmediate(resolve));
const host={id:'a'.repeat(64),name:'甲',host:true},self={id:'b'.repeat(64),name:'乙'};
const initial={event:'status',phase:'online',mode:'guest',self,people:[host,self],rev:4,room:'ABCD-1234',
 in:0,out:0,pending:[],rooms:[],conflicts:[],serial:0,choiceKey:'',dirty:false};
const conflict={...initial,dirty:true,choiceKey:'choice-4',conflicts:[{field:'正文',local:'本机',remote:'对方'}]};
const draft={...letter.defaults(),version:1,level:'普通',embed:true,sync:true,blocks:[],
 org:'示例单位',branch:'样例',to:'测试收件方',subject:'合成稿',body:'本机'};
const item=(token,rev)=>({actor:self,own:true,time:'08:00',first:rev,last:rev,token,count:1,
 changes:[{name:'正文',before:'前',after:token}]});
async function room(open=true){
 const ids=new Map(),frames=new Map(),commands=[],notes=[],storage=new Map();
 let shown,frame=0;
 function node(tag='div'){
  return {tag,dataset:{},children:[],textContent:'',set id(v){ids.set(v,this)},setAttribute:noop,focus:noop,
   append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},
   before:noop,after:noop,addEventListener:noop,contains:()=>false,classList:{contains:()=>false,toggle:noop}};
 }
 const $=k=>{if(!ids.has(k))ids.set(k,node());return ids.get(k)};
 const elements=(el=$('peerPanel'))=>[el,...el.children.flatMap(elements)];
 const find=t=>elements().find(n=>n.tag==='button'&&n.textContent===t);
 const click=t=>{const button=find(t);assert.ok(button,'missing '+t);return button.onclick()};
 const paint=()=>{for(const [n,fn] of frames){frames.delete(n);fn()}};
 const ctx={$,document:{body:node(),documentElement:node(),addEventListener:noop,createElement:node,querySelector:()=>node()},
  addEventListener:noop,clearTimeout,setTimeout,requestAnimationFrame:fn=>{frames.set(++frame,fn);return frame},
  cancelAnimationFrame:n=>frames.delete(n),zoom:noop,notify:t=>notes.push(t),confirm:()=>true,
  webkit:{messageHandlers:{letterPeer:{postMessage:s=>{commands.push(JSON.parse(s));return Promise.resolve(true)}}}},
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
  peerPresentation:peer,projectDocs:project,filing:{},wordSession:{},pdfPosition:null,
  ready:()=>true,revision:0,storeTimer:0,KEY:'draft',getDraft:()=>shown,
  photoDrafts:{large:()=>false,saveText:(_kind,k,v)=>storage.set(k,v)},
  projectUI:{active:false,stamp:0,choose:()=>true},restore:d=>{shown=d},
  receiveLetterEdit(d){shown=d;ctx.revision++}};
 ctx.window=ctx;vm.createContext(ctx);controller.runInContext(ctx);
 const deliver=e=>{ctx.letterPeers.receive(e?JSON.stringify(e):'');paint()};
 const sent=cmd=>commands.filter(c=>c.cmd===cmd);
 const messages=()=>[...notes,...elements().filter(n=>!n.hidden).map(n=>n.textContent)].join('\n');
 $('peerButton').onclick();$('peerName').value='测试端';await $('peerBrowse').onclick();
 deliver(initial);
 if(open){
  deliver({event:'draft',serial:0,rev:4,seen:'shown',draft});
  assert.deepEqual(sent('seen'),[{cmd:'seen',seen:'shown',serial:0}]);
 }
 return {ctx,click,find,deliver,sent,storage,messages,notes,paint,$};
}

test('same-field choice waits for the current backup after disconnect and refused storage',async()=>{
 const r=await room(),{ctx,deliver,click,sent}=r;
 deliver({...conflict,phase:'offline'});
 await click('采用对方的');
 assert.equal(sent('resolve').length,0,'offline choice escaped to the helper');
 deliver(conflict);
 const put=ctx.localStorage.setItem;
 ctx.localStorage.setItem=()=>{throw Error('quota')};
 await click('采用对方的');
 assert.equal(sent('resolve').length,0,'refused copy escaped to the helper');
 assert.match(r.messages(),/未替换/);assert.equal(ctx.getDraft().body,'本机');
 ctx.localStorage.setItem=put;
 await click('采用对方的');
 const rows=JSON.parse(r.storage.get('bfwy.draft.recent.1'));
 assert.equal(JSON.parse(rows[0].raw).body,'本机');
 assert.deepEqual(sent('resolve').map(c=>[c.choice,c.key]),[['remote',conflict.choiceKey]]);
});

test('a rejected or superseded photo copy cannot authorize a retry',async()=>{
 const r=await room(),{ctx,deliver,click,sent}=r;
 deliver(conflict);
 const queue=[];
 ctx.photoDrafts.large=()=>true;
 ctx.photoDrafts.save=(_d,_label,pin)=>{assert.equal(pin,true);return new Promise((ok,fail)=>queue.push({ok,fail}))};
 const first=click('采用对方的');
 assert.equal(sent('resolve').length,0,'sent before the copy completed');
 queue.shift().fail(Error('write denied'));await first;
 assert.equal(sent('resolve').length,0);assert.match(r.messages(),/未替换/);
 const retry=click('采用对方的');
 await click('采用对方的');assert.equal(queue.length,1);
 deliver({...conflict,phase:'offline'});deliver(conflict);
 queue.shift().ok(true);await retry;
 assert.equal(sent('resolve').length,0,'receipt survived a drop and reconnect');
 const last=click('采用对方的');queue.shift().ok(true);await last;
 assert.equal(sent('resolve').length,1);
});

test('a delayed history reply and an old restore button cannot act on the new view',async()=>{
 const r=await room(),{ctx,deliver,click,find,sent,paint}=r;
 await click('查看修改记录');paint();
 const first=sent('history').at(-1);
 const reply=(req,token,rev)=>({event:'history',key:req.key,rev,entries:[item(token,rev)]});
 deliver(reply(first,'old',4));
 const old=find('恢复这次修改前的内容');assert.ok(old);
 deliver({...initial,phase:'offline'});
 deliver({...initial,rev:5});
 const next=sent('history').at(-1);
 deliver(reply(next,'new',5));deliver(reply(first,'old',4));
 assert.doesNotMatch(r.messages(),/正文　前 → old/,'stale history replaced the current view');
 assert.match(r.messages(),/正文　前 → new/);
 await old.onclick();assert.equal(sent('restore').length,0,'a stale button restored another version');
 const put=ctx.localStorage.setItem;
 ctx.localStorage.setItem=()=>{throw Error('write denied')};
 await click('恢复这次修改前的内容');assert.equal(sent('restore').length,0);
 ctx.localStorage.setItem=put;
 await click('恢复这次修改前的内容');assert.deepEqual(sent('restore').map(c=>c.key),['new']);
});

test('a disconnected editor never reports a queued or refused local write as stored',async()=>{
 const r=await room(),{ctx,deliver,sent,paint}=r;
 const writes=[];
 let flushed;
 ctx.photoDrafts={large:()=>true,busy:true,flush:()=>flushed,save(){
  const run=new Promise((ok,fail)=>writes.push({ok,fail}));
  flushed=run.then(()=>{},()=>{}).finally(()=>{});
  return run;
 }};
 ctx.getDraft().body='离线新内容';ctx.revision++;ctx.letterPeers.changed();
 deliver(null);
 assert.equal(writes.length,1);
 assert.doesNotMatch(r.messages(),/文稿保留在本机|已存本机|已暂存/,'unconfirmed copy was reported as stored');
 writes[0].fail(Error('存储拒绝'));await tick();paint();
 assert.match(r.messages(),/暂存失败/);
 assert.equal(vm.runInContext('savedRevision===revision',ctx),false);
 const retry=r.click('重试暂存');assert.equal(writes.length,2);
 writes[1].ok(false);await retry;await tick();paint();
 assert.equal(vm.runInContext('savedRevision===revision',ctx),false);
 assert.doesNotMatch(r.messages(),/已存本机|已暂存/);
 const last=r.click('重试暂存');writes[2].ok(true);await last;await tick();paint();
 assert.equal(vm.runInContext('savedRevision===revision',ctx),true);
 assert.equal(sent('seen').length,1);assert.equal(sent('edit').length,0);
 assert.equal(ctx.getDraft().body,'离线新内容');
});

test('the native text editor binds restore to the version shown in history',()=>{
 const native={peerPresentation:peer},out=[];
 vm.runInNewContext(readFileSync(path.join(__dirname,'../windows-native/peer.js'),'utf8'),native);
 native.desktopPeerEvent(JSON.stringify({event:'history',rev:7,entries:[item('mine',5)]}),(...row)=>out.push(row));
 const row=out.find(r=>r[1]==='editmine');
 assert.deepEqual(JSON.parse(row[5]),{cmd:'restore',key:'mine',rev:7});
});

test('an offline project retries without treating the display or an empty queue as a save',async()=>{
 const r=await room(),{ctx,deliver,click,sent,paint}=r;
 let attempts=0;
 ctx.projectUI={active:true,stamp:1,unwritten:true,flush(){
  attempts++;
  if(attempts===3)this.unwritten=false;
  return !this.unwritten;
 }};
 ctx.photoDrafts.busy=true;ctx.photoDrafts.flush=()=>Promise.resolve();
 deliver({...initial,phase:'offline'});await tick();paint();
 assert.equal(attempts,1,'disconnect did not inspect the current write');
 assert.match(ctx.letterPeers.summary(),/本机暂存失败/);
 await click('重试暂存');paint();
 assert.equal(attempts,2);assert.match(ctx.letterPeers.summary(),/本机暂存失败/);
 deliver(initial);
 await click('重试暂存');paint();
 assert.equal(attempts,3);assert.doesNotMatch(ctx.letterPeers.summary(),/暂存失败/);
 assert.equal(sent('seen').length,1);assert.equal(sent('edit').length,0);
});

test('an old conflict button cannot authorize replacement after reconnect at the same revision',async()=>{
 const r=await room();
 r.deliver(conflict);
 const old=r.find('采用对方的');
 r.deliver({...conflict,phase:'offline'});r.deliver(conflict);
 await old.onclick();assert.equal(r.sent('resolve').length,0);
 await r.click('采用对方的');assert.equal(r.sent('resolve').length,1);
});

test('the editor acknowledges four verified originals and pins them before replacing a caption',async()=>{
 const {original,step,w,h,bytes}=require('./peer-pictures.cjs'),{createHash}=require('node:crypto');
 const sha=b=>createHash('sha256').update(b).digest('hex');
 const r=await room(false),{ctx,deliver,sent,click}=r,queue=[],copies=[];
 const local=original(),parts=[];
 const remote=peer.wire(local,pic=>{
  const data=bytes(pic),key=sha(data);
  for(let offset=0;offset<data.length;offset+=step)parts.push({event:'chunk',key,offset,
   bytes:data.subarray(offset,offset+step).toString('base64')});
  return {sha:key,w,h,type:'png',size:data.length};
 });
 ctx.wordArchive={};vm.runInContext(source('word-letter'),ctx);
 ctx.from64=url=>bytes({url});ctx.Blob=class{constructor([payload]){this.payload=payload}};
 ctx.filing.digest=async blob=>sha(blob.payload);
 ctx.Image=class{async decode(){this.naturalWidth=w;this.naturalHeight=h}};
 ctx.setTimeout=fn=>queue.push(fn);
 ctx.photoDrafts={large:()=>true,save:async (d,_label,pin)=>{
  if(!pin)return true;
  copies.push(JSON.parse(JSON.stringify(d)));return copies.length>1;
 }};
 deliver({event:'draft',serial:0,rev:4,seen:'photos',draft:remote});
 for(const [i,part] of parts.entries()){
  if(i===5){deliver({...initial,phase:'offline'});deliver(initial)}
  assert.equal(sent('seen').length,0);assert.equal(ctx.getDraft(),undefined);
  assert.equal(sent('fetch').at(-1).offset,part.offset);
  deliver(part);await tick();queue.shift()?.();
 }
 assert.equal(sent('seen').length,1);assert.equal(sent('fetch').length,9);
 const check=(d,updated=false)=>{
  assert.equal(d.blocks.length,4);
  d.blocks.forEach((b,i)=>{
   assert.equal(b.caption,updated&&i===2?'第三处复验':local.blocks[i].caption);
   assert(bytes(b.pics[0]).equals(bytes(local.blocks[i].pics[0])));
  });
 };
 check(ctx.getDraft());
 deliver({...conflict,conflicts:[{field:'照片说明',local:'南侧',remote:'第三处复验'}]});
 ctx.confirm=()=>false;await click('采用对方的');
 assert.equal(copies.length,0);assert.equal(sent('resolve').length,0);
 ctx.confirm=()=>true;await click('采用对方的');
 assert.equal(sent('resolve').length,0);check(ctx.getDraft());
 await click('采用对方的');
 assert.equal(sent('resolve').length,1);check(copies[1]);
 remote.blocks[2].caption='第三处复验';
 deliver({event:'draft',serial:0,rev:4,seen:'revised',draft:remote});
 assert.deepEqual(sent('seen').map(c=>c.seen),['photos','revised']);
 check(ctx.getDraft(),true);check(copies[1]);
 assert(!JSON.stringify(sent('resolve')).includes('base64'));
});

test('replayed editor deliveries after reconnect cannot roll back a newer view at the same revision',async()=>{
 const {ctx,deliver,sent}=await room(false);
 const frame=(delivery,body)=>({event:'draft',serial:0,rev:4,delivery,seen:'delivery-'+delivery,draft:{...draft,body}});
 const first=frame(1,'初始值'),newer=frame(2,'重连后已确认'),last=frame(3,'再次修改');
 deliver(first);deliver({...initial,phase:'offline'});deliver(initial);
 deliver(newer);const rendered=ctx.revision;
 deliver(newer);deliver(first);
 assert.equal(ctx.getDraft().body,'重连后已确认','a replay rolled back a newer same-revision view');
 assert.equal(ctx.revision,rendered,'a replay rewrote the editor');
 assert.deepEqual(sent('seen').map(c=>c.seen),['delivery-1','delivery-2']);
 deliver(last);assert.equal(ctx.getDraft().body,'再次修改');
 assert.equal(sent('seen').length,3);
});

test('a retry waits for the current photo write and ignores a resolved queue after refusal',async()=>{
 const r=await room(),{ctx,deliver,paint,sent}=r;
 const queue=[];let drained;
 ctx.photoDrafts={large:()=>true,flush:()=>drained,save(){
  const run=new Promise((ok,fail)=>queue.push({ok,fail}));
  drained=run.then(()=>{},()=>{}).finally(()=>{});
  return run;
 }};
 ctx.getDraft().body='断线前待写';ctx.revision++;ctx.letterPeers.changed();
 deliver({...initial,phase:'offline'});
 assert.match(r.messages(),/正在暂存/,'an in-flight write was classified before completion');
 queue[0].fail(Error('write rejected'));await tick();paint();
 assert.match(ctx.letterPeers.summary(),/暂存失败/);
 deliver(initial);
 const retry=r.click('重试暂存');paint();
 assert.equal(queue.length,2);assert.match(r.messages(),/正在暂存/);
 queue[1].ok(false);await retry;await tick();paint();
 assert.match(ctx.letterPeers.summary(),/暂存失败/);
 assert.notEqual(vm.runInContext('savedRevision',ctx),ctx.revision);
 const last=r.click('重试暂存');queue[2].ok(true);await last;await tick();paint();
 assert.doesNotMatch(ctx.letterPeers.summary(),/暂存失败/);
 assert.equal(vm.runInContext('savedRevision',ctx),ctx.revision);
 assert.equal(ctx.getDraft().body,'断线前待写');assert.equal(sent('seen').length,1);
});

test('the Windows draft adapter carries the delivery counter separately from edit serial',()=>{
 const native={peerPresentation:peer},out=[];
 vm.runInNewContext(readFileSync(path.join(__dirname,'../windows-native/peer.js'),'utf8'),native);
 const frame={event:'draft',draft,seen:'shown',serial:2,rev:4,delivery:7};
 native.desktopPeerEvent(JSON.stringify(frame),(...row)=>out.push(row),()=> '工作联系函',['工作联系函']);
 assert.deepEqual(out[0],['draft',2,'shown','工作联系函',7]);
});

test('a hidden photo letter still needs consent before changing the active notice',async()=>{
 const r=await room(false),{ctx,deliver,sent}=r;
 let questions=0;
 ctx.projectUI.active=true;
 ctx.projectUI.choose=()=>assert.fail('switched away from the notice');
 ctx.photoDrafts.active=kind=>kind==='工作联系函'?'old-photo-slot':'';
 ctx.confirm=()=>++questions===1;
 deliver({event:'draft',serial:0,delivery:1,rev:4,seen:'new',draft});
 assert.equal(questions,2);assert.equal(ctx.revision,0);
 assert.equal(sent('seen').length,0);assert.equal(sent('stop').length,1);
 assert.equal(r.storage.has('draft'),false);
});

// Run real project normalization and flush against an isolated working slot.
// Mimic the same editor change notification and stamp order as changedDoc.
function projectSlot(r,kind){
 const {ctx,storage}=r;
 const code=source('project-editor'),flush=code.slice(code.indexOf('let largeJob=null;'),code.indexOf('function canSwitch()'));
 let shown,refused=false,attempts=0;
 Object.assign(ctx,{api:project,kind,active:()=>true,unwritten:false,saveTimer:0,stamp:0,
  draftKey:()=> 'slot',get:()=>shown,say:noop});
 vm.runInContext(flush,ctx);
 ctx.photoDrafts.flush=()=>Promise.resolve();
 ctx.photoDrafts.saveText=(_kind,k,v)=>{
  attempts++;
  if(refused)throw Object.assign(Error('permission denied'),{name:'SecurityError'});
  storage.set(k,v);
 };
 ctx.projectUI={active:true,get:ctx.get,flush:ctx.flush,get unwritten(){return ctx.unwritten},get stamp(){return ctx.stamp},
  choose(_kind,d){shown=d;ctx.stamp++;ctx.unwritten=true;ctx.flush();return true},
  receiveEdit(d){shown=d;ctx.letterPeers.changed();ctx.stamp++;ctx.unwritten=true}};
 return {get:ctx.get,attempts:()=>attempts,deny:v=>{refused=v}};
}
async function structuredRoom(){
 const r=await room(false),{ctx,deliver,storage}=r;
 const kind=require('../src/daily.js').handover.kind;
 const doc=project.blank(kind);doc.handover.project='合成项目';
 Object.assign(doc.handover.systems[0],{count:'0',detail:'旧的模拟检查',bold:true});
 const slot=projectSlot(r,kind);
 const frame=(delivery,draft,rev=4)=>deliver({event:'draft',delivery,serial:0,rev,seen:'view-'+delivery,draft});
 const wire=peer.wire(doc);frame(1,wire);
 assert.equal(r.sent('seen').length,1);assert.equal(slot.attempts(),1);
 return {...r,...slot,wire,frame,saved:()=>JSON.parse(storage.get('slot'))};
}

test('missing required structured data cannot replace an existing report with local defaults',async()=>{
 const r=await structuredRoom(),partial={...r.wire};delete partial.handover;
 r.frame(2,partial,5);
 assert.equal(r.get().handover.project,'合成项目','incomplete view replaced the current project');
 assert.equal(r.sent('seen').length,1);assert.equal(r.sent('stop').length,1);
 const group=peer.wire(project.blank(require('../src/daily.js').handover.group.kind));
 for(const wire of [r.wire,group]){
  for(const handover of [null,{},undefined])assert.throws(()=>peer.check({...wire,handover}));
 }
});

test('restoring an empty structured field survives refusal and a fresh delivery of the same view',async()=>{
 const r=await structuredRoom(),undo=JSON.parse(JSON.stringify(r.wire));
 Object.assign(undo.handover.systems[0],{detail:'',bold:false});
 r.frame(2,undo,5);r.deny(true);
 const stamp=r.ctx.stamp;
 r.deliver({...initial,rev:5,phase:'offline'});await tick();
 assert.match(r.ctx.letterPeers.summary(),/暂存失败/);
 assert.equal(r.saved().handover.systems[0].detail,'旧的模拟检查');
 // Reconnect issues a NEW receipt, even for an identical snapshot.
 r.frame(3,Object.fromEntries(Object.entries(undo).reverse()),5);
 r.deliver({...initial,rev:5});
 assert.match(r.ctx.letterPeers.summary(),/暂存失败/,'same-view replay erased the refused write');
 assert.equal(r.ctx.stamp,stamp);assert.equal(r.attempts(),2);
 assert.deepEqual(r.sent('seen').map(e=>e.seen),['view-1','view-2','view-3']);
 await r.click('重试暂存');assert.match(r.ctx.letterPeers.summary(),/暂存失败/);
 r.deny(false);await r.click('重试暂存');
 assert.doesNotMatch(r.ctx.letterPeers.summary(),/暂存失败/);
 const row=r.saved().handover.systems[0];
 assert.deepEqual([row.detail,row.count,row.bold],['','0',false]);
 assert.equal(r.sent('edit').length,0);
});

test('structured restore rejects late status, denied backups and stale approval after a newer view',async()=>{
 const r=await structuredRoom(),{ctx,deliver,sent,click}=r;
 const newer={...r.wire,handover:{...r.wire.handover,project:'更新后的项目'}};
 r.frame(2,newer,5);deliver({...initial,rev:5});
 await click('查看修改记录');r.paint();
 const key=sent('history').at(-1).key;
 deliver(initial); // delayed version 4, after version 5
 deliver({event:'history',key,rev:5,entries:[item('restore-5',5)]});
 const button='恢复这次修改前的内容';
 assert.ok(r.find(button),'late status discarded current history');
 const put=ctx.localStorage.setItem;
 ctx.localStorage.setItem=()=>{throw Error('permission denied')};
 await click(button);assert.equal(sent('restore').length,0);assert.match(r.messages(),/未替换/);
 ctx.localStorage.setItem=put;
 let approve;
 ctx.photoDrafts.large=()=>true;
 ctx.photoDrafts.save=()=>new Promise(ok=>{approve=ok});
 const pending=click(button);
 r.frame(3,r.wire,6);deliver({...initial,rev:6});
 approve(true);await pending;
 assert.equal(sent('restore').length,0);
 assert.equal(r.get().handover.project,'合成项目');
 r.frame(2,newer,5);
 assert.equal(r.get().handover.project,'合成项目');
 assert.equal(sent('seen').length,3);
});

test('a genuinely newer structured view must stay retryable while writes are refused',async()=>{
 const r=await structuredRoom(),cleared=JSON.parse(JSON.stringify(r.wire));
 cleared.handover.systems[0].detail='';
 r.frame(2,cleared,5);r.deny(true);
 r.deliver({...initial,rev:5,phase:'offline'});await tick();
 assert.match(r.ctx.letterPeers.summary(),/暂存失败/);
 r.deliver({...initial,rev:6});
 const latest=JSON.parse(JSON.stringify(r.wire));
 latest.handover.systems[0].detail='新的模拟检查';
 r.frame(3,latest,6);await tick();
 assert.equal(r.get().handover.systems[0].detail,'新的模拟检查');
 assert.equal(r.saved().handover.systems[0].detail,'旧的模拟检查');
 assert.match(r.ctx.letterPeers.summary(),/暂存失败/,'new view hid an ongoing permission failure');
 r.deny(false);await r.click('重试暂存');
 assert.equal(r.ctx.unwritten,false);assert.equal(r.sent('edit').length,0);
 assert.equal(r.saved().handover.systems[0].detail,'新的模拟检查');
});

test('required table and branding sections distinguish absence from an intentional empty table',()=>{
 const d=project.blank('对外通知');
 d.rows=[['合成事项','甲','待查']];d.headers=['事项','人员','状态'];
 d.noticeLogos={left:'none',right:'none'};
 const wire=peer.wire(d);
 assert.deepEqual(peer.check({...wire,rows:[]}).rows,[]);
 const accepted=['rows','headers','noticeLogos'].filter(k=>{
  const partial={...wire};delete partial[k];
  try{peer.check(partial);return true}catch{return false}
 });
 assert.deepEqual(accepted,[],'missing required sections silently fell back to defaults');
});

// A single shape fixture for the shared sparse transport, not a template.
// Deleting a property must not be confused with replacing it by null or ''.
test('structured edits preserve clear, delete, zero and undo across acknowledged snapshots',()=>{
 const stream=peer.editStream(),copy=o=>JSON.parse(JSON.stringify(o));
 const state={contract:{price:'5'},request:{project:'甲'},job:{note:'乙'},rect:{items:['丙']},
  daily:{total:'2'},handover:{systems:[{bold:true}]},sheet:{count:1},rows:[['甲','乙','丙']],
  headers:['甲','乙','丙'],noticeLogos:{left:'north'},marks:{body:[1]},typography:{title:14},generated:{p1:'甲'}};
 const original=copy(state),snapshot=stream.packet(state,'one',1,0).draft;
 Object.assign(state,{contract:{price:''},request:{project:null},job:{},rect:{items:[]},
  daily:{total:'0'},sheet:{count:0},rows:[],marks:{},typography:{}});
 state.handover.systems[0].bold=false;state.headers[0]='新';state.noticeLogos.left='none';delete state.generated;
 const cleared=copy(state);
 const apply=(d,packet)=>{
  assert.ok(packet.patch);
  for(const {p,d:del,v} of copy(packet.patch)){
   const k=p.pop(),parent=p.reduce((obj,part)=>obj[part],d);
   if(del)delete parent[k];else parent[k]=v;
  }
  return d;
 };
 assert.deepEqual(copy(snapshot),original);
 assert.deepEqual(apply(copy(snapshot),stream.packet(state,'one',2,1)),cleared);
 assert.deepEqual(apply(copy(cleared),stream.packet(original,'one',3,2)),original);
 assert.deepEqual(copy(stream.packet(state,'one',4,1).draft),cleared,'old acknowledgement used as a patch base');
});

test('joint dispatch retains revoked publication and rejects incomplete views before replacing or fetching',async()=>{
 const d={...project.blank('印发通知'),issuer:'甲局',dept:'乙局',title:'合成规则',date:'2026-01-02',
  to:'各站：',body:'合成正文。',attachments:'附图一（名称）',dispatch:{prefix:'甲发',year:'',serial:'21',note:true}};
 const r=await room(false),{ctx,deliver,sent}=r;
 let shown,edits=0;
 ctx.projectUI={active:true,stamp:0,unwritten:false,get:()=>shown,flush:()=>true,
  choose(_kind,v){shown=v;return true},receiveEdit(v){shown=v;edits++}};
 const frame=(delivery,draft)=>deliver({event:'draft',serial:0,seen:'joint-'+delivery,delivery,rev:delivery+3,draft});
 const wire=peer.wire(d);
 frame(1,wire);
 const next=peer.wire({...d,date:'2027-01-03',dispatch:{...d.dispatch,note:false}});
 frame(2,next);
 const m=project.prepare(shown).m;
 assert.equal(m.no,'甲发〔2027〕21号');
 assert.ok(m.items.some(i=>i.text.includes('甲局　　乙局')));
 assert.ok(!m.items.some(i=>i.text.includes('此件公开发布')));
 assert.equal(shown.attachments,d.attachments);
 const partial={...next};delete partial.dept;
 frame(3,partial);
 assert.equal(shown.dept,'乙局','a legacy view erased the joint issuer');
 assert.equal(edits,1);assert.equal(sent('seen').length,2);assert.equal(sent('stop').length,1);
 assert.equal(sent('browse')[0].dispatch,true);
 const old=await room(false);
 const ref={sha:'a'.repeat(64),type:'png',size:20,w:2,h:2};
 const bad={...next,sheet:{photos:[ref]}};
 old.deliver({event:'draft',serial:0,seen:'wrong',delivery:1,rev:4,draft:bad});
 assert.equal(old.sent('fetch').length,0);assert.equal(old.sent('seen').length,0);
 assert.equal(old.sent('stop').length,1);assert.equal(old.ctx.revision,0);
});

test('joint dispatch reconnect keeps four pictures through a rejected photo write and retries only the latest caption',async()=>{
 const {nativeDispatch,noticeWithFigures}=require('./peer-dispatch.cjs');
 const {bytes,w,h}=require('./peer-pictures.cjs');
 const {createHash}=require('node:crypto');
 const r=await room(false),{ctx,deliver,sent}=r,d=noticeWithFigures(),win=nativeDispatch();
 const slot=projectSlot(r,d.kind);
 const timers=[];
 let reject=true,saved,saveJob,attempts=0;
 Object.assign(ctx,{wordArchive:{},Blob,from64:url=>bytes({url}),Image:class{
  async decode(){this.naturalWidth=w;this.naturalHeight=h}
 },setTimeout:(fn,ms)=>ms===6?timers.push(fn):setTimeout(fn,ms)});
 vm.runInContext(source('word-letter'),ctx);
 ctx.filing.digest=async blob=>createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex');
 ctx.photoDrafts.large=doc=>doc.blocks.length>0;
 ctx.photoDrafts.save=doc=>{
  attempts++;
  const captured=JSON.stringify(doc);
  saveJob=Promise.resolve().then(()=>{
   if(reject)throw Error('storage refused');
   saved=JSON.parse(captured);return true;
  });
  return saveJob;
 };
 ctx.photoDrafts.flush=()=>saveJob.then(noop,noop).then(noop);
 assert(sent('browse')[0].dispatchPhotos);
 win.call('load',d);const wire=JSON.parse(win.call('peerWire'));
 function view(n,draft){deliver({event:'draft',delivery:n,serial:0,seen:'view-'+n,rev:3+n,draft})}
 view(1,wire);assert.equal(sent('fetch').length,1);
 for(let next=win.call('peerSeed'),i=0;next;next=win.call('peerSeed'),i++){
  const piece=JSON.parse(next);
  if(i===5){
   deliver({...initial,phase:'offline'});deliver(initial);view(1,wire);
   assert.equal(sent('fetch').length,7);
  }
  assert.equal(slot.get(),undefined);assert.equal(sent('seen').length,0);
  assert.deepEqual(sent('fetch').at(-1),{cmd:'fetch',key:piece.key,offset:piece.offset});
  deliver({event:'chunk',...piece});await tick();timers.shift()?.();
 }
 await tick();
 assert.equal(sent('seen').length,1);assert.equal(attempts,1);
 assert.deepEqual(JSON.parse(JSON.stringify(slot.get().blocks)),d.blocks);
 assert(ctx.unwritten);assert.equal(saved,undefined);
 deliver({...initial,phase:'offline'});await tick();
 assert.match(ctx.letterPeers.summary(),/暂存失败/);
 deliver({...initial,rev:5});
 win.call('set',{'blocks.2.caption':'复核后南侧','dispatch.note':'false'});
 const next=JSON.parse(win.call('peerEdit',['joint-1',1,0])).draft;
 view(2,next);await tick();
 assert.equal(slot.get().blocks[2].caption,'复核后南侧');assert(ctx.unwritten);
 view(1,wire);assert.equal(slot.get().blocks[2].caption,'复核后南侧');
 reject=false;await r.click('重试暂存');await tick();
 assert(!ctx.unwritten);assert.doesNotMatch(ctx.letterPeers.summary(),/暂存失败/);
 d.blocks[2].caption='复核后南侧';
 assert.deepEqual(saved.blocks,d.blocks);assert(!saved.dispatch.note);
 assert.equal(sent('fetch').length,9);assert.equal(sent('seen').length,2);assert.equal(sent('edit').length,0);
});
