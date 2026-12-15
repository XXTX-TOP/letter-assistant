'use strict';
require('./hosted-only.cjs');
const path=require('node:path'), fs=require('node:fs');
const {items}=require('../src/catalog.js'), letter=require('../src/letter.js');
const ct=require('../src/contract.js'), project=require('../src/project.js');
const docs=[{...letter.defaults(),subject:'测试',to:'示例单位',org:'示例单位',branch:'',version:1,sync:true,level:'普通',embed:true,blocks:[]}];
for(const [name,spec] of items){
 if(spec.privateLetter)continue;
 const d=project.blank(name);
 d.issuer='';d.dept='';
 if(d.contract){
  for(const type of ['service','sump','pump']) docs.push({...d,contract:ct.blank(type)});
 }else docs.push(d);
}
fs.writeFileSync(path.join(process.env.RUNNER_TEMP,'peer-templates.json'),JSON.stringify(docs));

// The same ES module is embedded in the standalone Win32 and macOS editors.
// Replay real serialized UI messages through the Go helper on every runner.
const peer=require('../src/peer-state.js'),assert=require('node:assert/strict');
{
 const self={id:'a'.repeat(64),name:'合成甲'},other={id:'b'.repeat(64),name:'合成甲',field:'正文'};
 const s={self,people:[self,other],phase:'online',pending:[],conflicts:[]};
 assert.equal(peer.status(s),'合成甲 · BBBBBBBB · 正文');
 assert.equal(peer.status({...s,phase:'offline',dirty:true}),'已离线，本机修改未同步');
 assert.equal(peer.status({...s,phase:'offline',conflicts:[{}]}),'已离线，有 1 处冲突');
 assert.equal(peer.status({...s,phase:'ended',conflicts:[{},{}]}),'共享已结束，有 2 处冲突');
 assert.equal(peer.receipt(other,4),'版本未确认');
 assert.equal(peer.receipt({...other,applied:0},4),'等待应用');
 assert.match(peer.member({...other,applied:1},self.id,4),/正在填写正文.*已应用第 1 版，待更新/);
 const state={...s,mode:'host',rev:4,in:12,out:13,people:[self,other,{id:'3',applied:4},{id:'4',applied:0}]};
 assert.deepEqual(peer.delivery(state),{total:3,applied:1,pending:2});
 assert.match(peer.description(state),/对方已应用 1\/3/);
 assert.doesNotMatch(peer.description({...state,phase:'offline'}),/已应用/);
 assert.equal(peer.receipt({...other,applied:5},4),'版本未确认');
}
const stream=peer.editStream();
const d={format:'project-document/v1',kind:'报告',body:'合成点位待复验。\n'.repeat(3250)+'🌿旧记录',
 title:'模拟月报',date:'2026-12-03',rows:[['甲','初始'],['乙','待复核']],meta:{contact:'示例',calendar:'',note:null}};
const fixture=[];
function step(f,ack=fixture.length){
 f(d);
 const msg=stream.packet(d,'',fixture.length+1,ack);
 const raw=JSON.stringify(msg),expected=JSON.stringify(d);
 fixture.push({msg:JSON.parse(raw),expected:JSON.parse(expected)});
 return msg;
}
assert(step(()=>{}).draft);
assert(step(v=>{v.body=v.body.slice(0,-5)+'🌲新记录'}).patch[0].t.i==='🌲新');
assert(step(v=>{v.rows[1][1]='有变化';v.meta.note=null;delete v.meta.contact;v.meta.flag=true}).patch.length===3);
assert(step(v=>{v.rows.push(['丙','新增']);v.meta.note='';v.body='🌐'+v.body}).patch);
assert(step(v=>{v.title='未确认前需要完整快照'},0).draft);
assert(step(v=>{v.body=v.body.slice(2);v.meta={note:null};v.rows.pop()}).patch);
stream.reset();
assert(step(v=>{v.title='断线重连'}).draft);
assert(step(v=>{v.body=v.body.replace('🌲','🛠️')}).patch);
fs.writeFileSync(path.join(process.env.RUNNER_TEMP,'peer-editor.json'),JSON.stringify(fixture));
console.log('UI handoff change',Buffer.byteLength(JSON.stringify(fixture[1].msg)),'bytes for',Buffer.byteLength(JSON.stringify(d)),'byte fixture');

// Both editors share this serializer. Simulate editing source counts after
// transfer and ensure yesterday's evidence is never treated as a derived field.
{
 const api=require('../src/daily.js');
 const draft=project.blank(api.kind);
 Object.assign(draft.daily,{project:'合成项目',soldTotal:'12',soldClosed:'9',unsoldTotal:'8',unsoldClosed:'4',
  urgentHomes:'2',urgentFull:'1',urgentTotal:'3',urgentClosed:'2',sourceOpen:'77',
  previous:{project:'合成项目',date:'2026-01-02',total:'16',closed:'11'},
  trades:[{...api.trade('消防'),pending:'待复验'}],
  workRates:[{company:'合成单位',trade:'弱电',total:'4',closed:''}]});
 const sent=peer.wire(draft);
 assert(sent.daily.salesAuto);
 for(const [key] of [...api.ratios,...api.balances,['total'],['closed']])assert(!(key in sent.daily),key);
 const q=peer.check({...sent,daily:{...sent.daily,soldTotal:'14',urgentFull:'2'}}).daily;
 assert.deepEqual([q.total,q.closed,q.open,q.rate,q.urgentHomeRate,q.soldOpen,q.salesAuto],['22','13','9','59.09%','100%','5',true]);
 assert.deepEqual([q.sourceOpen,q.sourceSoldOpen,q.sourceUrgentPartial,q.previous.total,q.previous.closed],['77','','','16','11']);
 assert.equal(q.trades[0].pending,'待复验');
 assert.equal(q.workRates[0].closed,'');
 const manual=peer.wire({...sent,daily:{...sent.daily,salesAuto:false,total:'99',closed:'0'}});
 assert.deepEqual([manual.daily.total,manual.daily.closed,manual.daily.salesAuto],['99','0',false]);
 assert.throws(()=>peer.wire({...sent,daily:{...sent.daily,workRates:[{rate:'100%'}]}}));
 assert.throws(()=>peer.check({format:'project-template/v1',draft}));
 assert.throws(()=>peer.check({format:project.format,kind:api.kind}));
 const staff=project.blank('考核单');
 assert.throws(()=>peer.check({...staff,sheet:{...staff.sheet,approval:'不应写入'}}));
 assert.equal(peer.check(peer.wire(staff)).sheet.employeeId,'');
}

// Exercise the same consent boundary and image slots on the existing runners.
require('./peer-photo-checks.cjs');
