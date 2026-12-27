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
const cases=[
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
