'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
// Inspect the module inside the real Mac embedding without changing any preference.
const source=require('node:child_process').execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'import completion_catalog as c',
 'name="mac-predictive-experiment.js"',
 'assert name in c.MAC_CONTEXT_SOURCES',
 'src=Path("src/context-completion.js").read_text(encoding="utf8")',
 'src=src.replace(c.MAC_MODULES,c.MAC_MODULES+"\\nglobalThis.probe=macPredictiveExperiment.suggest;\\n")',
 'print(c.embed_mac_words(src,Path(".")))'
].join('\n')],{cwd:root,encoding:'utf8'});
const context={};
const policy=require('node:fs').readFileSync(path.join(root,'src/completion-policy.js'),'utf8');
vm.runInNewContext(policy+'\n'+source,context);
function predict(clause,args={}){
 const values=[...context.probe({clause,kind:'工作联系函',...args})];
 assert.ok(values.length<=5);
 assert.equal(new Set(values).size,values.length);
 for(const v of values){
  assert.match(v,/^[\u3400-\u9fff]+$/u);
  assert.ok(v.length<=(args.room??64));
 }
 return values;
}
test('a committed one-character request has choices and respects document type',()=>{
 const letter=predict('请'),meeting=predict('请',{kind:'会议通知'});
 assert.ok(letter.length>=2&&meeting.length>=2);
 assert.ok(letter.includes('给予支持与配合'));
 assert.ok(!letter.includes('参会人员准时参会'));
 assert.equal(meeting[0],'参会人员准时参会');
 assert.ok(predict('为保').includes('障正常使用'));
 assert.ok(predict('如有').includes('其他疑问'));
});
test('verb and noun tails follow each committed character and stop at the full object',()=>{
 assert.ok(predict('请起草').includes('工作联系函'));
 assert.equal(predict('请起草',{kind:'专题报告'})[0],'部门报告');
 for(const [clause,tail] of [['请起草工作','联系函'],['请起草工作联','系函'],['请起草工作联系','函']])
  assert.equal(predict(clause)[0],tail);
 assert.deepEqual(predict('请起草工作联系函'),[]);
 assert.deepEqual(predict('请起草工作',{room:2}),[]);
 assert.deepEqual(predict('请起草工作',{room:3}),['联系函']);
});
test('only the recent subject can displace a heading and no draft text is carried over',()=>{
 const heading='楼宇对讲';
 const history=Object.freeze(['设备间有配电柜','查看防火门']);
 assert.equal(predict('请核对',{heading})[0],'主机位置');
 assert.equal(predict('请核对',{history,heading})[0],'门体标识');
 assert.ok(predict('请核',{history:['设备间有配电柜']}).includes('对回路标识'));
 assert.equal(predict('请核对',{history:['两台变压器需要检查']})[0],'铭牌参数');
 const fresh=predict('请核对');
 assert.ok(!fresh.includes('门体标识')&&!fresh.includes('主机位置'));
 assert.deepEqual(predict('请核对',{history:['配电柜','另有一事'],heading}),fresh);
 assert.deepEqual(predict('请核对',{history:['配电柜另外安排培训'],heading}),fresh);
});
test('titles finish a recognised noun and never restart at an arbitrary final syllable',()=>{
 const title={title:true};
 assert.ok(predict('关于屋面',title).includes('排水'));
 assert.deepEqual(predict('关于屋面排水',title),[]);
 const topic=predict('请',title);
 assert.ok(topic.includes('示')&&!topic.includes('给予支持与配合'));
 assert.deepEqual(predict('另拟条目起草'),[]);
});
test('withdrawn, private and uncommitted fragments produce no experimental options',()=>{
 for(const history of [['通知已撤回'],['报修人姓名'],['费用为壹仟元'],['账号'],['项目已取消']])
  assert.deepEqual(predict('请',{history}),[]);
 assert.deepEqual(predict('请核',{heading:'签字审批结果'}),[]);
 for(const clause of ['','qing','请q','请勿','不再安排','请核对手机号','请起草\n请'])
  assert.deepEqual(predict(clause),[]);
 assert.deepEqual(predict('请',{room:0}),[]);
});
