// Single non-UI probe of the same embedded catalogue and native JS entry.
const assert=require('node:assert/strict'),vm=require('node:vm');
const source=require('node:child_process').execFileSync('python3',['-B','-c',`
from completion_catalog import embed_completion
from pathlib import Path
names="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy adaptive-completion inline-completion context-completion"
print(embed_completion("\\n".join(Path("src",f"{n}.js").read_text(encoding="utf8") for n in names.split()),Path(".")))
`],{cwd:require('node:path').join(__dirname,'..'),encoding:'utf8',maxBuffer:8<<20});
class Area {}
const field=new Area(),kind='工作联系函';
const host={HTMLTextAreaElement:Area,window:{addEventListener(){}},document:{addEventListener(){},querySelector(){return null}},
 projectUI:{active:false},letterFormFields:{owns:f=>f===field,contextFor:()=>({kind,title:false,heading:''})}};
vm.runInNewContext(source,host);
function offer(value,room=64){
 Object.assign(field,{id:'body',value,selectionStart:value.length,selectionEnd:value.length});
 const answer=host.letterCompletion.nativeContinuation(field,value.length,room);
 assert.equal(field.value,value);
 return answer?.alternatives?Array.from(answer.alternatives):answer?.suffix?[answer.suffix]:[];
}
const cases=[
 ['之前查过电梯运行日志。本次要看电梯维保记录，请找电梯班组调取。请提供电梯','维保记录','运行日志'],
 ['上次整理的是采购合同。本次需要采购清单，请找采购组调取。请提供采购','清单','合同'],
 ['先核对屋面施工方案。重点是屋面维修记录，交给屋面班组保管。请提供屋面','维修记录','施工方案'],
 ['上次参考培训计划。\n这次需要培训签到表，请找培训组核实。\n请附上培训','签到表','计划']
];
const answers=cases.map(([left])=>offer(left));
console.log(answers);
for(const [i,[,first,second]] of cases.entries()){
 assert.equal(answers[i][0],first);
 assert.ok(answers[i].includes(second));
}
// A more complete typed prefix, an explicit change and ordinary re-entry
// after clearing the last character must keep their original meanings.
const current='本次要看电梯维保记录，请找电梯班组调取。';
assert.equal(offer(current+'请提供电梯')[0],'维保记录');
assert.equal(offer('请看培训签到表，请找培训组核对。请附上培训')[0],'签到表');
assert.equal(offer('先看电梯维保记录，随后需要电梯运行日志。请提供电梯')[0],'运行日志');
assert.equal(offer(cases[2][0]+'施')[0],'工方案');
assert.equal(offer(cases[2][0])[0],'维修记录');
assert.ok(offer(current+'请提供电梯',2).every(x=>x.length<=2));
assert.deepEqual(offer(current+'请勿提供电梯'),[]);
assert.deepEqual(offer(current+'联系人电话。请提供电梯'),[]);
for(const left of ['先看电梯维保记录，现改为电梯年审。','先看电梯维保记录，下一议题为电梯年审。',
                   current+'该事项已取消。',current+'问题已闭环。']){
 assert.ok(!offer(left+'请提供电梯').includes('维保记录'));
}
field.selectionStart=0;
assert.equal(host.letterCompletion.nativeContinuation(field,field.value.length,64),null);
console.log('recent object priority and guards passed');
