'use strict';
// Only the synthetic host from form-semantic; do not run its cases or start a worker.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {test}=require('node:test');
const host=fs.readFileSync(__dirname+'/form-semantic.cjs','utf8');
const stop=host.indexOf("\ntest('");assert.ok(stop>0);
const page=vm.runInNewContext(host.slice(0,stop)+'\npage',{require,__dirname,Event,AbortController,setImmediate});
const line='请统筹下一步。', prior='各方另行沟通。'.repeat(18);
function run(value,settings={}){
 const p=page({local:true,...settings});
 p.edit(value);p.advance(600);return p;
}
test('a long paragraph with a complete final sentence still has a bounded route',async()=>{
 for(const id of ['body','docBody']){
  const p=run(prior+line,{id});
  assert.equal(p.hints().length,0);
  assert.equal(p.requests.length,1);
  const r=p.requests[0];
  assert.equal(r.prefix,line);
  assert.ok(prior.endsWith(r.recent)&&r.recent.length+r.prefix.length<=240);
  await p.reply('请明确后续安排。');
  assert.equal(p.hints().at(-1).start,prior.length+line.length);
  assert.equal(p.el.value,prior+line);
 }
});
test('a local privacy veto cannot turn into model permission',()=>{
 const blocked=['报修人：合成甲','申 请 人：合成乙','登记人：合成丙','签署人：合成丁'];
 for(const label of blocked)for(const value of [label+'。\n'+line,prior+label+'。'+line]){
  const p=run(value);
  assert.equal(p.requests.length,0);
  assert.equal(p.c.letterSemanticCompletion.providerContext('工作联系函',line,value),null);
 }
});
test('never use an arbitrary tail, incomplete sentence, or a cut-off private field',()=>{
 for(const value of ['甲'.repeat(121),'甲'.repeat(121)+'，'+line,prior+'甲'.repeat(121),
  prior+'请核',prior+'合同编号：甲。'+line,prior+'联系方式：甲。'+line,
  '乙'.repeat(250)+line,prior+'请勿转交。'+line,prior+'已完成。'+line]){
  assert.equal(run(value).requests.length,0);
 }
});
test('long paragraph still prefers local cross-sentence choices',()=>{
 const p=run(prior+'屋顶有渗水。');
 assert.ok(p.hints()[0].alternatives.length>1);assert.equal(p.requests.length,0);
});
test('only explicit readiness may rebind a new host; no replies from the displaced bridge',async()=>{
 const p=page({local:true,enabled:false}),received=[];
 const install=()=>{p.c.webkit.messageHandlers.letterSemantic={postMessage(m){
  received.push({...m});return new Promise(()=>{});
 }}};
 install();p.c.letterSemanticCompletion.setReady(true);
 p.edit(line);p.advance(0);assert.equal(received.length,1);
 install();p.c.letterSemanticCompletion.setReady(true);
 assert.deepEqual(received.map(m=>m.action),['suggest','cancel']);
 assert.equal(received[1].id,received[0].id);
 p.edit('请安排现场查看。');p.advance(0);
 // Let the cancelled provider settle and hand off the slot, without moving the virtual clock.
 await new Promise(done=>setImmediate(done));
 assert.deepEqual(received.map(m=>m.action),['suggest','cancel','suggest']);
 assert.equal(received[2].prefix,'请安排现场查看。');
 p.c.letterSemanticCompletion.setReady(false);
 assert.deepEqual(received.map(m=>m.action),['suggest','cancel','suggest','cancel']);
 assert.equal(received[3].id,received[2].id);
});
test('replacing postMessage in place does not inherit the original grant',()=>{
 const p=page({local:true});let redirected=0;
 p.c.webkit.messageHandlers.letterSemantic.postMessage=()=>{redirected++};
 p.edit(line);p.advance(600);assert.equal(redirected,0);
});
test('late reply after a long paragraph is withdrawn cannot reach the next field',async()=>{
 const p=run(prior+line);
 assert.equal(p.requests.length,1);
 p.c.projectUI.stamp++;p.c.letterCompletion.clear();
 assert.equal(p.requests[1].action,'cancel');
 await p.reply();assert.equal(p.hints().length,0);
});
test('an open clause after a full sentence carries the same context as a paragraph break',()=>{
 const first='现场标识需要统一。',second='就以上事宜，建议考虑';
 const inline=run(first+second),separate=run(first+'\n'+second);
 for(const p of [inline,separate]){
  assert.equal(p.requests.length,1);
  assert.equal(p.requests[0].recent,first);
  assert.equal(p.requests[0].prefix,second);
 }
});
test('a stale host result cannot settle a newly authorized request',async()=>{
 const p=run(line),received=[];
 assert.equal(p.requests[0].action,'suggest');
 p.c.webkit.messageHandlers.letterSemantic={postMessage(m){received.push({...m});return Promise.resolve('新建议。')}};
 p.c.letterSemanticCompletion.setReady(true);
 await p.reply('旧建议。');
 assert.equal(p.hints().length,0);
 assert.equal(p.requests[1].action,'cancel');
 p.edit('请安排现场查看。');p.advance(600);await new Promise(done=>setImmediate(done));
 assert.equal(received.length,1);
 assert.equal(p.hints().at(-1).suffix,'新建议。');
});
test('a deterministic option that becomes available during inference is not displaced',async()=>{
 const p=run(line,{local:false});
 assert.equal(p.requests.length,1);
 p.c.letterContextCompletion={suggest:()=>({suffix:'本地备选。'})};
 await p.reply('迟到的备选。');assert.equal(p.hints().length,0);
});
test('a detached endpoint settles without offering text or blocking a fresh grant',async()=>{
 const p=run(line),handlers=p.c.webkit.messageHandlers,endpoint=handlers.letterSemantic;
 assert.equal(p.requests.length,1);
 Object.defineProperty(handlers,'letterSemantic',{configurable:true,get(){throw Error('detached')}});
 await p.reply();assert.equal(p.hints().length,0);
 Object.defineProperty(handlers,'letterSemantic',{value:endpoint});
 p.c.letterSemanticCompletion.setReady(true);
 p.edit('请安排现场查看。');p.advance(600);
 assert.equal(p.requests.filter(r=>r.action==='suggest').length,2);
 await p.reply('新建议。');assert.equal(p.hints().at(-1).suffix,'新建议。');
});
test('semantic disambiguation stays off without the Mac context module',()=>{
 const p=page({local:false}),gate=p.c.letterSemanticCompletion.providerContext;
 assert.equal(typeof p.c.letterCompletion.nativeFallback(),'function');
 for(const prefix of ['请先调取消防验收底稿，','请调取传感器失效报告：']){
  assert.equal(gate('工作联系函',prefix,prefix),null);
 }
});
