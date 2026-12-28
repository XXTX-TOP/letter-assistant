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
vm.runInNewContext(policy+'\n'+source+'\nglobalThis.host=letterContextCompletion.suggest;',context);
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
test('a complete action, not a random last character, admits the first noun syllable',()=>{
 const lead='礼堂检修组准备更换';
 const first=lead+'冷',args={left:first,kind:'工作联系函'};
 assert.ok(!context.host(args)?.exploratory);
 const active=context.host({...args,experimental:true});
 assert.ok(active?.exploratory);
 assert.equal(active.suffix,'');
 for(const choice of ['却塔','冻水'])assert.ok(active.alternatives.includes(choice));
 for(const [part,tail] of [['冷却','塔'],['冷却塔','补水管'],['冷却塔补','水管'],['冷却塔补水','管']])
  assert.ok(predict(lead+part).includes(tail),part);
 assert.deepEqual(predict(lead+'冷却塔补水管'),[]);
 assert.deepEqual(predict('夜间空气冰冷'),[]);
 assert.deepEqual(predict('夜间空气冰冷',{history:['保养冷却塔']}),[]);
});
test('a reviewed object stays available through the last committed character',()=>{
 const history=['检修充电桩'];
 for(const [part,tail] of [['充','电点位'],['充电','点位'],['充电点','位']]){
  const clause='技术人员要核对'+part;
  assert.equal(predict(clause,{history})[0],tail);
  const visible=context.host({left:history[0]+'。\n'+clause,kind:'工作联系函',experimental:true});
  assert.ok(visible?.suffix===tail||visible?.alternatives?.includes(tail),part);
 }
 assert.deepEqual(predict('技术人员要核对充电点位',{history}),[]);
 assert.equal(predict('本轮巡查涉及充电桩还需核对充')[0],'电点位');
 const recent={history:['保养新风过滤器']};
 const stem='巡检人员需要检修';
 for(const [part,tail] of [['新','风过滤器'],['新风','过滤器'],['新风过','滤器'],['新风过滤','器']])
  assert.equal(predict(stem+part,recent)[0],tail);
 assert.deepEqual(predict(stem+'新风过滤器',recent),[]);
});
test('long leads accept checked pairs, title nouns and phrases without splitting a full object',()=>{
 assert.equal(predict('策划人员正在校对引')[0],'用条款');
 assert.equal(predict('策划人员正在校对引用条')[0],'款');
 assert.deepEqual(predict('策划人员正在校对引用条款'),[]);
 assert.ok(predict('工作坊筹备期间请审阅并').includes('提出意见'));
 assert.equal(predict('关于公共走道内冷却塔补',{title:true})[0],'水管');
 assert.deepEqual(predict('编辑小组计划起草工作',{room:2}),[]);
 assert.deepEqual(predict('编辑小组计划起草工作',{room:3}),['联系函']);
});
test('the inner-word pass respects topic changes, withdrawal and protected fields',()=>{
 const history=['保养新风过滤器'];
 assert.equal(predict('设备复核涉及新',{history})[0],'风过滤器');
 assert.deepEqual(predict('设备复核涉及新',{history:[...history,'转入新议题']}),[]);
 assert.deepEqual(predict('下一项设备复核涉及新',{history}),[]);
 assert.equal(predict('主题改为冷却塔补',{history})[0],'水管');
 const changed='下一项设备更换冷';
 assert.deepEqual(predict(changed,{heading:'冷冻水循环泵维护'}),predict(changed));
 for(const lead of ['原安排撤回','暂缓','验收通过后','验收结果为','金额为壹佰元','交付日期','报修人姓名'])
  assert.deepEqual(predict(lead+'更换冷'),[],lead);
});
test('checking an object respects maintenance, procurement and a switch of subject',()=>{
 const commerce=['物资名称','规格型号','供货数量','报价明细','装箱清单'];
 const fresh=predict('请核对');
 assert.ok(fresh.length>=2&&!fresh.some(x=>commerce.includes(x)));
 for(const clause of ['请核对','我们将继续核对']){
  const service=predict(clause,{history:['关于本次检修']});
  assert.ok(service.includes('检修记录')&&service.includes('检修计划'));
  assert.ok(!service.some(x=>commerce.includes(x)));
  assert.deepEqual(predict(clause,{history:['采购物资','另有一事'],heading:'物资采购'}),fresh);
  assert.ok(predict(clause,{history:['关于配件采购']}).includes('报价明细'));
 }
 assert.ok(predict('请核对检',{history:['检修']}).includes('修记录'));
 assert.ok(predict('请核对检修',{history:['检修']}).includes('记录'));
 assert.deepEqual(predict('请核对检修记录',{history:['检修']}),[]);
 assert.ok(predict('请核对装').includes('箱清单'));
 assert.ok(predict('请核对报').includes('价明细'));
 assert.ok(predict('请核对',{history:['设备维修']}).includes('维修工单'));
 assert.equal(predict('请核对',{history:['防火门检修']})[0],'门体标识');
});
