'use strict';
// The complete embedded Mac editing route; no dictionary or previous calls
// are passed to the query from the scorer.
const assert=require('node:assert/strict');
const test=require('node:test');
const query=require('./query-mac-continuation.cjs');
const title={title:true};
test('Word in progress and phrase alternatives remain selectable',()=>{
 for(const [prefix,word] of [
  ['请留意短信提','醒'],['请检查衣物口','袋'],['请查看物流信','息'],
  ['请复核表计倍','率'],['请各班班主任提醒学','生'],['收到后请及时回','复'],
  ['表计读数存在差异，请复核原','始读数'],['问卷调查。请汇总主','要意见'],
  ['货物采用冷链运输，请提供温','度记录']
 ])assert.equal(query(prefix).primary,word,prefix);
 assert.ok(query('请安排维').options.includes('修'));
 assert.ok(query('请派员排查管道渗').options.includes('漏'));
 assert.equal(query('请派员排查管道渗').primary,'漏原因');
 assert.equal(query('请留意短信提醒').primary,'');
});
test('Read the current document only and stop at topic switches',()=>{
 assert.equal(query('物流出现异常。请查询').primary,'配送进度');
 assert.equal(query('请查询',{heading:'货物配送情况'}).primary,'配送进度');
 for(const text of ['请查询','已取消订单。请查询','本次不涉及物流。请查询','订单已取消，请查询',
  '收到订单。另请查询','收到订单。会议时间待定，请查询','手机号码。请查询']){
  assert.ok(!query(text).options.includes('配送进度'),text);
 }
 assert.deepEqual(query('请查询',{heading:'身份证号：快递'}).options,[]);
 assert.equal(query('付款情况，请提供').primary,'支付凭证');
 assert.notEqual(query('冷链运输，请提供').primary,'支付凭证');
 assert.match(query('屋面渗水问题尚待处理，请协助').primary,/漏|渗|水/u);
});
test('A chosen word becomes the start of the next action without losing its head',()=>{
 const t='关于地下车库照明维';
 const word=query(t,title).primary;
 assert.equal(word,'修');
 const next=query(t+word,title).options;
 assert.ok(next.includes('方案')&&next.includes('安排'));
 assert.ok(!next.some(x=>/^(?:复|补)/u.test(x)));
 assert.equal(query('关于资料归',title).primary,'档');
 assert.equal(query('关于电梯检修的',{kind:'工作总结',title:true}).primary,'工作总结');
 assert.ok(!query('关于经费申请材料',title).options.some(x=>x.includes('样品')));
 for(const text of ['关于施工','请联系施工']){
  const r=query(text,{title:text.startsWith('关于')});
  assert.ok(!r.primary&&r.options.length>1);
 }
});
test('No overflow, arbitrary data, or self-repeating suggestion',()=>{
 for(const text of ['请留意短信提','物流出现异常。请查询','冷链运输，请提供温','各班班主任','安排专人']){
  for(const room of [0,1,2,3,8,64]){
   const {options,primary}=query(text,{room});
   assert.ok(options.length<=5&&new Set(options).size===options.length);
   if(primary)assert.ok(primary.length<=room);
   for(const s of options)assert.ok(s.length&&s.length<=room&&!text.endsWith(s),text+s);
  }
 }
 for(const text of ['证件号码：请留意短信提','密码：请查询','请勿留意短信提','不安排维修，请安排维']){
  assert.deepEqual(query(text).options,[],text);
 }
});
test('A withdrawn action cannot fall through to an obsolete completion',()=>{
 for(const prefix of ['会议纪要已撤回，请','会议纪要已撤回。\n请','原申请已作废，请']){
  assert.deepEqual(query(prefix).options,[],prefix);
  assert.equal(query(prefix).primary,'');
 }
 assert.equal(query('会议纪要已发出，请').primary,'收集修改意见。');
 assert.equal(query('会议纪要已撤回，另请核对发票抬').primary,'头');
});
