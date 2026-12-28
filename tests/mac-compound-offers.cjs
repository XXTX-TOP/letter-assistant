// Exercise the same committed-edit → Mac offer bridge as the frozen report.
// These targeted regressions never enter the quality sample or its scores.
'use strict';
const assert=require('node:assert/strict');
module.exports=function checkCompounds(mount){
 for(const field of ['body','docBody']){
  const query=mount(field);
  function choices(left,right=''){
   const offer=query(left,right);
   return [...new Set([offer?.suffix,...(offer?.alternatives||[])].filter(Boolean))];
  }
  const first=(left,pattern)=>assert.match(choices(left)[0]||'',pattern,field+': '+left);
  const excludes=(left,pattern)=>assert.doesNotMatch(choices(left).join('/'),pattern,field+': '+left);
  first('若两份报价不一',/^致$/u);
  first('如发现台账与记录不一致',/^时/u);
  first('针对各方意见仍不一致',/^的/u);
  first('两组统计口径不一致',/^(?:时|的|，)/u);
  excludes('申报数据前后不一致',/热力/u);
  first('供暖系统出现不一致热力',/^失调$/u);
  first('供暖各环路不一致',/^热力失调$/u);
  first('报告数值前后不一致',/^的/u);
  first('请联系物业服务',/^中心$/u);
  first('请通知电梯维保人',/^员$/u);
  first('请将纸质材料一并',/^提交$/u);
  excludes('账号信息不一致',/./u);
  excludes('请不要及时通知消防',/./u);
  first('请通知消防',/^(?:控制室|值班人员|维保单位)/u);
  first('请通知消防控',/^制/u);
  first('请及时联系消防维保单',/^位$/u);
  first('需要告知消防值',/^班/u);
  first('请核对消防通',/^道/u);
  first('请将备案材料',/^(?:一并|整理|按)/u);
  first('请把报销材料一并',/^(?:提交|报送)/u);
  first('请核查证明材料',/^(?:清单|是否|原件)/u);
  excludes('请提供补充材料',/样品/u);
  first('请协助确认材',/^料$/u);
  first('请协助确认材料',/^(?:清单|提交|要求)/u);
  first('请查验装修材料',/^样品/u);
  first('请协助确认材料样',/^品/u);
  first('请协助确',/^认$/u);
  first('请协助确认',/^(?:以下|具体|相关)/u);
  first('请协助确认具',field==='body'?/^备验收条件/u:/^体安排/u);
  first('请协助确认具体安',/^排$/u);
  excludes('请勿通知消防',/控制室|维保单位|值班人员/u);
  excludes('请不要提交申报材料',/清单|提交|整理/u);
  excludes('金额与原申报数据不一致',/./u);
  assert.deepEqual(choices('请通知消防','控制室值班人员'),[]);
 }
};
