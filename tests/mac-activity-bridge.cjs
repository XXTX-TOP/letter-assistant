// Run in Node without a UI or a provider. Observe messages after the real
// apply -> queueHint -> nativeContinuation/nativeOptions -> postMessage path.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const file=require.resolve('./native-suggestion-options.cjs'),src=fs.readFileSync(file,'utf8');
const end=src.indexOf('\nconst choices=');
assert(end>src.indexOf('function mount(')&&src.includes('function mount('));
const mount=vm.compileFunction(src.slice(0,end)+'\nreturn mount',['require','__dirname'],{filename:file})(require,__dirname);
const embedded=require('node:child_process').execFileSync('python3',['-B','-c',`
from pathlib import Path
from completion_catalog import embed_mac_words
print(embed_mac_words(Path('src/context-completion.js').read_text(encoding='utf8'),Path('.')))`],
 {cwd:require('node:path').resolve(__dirname,'..'),encoding:'utf8',maxBuffer:3*1024*1024});
const setup=new vm.Script(embedded);
// Exercise the real field bridge. A longer context match must keep its Tab
// target, but should leave the independently recognized word selectable.
for(const id of ['body','docBody']){
 const t=mount(id);
 setup.runInContext(t.ctx);
 function offer(text){
  const before=t.edits.length;
  t.send(text);t.tick();
  const last=t.hints().at(-1);
  assert.equal(t.el.value,text);
  assert.deepEqual(t.edits.slice(before),['beforeinput','input']);
  assert.equal(last?.start,text.length);
  return last;
 }
 for(const [left,expected] of [
  ['请检查消',['防设施','防']],
  ['请检查照',['明设备','明']],
  ['请检查排',['水沟','水口','水']]
 ]){
  const last=offer(left);
  assert.equal(last.suffix,expected[0]);
  assert.deepEqual(Array.from(last.alternatives||[]),expected,id+' '+left);
  assert.equal(last.ranked,true);
 }
 const limit=offer('请检查电');
 assert.deepEqual(Array.from(limit.alternatives),['源','器','梯','路','表']);
 const supply=offer('请检查供');
 assert.equal(supply.suffix,'水管网');
 // Only the notice lexicon also offers 水. Neither may add 电 to 水管网.
 assert.deepEqual(Array.from(supply.alternatives||[]),id==='body'?[]:['水管网','水']);
 assert.equal(offer('请检查消防').alternatives,undefined);
 assert.equal(offer('请勿检查照').suffix,'');
}
const cases=[
 ['家长会准备分班进行。请提前收集','参会回执'],
 ['第二批货物准备开箱验收。请准备','设备清单'],
 ['班车准备绕开南门。\n请告知','发车时间'],
 ['部门正在办理费用报销。请备齐','原始凭证'],
 ['新刊进入排版阶段。\n请检查','段落间距'],
 ['外墙防水需要做闭水试验。请留存','试验记录'],
 ['库房计划盘库。\n请核实','实盘数量'],
 ['家长会先放一放。\n轮到开箱验收了。请准备','装箱单','参会回执'],
 ['现场准备开箱验收。请准备设备清','单','设备清单'],
 ['家长会放在小礼堂。已提前收集',null,'参会回执'],
 ['礼堂正在开家长会。另有一事。请提前收集',null,'参会回执'],
 ['礼堂正在开家长会。取消收集',null,'参会回执'],
 ['礼堂正在开家长会。请提前收集',null,'参会回执',3],
 ['请准备',null,'设备清单'],
 ['请提前收集',null,'参会回执'],
 ['演出临近。请核实候','场区域','车地点'],
 ['车队将增加通勤车。请大家核对候车','地点'],
 ['准备演出。另有一事，通勤车准备改线。请确认候','车地点','场区域'],
 ['准备通勤车。改为讨论演出。请确认候','场区域','车地点'],
 ['讲师建议改用线上会议。请提前发一下会议','链接'],
 ['新品开始询价。麻烦补充报价','明细'],
 ['请提前告知停梯',null,'安排'],
 ['电梯保养计划正在排期。请提前告知停梯','安排'],
 ['电梯保养计划正在排期。先讲一个新的话题。请提前告知停梯',null,'安排'],
 ['准备安排电梯保养。已取消。请告知停梯',null,'安排'],
 ['准备安排电梯保养。周末准备办理门禁。请告知停梯',null,'安排'],
 ['来访预约开始受理。请确认接','待地点'],
 ['准备安排电梯保养。请告知停梯',null,'安排',1],
 ['关于现场罗工检查消防',null,'设施',64,'subject'],
 ['关于现场林经理检查消防',null,'设施',64,'subject'],
 ['关于艺术馆施工检查消防','设施',null,64,'subject'],
 ['关于工程现场检查消防','系统',null,64,'subject']
];
let failures=0;
for(const [left,want,avoid,room=64,id='body'] of cases){
 const t=mount(id,left.length+room,'工作联系函');
 setup.runInContext(t.ctx);
 t.send(left.slice(0,-1));t.send(left);t.tick();
 const messages=t.hints(),last=messages.at(-1);
 const options=last?.alternatives??(last?.suffix?[last.suffix]:[]);
 try{
  assert.equal(t.el.value,left);
  assert.deepEqual(t.edits,['beforeinput','input','beforeinput','input']);
  assert.ok(messages.every(m=>m.seq===2&&m.start===left.length));
  assert.ok(options.every(x=>x.length<=room));
  if(want)assert.ok(options.includes(want));
  if(avoid)assert.ok(!options.includes(avoid));
  if(!want&&id==='subject')assert.deepEqual(options,[]);
 }catch(e){failures++;console.error(left,options,e.message)}
}
console.log('mac-activity-bridge:',cases.length-failures,'passed,',failures,'failed');
if(failures)process.exitCode=1;

// Inspect local alternatives before other sources apply their priorities.
// The probe exposes the existing evaluator only inside this synthetic VM.
{
 const context=mount('body').ctx;
 const source=embedded.replace('const letterCollocations=', 'const letterCollocations=globalThis.probe=');
 new vm.Script(source).runInContext(context);
 for(const [history,clause,wanted] of [
  ['议题需要重新讨论','请整理发言',['摘要','提纲']],
  ['票据需要重新核对','请梳理开票',['信息','流程']],
  ['园区消杀分片进行','请提前告知',['消杀时间','消杀范围']]
 ]){
  const options=context.probe.suggest({history:[history],clause,heading:'',room:64});
  assert.ok(options.length<=5&&options.length===new Set(options).size);
  assert.ok(wanted.every(x=>options.includes(x)),clause);
 }
 for(const stop of ['该事项已取消','暂缓执行','本次安排已撤销']){
  const options=context.probe.suggest({history:['筹备家长会',stop],clause:'请收集',heading:'家长会',room:64});
  assert.equal(options.length,0,stop);
 }
 console.log('mac-activity-bridge: 3 local candidate groups and 3 withdrawal checks passed');
}
