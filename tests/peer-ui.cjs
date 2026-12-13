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
  await p.goto(pathToFileURL(path.resolve('dist/macos/LetterAssistant.html')).href);
  assert.deepEqual(await call('host'),[]);
  await p.click('#peerButton');await p.fill('#peerName','示例甲');await p.click('#peerHost');
  const host=(await call('host'))[0];
  assert.equal(host.draft.version,1);assert.equal(host.draft.blocks.length,0);
  await deliver(st);await p.waitForSelector('#peerBar');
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
  await p.getByRole('button',{name:'保留我的'}).click();
  assert.deepEqual((await call('resolve'))[0],{cmd:'resolve',key:'proof',choice:'local'});
  await deliver({...st,serial:1});await p.click('.peerHistory');
  await deliver({event:'history',entries:[{actor:other,time:'08:01:02',own:false,count:1,token:'z',changes:[{name:'标题',before:'A',after:'<img src=x>'}]}]});
  assert.equal(await p.locator('#peerPanel article img').count(),0);
  assert.match(await p.locator('#peerPanel article').innerText(),/<img src=x>/);
  assert.equal(await p.locator('#peerPanel article button').count(),0);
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
  await deliver(null);
  assert.deepEqual(errors,[]);console.log('Editor: IME composition, caret, no echo, stale edits, conflicts, history, invitation, room switch and derived daily totals passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
