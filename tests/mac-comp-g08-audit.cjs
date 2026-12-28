'use strict';
// Synthetic committed edits only. Reuse the editor's dictionaries and its native JS entry points.
const assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm');
const source=require('node:child_process').execFileSync('python3',['-B','-c',`
from pathlib import Path
from completion_catalog import embed_completion
parts=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion','completion-policy','context-completion','inline-completion']
print(embed_completion(chr(10).join(Path('src',p+'.js').read_text(encoding='utf8') for p in parts),Path('.')))
`],{cwd:path.resolve(__dirname,'..'),encoding:'utf8',maxBuffer:2*1024*1024});
class Area {}
const env={projectUI:{},window:{addEventListener(){}},document:{addEventListener(){}},
 HTMLTextAreaElement:Area,letterFormFields:{owns:field=>field instanceof Area}};
vm.runInNewContext(source,env);
const api=env.letterCompletion;
function hint(kind,value,heading=''){
 const active=kind!=='工作联系函',pos=value.length;
 env.projectUI={kind,active};
 const form={};
 env.$=id=>id===(active?'docTitle':'subject')?{value:heading,isConnected:true,form}:null;
 const field=Object.freeze(Object.assign(new Area(),{id:active?'docBody':'body',form,value,selectionStart:pos,selectionEnd:pos}));
 const room=2000-pos,prefix=value.slice(value.lastIndexOf('\n')+1);
 const context=api.nativeContinuation(field,pos,room);
 const d=context||api.nativeOptions(field,prefix,room);
 assert.equal(field.value,value);
 return {source:context?'context':d?'dictionary':'none',primary:d?.suffix||'',options:Array.from(d?.alternatives??(d?[d.suffix]:[]))};
}
// No model, real draft, IME or accept action. Report mode captures evidence;
// --verify requires active, relevant offers instead of suppressing failures.
const letter='工作联系函';
const scenarios=[
 {id:'G1',kind:'通知',start:'供水管网计划停水检修。请提',more:'前做好',
  first:/储水|用水|备水/,avoid:/出行|交通|停车/},
 {id:'G2',kind:letter,start:'电梯运行期间出现异响。请贵单位安排',more:'人员',
  first:/电梯|维保|异响|检查|排查|检修|核查/,avoid:/^安排|^人员/},
 {id:'G3',kind:letter,start:'现场发现分项计量问题',more:'，涉及电表倍率，请贵单位协助',
  first:/计量|倍率|读数|抄表|能耗/,avoid:/停电|供配电|供电保障/},
 {id:'G4',kind:'通知',start:'计划开展园区消杀。',more:'范围包括地下车库。请各位业主',
  first:/消杀|作业|清理|清洁|药剂|防护|喷洒/,avoid:/行驶|出行路线|挪车|车辆移|停放车辆|车位/},
 {id:'G5',kind:letter,start:'本次需核对资料移交清单，',more:'其中包括消防竣工图纸，请贵单位协助',
  first:/移交|交接|清单|图纸|归档|资料/,avoid:/运行情况|联动功能|排查消防|到场检修/}
];
const results=scenarios.map(({id,kind,start,more,first,avoid})=>{
 const trace=[];
 let left=start;
 for(const next of ['',...more]){
  left+=next;
  const d=hint(kind,left);
  const relevant=first.test(d.primary)&&!d.options.some(x=>avoid.test(x));
  trace.push({left,...d,relevant});
 }
 const last=trace.at(-1);
 // Multiple useful options should survive a topic conflict. Once the user
 // narrows a phrase to one ending there is no requirement to pad the list.
 const branch=id==='G1'?trace[1]:last;
 const hasChoices=id==='G2'||new Set(branch.options).size>=2;
 // Look for conflicting offers even if a later character recovers. A gap
 // while typing is allowed, but not as a substitute for the final suggestion.
 const conflicts=trace.slice(1).filter(d=>d.options.some(x=>avoid.test(x)));
 return {id,kind,trace,hasChoices,pass:trace[0].relevant&&last.relevant&&hasChoices&&conflicts.length===0};
});
const controls=[
 [letter,'本次需核对资料移交清单。另发现消防报警主机故障，请贵单位协助',/消防|报警/],
 [letter,'本次需核对计量口径。另发现配电箱跳闸，请贵单位协助',/配电|跳闸/],
 ['通知','计划开展园区消杀。另需对地下车库车位进行划线施工。请各位车主',/车|通行/],
 [letter,'本次无需安排电梯维保，请贵单位',null],
 [letter,'电表编号甲，请贵单位协助',null]
].map(([kind,left,expected])=>{
 const d=hint(kind,left);
 return {kind,left,...d,pass:expected?expected.test(d.primary):d.options.length===0};
});
const failed=results.filter(r=>!r.pass).map(r=>r.id);
console.log(JSON.stringify({results,controls,failed},null,2));
if(controls.some(r=>!r.pass)||(process.argv.includes('--verify')&&failed.length))process.exitCode=1;
