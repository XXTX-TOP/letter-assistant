'use strict';
require('./hosted-only.cjs');
const assert=require('node:assert/strict'),{pathToFileURL}=require('node:url'),path=require('node:path');
const peer=require('../src/peer-state.js'),project=require('../src/project.js');
const sample=project.blank('户内整改日报');
Object.assign(sample.daily,{total:'12331',closed:'123',homes:'48',full:'9',urgentTotal:'100',urgentClosed:'50'});
const base=peer.wire(sample);
for(const k of ['open','rate','partial','urgentOpen'])assert.equal(k in base.daily,false);
const merged=peer.check({...base,daily:{...base.daily,total:'20000',closed:'5000'}});
assert.deepEqual([merged.daily.open,merged.daily.rate,merged.daily.partial,merged.daily.urgentOpen,merged.daily.sourceOpen],
 ['15000','25%','39','50','']);
assert.deepEqual(peer.move('甲乙','新甲乙',1,2),[2,3]);
assert.throws(()=>peer.wire({...sample,blocks:[{kind:'point'}]}));
assert.throws(()=>peer.wire({sheet:{photos:[{}]}}));
const actor={name:'示例甲',id:'a'.repeat(64),host:true},other={name:'<b>乙</b>',id:'b'.repeat(64),field:'正文'};
const st={event:'status',phase:'host',mode:'host',self:actor,people:[actor,other],rev:1,rooms:[],room:'DEAD-BEEF',
 in:0,out:0,conflicts:[],pending:[],serial:0,choiceKey:''};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const browser=await require('playwright-core').chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({offline:true,viewport:{width:1140,height:840},colorScheme:'dark'}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('unexpected network')});
  p.on('dialog',d=>d.accept());p.setDefaultTimeout(5000);
  await p.addInitScript(()=>{
   window.out=[];
   window.webkit={messageHandlers:{letterPeer:{async postMessage(v){out.push(JSON.parse(v));return true}}}};
  });
  const deliver=e=>p.evaluate(data=>letterPeers.receive(data?JSON.stringify(data):''),e);
  const call=cmd=>p.evaluate(c=>out.filter(e=>e.cmd===c),cmd);
  // Observe clicks *after* the room guard, without opening a picker or
  // generating an actual file. Local draft saving must remain reachable.
  const permitted=(...ids)=>p.evaluate(keys=>{
   const passed=[];
   const probe=e=>{passed.push(e.target.id);e.preventDefault();e.stopImmediatePropagation()};
   document.addEventListener('click',probe,true);
   try{for(const key of keys)$(key).click()}finally{document.removeEventListener('click',probe,true)}
   return passed;
  },ids);
  const outputs=['save','export','printPdf','blankForm'];
  await p.goto(pathToFileURL(path.resolve('dist/macos/LetterAssistant.html')).href);
  assert.deepEqual(await call('host'),[]);
  await p.click('#peerButton');
  assert.equal(await p.getAttribute('#peerButton','aria-expanded'),'true');
  assert(await p.evaluate(()=>{
   const paper=$('desk').getBoundingClientRect(),dock=$('peerPanel').getBoundingClientRect();
   return dock.top>=paper.bottom-1&&paper.height>160&&dock.bottom<=innerHeight+1;
  }));
  await p.keyboard.press('Escape');
  assert.equal(await p.getAttribute('#peerButton','aria-expanded'),'false');
  assert(await p.isHidden('#peerPanel'));
  assert(await p.evaluate(()=>document.activeElement===$('peerButton')));
  await p.fill('#subject','共享前的合成稿');
  await p.click('#peerButton');await p.fill('#peerName','示例甲');
  await p.evaluate(()=>{
   const keep=draftShelf.keep,consent=window.confirm;
   draftShelf.keep=()=>false;window.confirm=s=>!s.includes('未能在');
   try{$('peerHost').click()}finally{draftShelf.keep=keep;window.confirm=consent}
  });
  assert.deepEqual(await call('host'),[]);
  // Cancelling while a pinned backup is pending must not start a helper
  // or send a stop command to a channel that was never opened.
  await p.evaluate(async()=>{
   const {large,save}=photoDrafts;
   let done;
   photoDrafts.large=()=>true;
   photoDrafts.save=()=>new Promise(resolve=>{done=resolve});
   try{
    $('peerHost').click();$('peerLeave').click();
    done(true);await Promise.resolve();
   }finally{Object.assign(photoDrafts,{large,save})}
  });
  assert.deepEqual(await call('host'),[]);
  assert.deepEqual(await call('stop'),[]);
  await p.click('#peerHost');
  const host=(await call('host'))[0];
  assert.equal(host.overlay,undefined);
  assert.equal(host.draft.version,1);assert.equal(host.draft.blocks.length,0);
  assert.equal(await p.evaluate(()=>JSON.parse(JSON.parse(localStorage.getItem('bfwy.draft.recent.1'))[0].raw).subject),'共享前的合成稿');
  const hint='LA2-'+'y'.repeat(79);
  await deliver({...st,invite:hint});await p.waitForSelector('#peerBar');
  await p.waitForSelector('#peerInvite:read-only');
  assert.equal(await p.inputValue('#peerInvite'),hint);
  assert.equal(await p.innerText('#peerDirect'),'复制邀请');
  await p.click('#peerDirect');
  assert.equal((await call('direct')).length,0);
  assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes($('peerInvite').value)),false);
  await p.waitForFunction(()=>$('peerStats')?.textContent.includes('对方已应用 0/1'));
  const state=applied=>({...st,people:[{...actor,applied:1},{...other,applied}]});
  await deliver(state(0));
  await p.waitForFunction(()=>document.querySelectorAll('.peerReceipt')[1]?.textContent==='等待应用');
  const pendingWarning=await p.evaluate(()=>{
   let message='';
   const old=window.confirm;window.confirm=t=>{message=t;return false};
   try{$('peerLeave').click();return message}finally{window.confirm=old}
  });
  assert.match(pendingWarning,/1 台在线电脑未确认应用第 1 版/);
  assert.equal((await call('stop')).length,0);
  await p.focus('.peerJump');
  await deliver(state(1));
  await p.waitForFunction(()=>$('peerStats').textContent.includes('对方已应用 1/1'));
  assert(await p.evaluate(()=>document.activeElement.matches('.peerJump')));
  await p.click('.peerJump');
  assert(await p.evaluate(()=>$('body').classList.contains('peerLocated')));
  assert.equal((await call('edit')).length,0);
  await deliver({...state(1),rev:2});
  await p.waitForFunction(()=>$('peerStats').textContent.includes('对方已应用 0/1'));
  assert.match(await p.locator('.peerReceipt').last().innerText(),/待更新/);
  await deliver({...st,people:[{...actor,applied:1},{...other,name:'合成乙',applied:1}]});
  await p.waitForFunction(()=>$('peerStats').textContent.includes('对方已应用 1/1'));
  await p.locator('#peerPanel').screenshot({path:'dist/peer-screen.png'});
  await deliver(st);
  assert.deepEqual(await permitted('fresh','open','importWord','shelfButton',...outputs),outputs);
  await deliver({event:'change',entry:{actor:other,own:false,changes:[{name:'主题',before:'甲',after:'乙'}]}});
  await p.waitForFunction(()=>$('peerBar').textContent.includes('BBBBBBBB 修改了主题'));
  assert.equal(await p.locator('#peerBar b').count(),0);
  assert.equal(await p.locator('.peerRow span b').count(),0);
  await p.evaluate(()=>{
   const el=document.getElementById('body');el.focus();
   el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
   el.value='处置';el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
  });
  await deliver({event:'draft',draft:{...host.draft,to:'示例部门'},seen:'B',serial:0});
  await pause(180);assert.equal((await call('edit')).length,0);
  assert.notEqual(await p.inputValue('#to'),'示例部门');
  await p.evaluate(()=>{
   const el=document.getElementById('body');
   el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));el.setSelectionRange(1,1);
  });
  await p.waitForFunction(()=>out.some(o=>o.cmd==='edit'));
  const edit=(await call('edit'))[0];assert.equal(edit.seen,'');
  await deliver({event:'draft',draft:{...edit.draft,to:'示例部门'},seen:'C',serial:1});await deliver({...st,serial:1,rev:2});
  await deliver({event:'draft',draft:{...host.draft,body:'过期'},seen:'old',serial:0});
  assert.deepEqual(await p.evaluate(()=>{
   const el=document.getElementById('body');return [el.value,el.selectionStart,document.activeElement===el,document.getElementById('to').value];
  }),['处置',1,true,'示例部门']);
  await pause(200);assert.equal((await call('edit')).length,1);
  assert.deepEqual(await call('seen'),[{cmd:'seen',seen:'C',serial:1}]);
  await p.evaluate(()=>projectUI.choose('对外通知'));
  assert.equal(await p.evaluate(()=>projectUI.kind),'工作联系函');
  await deliver({...st,serial:1,conflicts:[{field:'数量',local:'12',remote:'21'}],choiceKey:'proof'});
  assert.deepEqual(await permitted(...outputs),['save']);
  await p.getByRole('button',{name:'保留我的'}).click();
  assert.deepEqual((await call('resolve'))[0],{cmd:'resolve',key:'proof',choice:'local'});
  await deliver({...st,serial:1,conflicts:[{field:'数量',local:'12',remote:'21'},{field:'日期',local:'9日',remote:'8日'}],choiceKey:'mixed'});
  await p.getByRole('button',{name:'采用对方的'}).nth(1).click();
  assert.deepEqual((await call('resolve'))[1],{cmd:'resolve',key:'mixed',choice:'remote',index:1});
  await deliver({...st,serial:1});await p.click('.peerHistory');
  await deliver({event:'history',entries:[{actor:other,time:'08:01:02',own:false,count:1,token:'z',changes:[{name:'标题',before:'A',after:'<img src=x>'}]}]});
  assert.equal(await p.locator('#peerPanel article img').count(),0);
  assert.match(await p.locator('#peerPanel article').innerText(),/<img src=x>/);
  assert.equal(await p.locator('#peerPanel article button').count(),0);
  await deliver({event:'history',entries:[actor,other].map((a,i)=>({actor:a,time:'08:02:02',own:i===0,count:1,token:String(i),
   changes:[{name:'主题',before:'前文',after:'修改'+i}]}))});
  await p.selectOption('#peerAuthor',other.id);
  assert.equal(await p.locator('#peerPanel article').count(),1);
  assert.match(await p.locator('#peerPanel article').innerText(),/修改1/);
  await p.selectOption('#peerAuthor','');
  assert.equal(await p.locator('#peerPanel article').count(),2);
  await p.click('#peerLeave');await deliver(null);
  await p.click('#peerBrowse');
  await deliver({...st,mode:'browse',phase:'browse',rooms:[{key:'invite',code:'ABCD-1234'}],people:[other]});
  await p.click('.peerJoin');assert.equal((await call('join'))[0].key,'invite');
  await deliver({...st,self:other,mode:'guest',phase:'confirm',pending:[{key:'pair',peer:actor,code:'0000 9999'}]});
  await p.click('.peerVerify .primary');
  assert.deepEqual((await call('confirm'))[0],{cmd:'confirm',key:'pair',code:'0000 9999'});
  await deliver({event:'draft',serial:0,draft:base,seen:'new'});
  assert.equal(await p.evaluate(()=>projectUI.kind),sample.kind);
  await deliver({event:'draft',serial:0,draft:{...base,daily:{...base.daily,closed:'1000'}},seen:'newer'});
  assert.equal(await p.evaluate(()=>projectDocs.normalize(projectUI.get()).daily.open),'11331');
  await deliver({...st,mode:'guest',phase:'connecting',self:other});
  assert.deepEqual(await permitted(...outputs),['save']);
  await deliver({...st,mode:'guest',phase:'offline',self:other});
  assert.deepEqual(await permitted('dailyReadLedger','dailyNext','dailyContinue','dailyRoll',...outputs),['save']);
  // Leave inside the input task, before either the bridge or autosave debounce.
  assert.deepEqual(await p.evaluate(()=>{
   const el=document.querySelector('#dailyFields [data-daily="closed"]');
   el.value='1002';el.dispatchEvent(new InputEvent('input',{bubbles:true}));
   const status=letterPeers.summary();$('peerLeave').click();
   const local=JSON.parse(localStorage.getItem('bfwy.project.document.1.'+projectUI.kind));
   return [status,local.daily.closed,local.daily.open];
  }),['已离线，本机修改未同步','1002','11329']);
  await deliver(null);
  assert.deepEqual(await permitted('fresh','open','importWord',...outputs),['fresh','open','importWord',...outputs]);
  // One shared original in two slots. No image data in any text change;
  // guest must not ACK or replace the current view until verification.
  await p.evaluate(()=>{
   projectUI.choose('工作联系函');window.out=[];
   const canvas=document.createElement('canvas');canvas.width=18;canvas.height=12;
   canvas.getContext('2d').fillRect(1,2,5,6);
   const pic={w:18,h:12,url:canvas.toDataURL('image/png')};
   const d=getDraft();
   d.blocks=[{kind:'point',caption:'',place:'甲',drawing:'示意',advice:'复测',trade:'合成',problem:'初始',pics:[pic,{...pic}]}];
   restore(d);
  });
  await p.click('#peerHost');
  await p.waitForFunction(()=>out.some(e=>e.cmd==='attach'));
  const first=(await call('host'))[0],pieces=await call('attach');
  assert.equal(first.media,true);assert.equal(pieces.length,1);
  assert(!JSON.stringify(first).includes('base64'));
  assert.equal(first.draft.blocks[0].pics[1].sha,pieces[0].key);
  await deliver(st);
  await p.evaluate(()=>document.querySelector('#materials .remove').click());
  assert.equal(await p.locator('#materials .item').count(),1);
  await deliver({event:'draft',seen:'A',serial:0,draft:{...first.draft,blocks:[{...first.draft.blocks[0],problem:'同事修改'}]}});
  assert.equal(await p.inputValue('#materials [data-k=problem]'),'同事修改');
  await deliver(null);
  await p.evaluate(()=>{restore({});window.out=[]});
  await p.click('#peerBrowse');
  const connected={...st,mode:'guest',phase:'online',self:other};
  await deliver(connected);
  await deliver({event:'draft',serial:0,draft:first.draft,seen:'photo'});
  assert.equal((await call('seen')).length,0);
  assert.equal((await call('fetch')).length,1);
  assert.deepEqual(await permitted(...outputs),['save']);
  await deliver({event:'draft',serial:0,draft:host.draft,seen:'unexpected'});
  assert.equal((await call('seen')).length,0);
  assert.equal(await p.inputValue('#subject'),'');
  assert.equal(await p.locator('#materials .item').count(),0);
  await deliver({...connected,phase:'offline'});
  await p.getByRole('button',{name:'刷新网络'}).click();
  assert.equal((await call('refresh')).length,1);
  await deliver(connected);
  assert.deepEqual((await call('fetch'))[0],(await call('fetch'))[1]);
  await deliver({...pieces[0],event:'chunk'});
  await p.waitForFunction(()=>out.some(e=>e.cmd==='seen'));
  assert.deepEqual(await permitted(...outputs),outputs);
  assert.equal(await p.locator('#materials .thumb').count(),2);
  assert.equal(await p.evaluate(()=>blocks[0].pics[0]===blocks[0].pics[1]),true);
  await p.evaluate(()=>{
   const el=document.querySelector('#materials [data-k=advice]');
   el.value='后续修改';el.dispatchEvent(new InputEvent('input',{bubbles:true}));
  });
  await p.waitForFunction(()=>out.some(e=>e.cmd==='edit'));
  const photoEdit=(await call('edit'))[0];
  assert(!JSON.stringify(photoEdit).includes('base64'));
  assert.equal(photoEdit.draft.blocks[0].advice,'后续修改');
  assert.equal((await call('attach')).length,0);
  assert.equal(await p.evaluate(()=>{
   const el=$('body');el.value='通道关闭前的最后输入';el.dispatchEvent(new InputEvent('input',{bubbles:true}));
   letterPeers.receive('');
   return JSON.parse(localStorage.getItem('bfwy.letter.draft.1')).body;
  }),'通道关闭前的最后输入');
  await p.evaluate(()=>{restore({});window.out=[]});await p.click('#peerBrowse');
  await deliver(connected);
  await deliver({event:'draft',serial:0,draft:first.draft,seen:'bad'});
  await deliver({...pieces[0],event:'chunk',bytes:'AAAA'+pieces[0].bytes.slice(4)});
  await p.waitForFunction(()=>out.some(e=>e.cmd==='stop'));
  assert.equal((await call('seen')).length,0);
  assert.equal(await p.locator('#materials .item').count(),0);
  await deliver(null);
  await p.check('#peerAutoFind');await p.keyboard.press('Escape');
  await p.evaluate(()=>{window.out=[]});
  await p.click('#peerButton');
  assert.equal((await call('browse')).length,1);
  assert.equal((await call('host')).length,0);
  await deliver({...st,mode:'browse',phase:'browse',rooms:[{key:'new',code:'ABCD-1234'}],people:[]});
  await p.waitForSelector('.peerJoin');
  await p.evaluate(()=>{const b=document.querySelector('.peerJoin');b.click();b.click()});
  assert.equal((await call('join')).length,1);
  assert.deepEqual(await permitted(...outputs),['save']);
  await deliver({event:'error',message:'邀请已过期'});
  await p.waitForSelector('.peerJoin:enabled');
  await deliver(null);
  await p.uncheck('#peerAutoFind');
  await p.check('#peerOverlay');
  assert.equal(await p.innerText('#peerBrowse'),'粘贴跨网邀请');
  await p.click('#peerBrowse');
  assert.equal((await call('browse')).at(-1).overlay,true);
  const waiting={...st,mode:'browse',phase:'browse',overlay:true,room:'',people:[other]};
  await deliver(waiting);
  await p.waitForSelector('#peerInvite:read-write');
  assert.equal(await p.inputValue('#peerInvite'),'');
  await p.fill('#peerInvite',hint);
  await deliver({...waiting,rev:2});
  await p.waitForFunction(()=>document.activeElement===$('peerInvite'));
  assert.equal(await p.inputValue('#peerInvite'),hint);
  await p.evaluate(()=>{$('peerDirect').click();$('peerDirect').click()});
  assert.deepEqual(await call('direct'),[{cmd:'direct',code:hint}]);
  await deliver({event:'error',message:'跨网连接未成功'});
  await p.waitForSelector('#peerDirect:enabled');
  assert.equal(await p.inputValue('#peerInvite'),hint);
  await deliver({...waiting,mode:'guest',phase:'connecting'});
  await p.waitForSelector('#peerInvite',{state:'hidden'});
  assert.equal(await p.inputValue('#peerInvite'),'');
  await deliver(null);
  await p.waitForSelector('#peerOverlay');
  assert(!await p.isChecked('#peerOverlay'));
  assert.equal(await p.evaluate(code=>JSON.stringify(localStorage).includes(code),hint),false);
  await p.click('#peerBrowse');
  assert.equal((await call('browse')).at(-1).overlay,undefined);
  await deliver(null);
  console.log('Invitations: copy, paste, pending join guard, retry, local-only defaults and no persistence passed.');
  assert.deepEqual(errors,[]);console.log('Editor: pre-share backup, IME, caret, no echo, stale edits, conflicts, author, history, invitation, offline drafts, guarded outputs, verified photos and daily totals passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
