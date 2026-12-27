'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const api=vm.runInNewContext(fs.readFileSync(require.resolve('../src/mac-title-slots.js'),'utf8')+
 '\nletterTitleSlots',Object.create(null));
let count=0;
function ask(left,kind='工作联系函',room=64,heading=''){
 const result=api.suggest(Object.freeze({left,kind,room,heading}));
 assert.ok(Array.isArray(result)&&result.length<=5,left);
 assert.equal(result.length,new Set(result).size,left);
 for(const suffix of result)assert.ok(/^[\u3400-\u9fff]+$/u.test(suffix)&&suffix.length<=room,left);
 count++;
 return Array.from(result);
}
// Same cue, different task; unknown subject modifiers should not be echoed.
for(const [left,kind,first] of [
 ['关于申请增设候鸟观测','工作联系函','点'],
 ['关于采购潮汐观测','项目请示','设备'],
 ['新增夜间星空观测','公告','点'],
 ['关于调整园区接驳','通知','点'],
 ['开通园区接驳','通告','专线'],
 ['关于征集社区摄影','公告','作品'],
 ['关于购置水下摄影','请示','设备'],
 ['关于征集跨部门会议','会议通知','议题'],
 ['关于调整跨部门会议','会议通知','时间'],
 ['关于申请跨部门会议','请示','经费'],
 ['关于采购防汛应急','函','物资'],
 ['关于申报展馆改造专项','项目请示','资金'],
 ['关于配置藏品档案管理','工作联系函','系统'],
 ['关于申请开通入馆预约','工作联系函','服务'],
 ['关于调整借阅证办理','公告','流程'],
 ['关于调整实验室耗材采购','会议纪要','流程'],
 ['关于调整夜间开放时','通知','间'],
 ['关于申请增设岩层观测平','请示','台'],
 ['关于征求公共空间管理意','函','见'],
 ['关于征求展陈改进','函','意见']
])assert.equal(ask(left,kind)[0],first,left);
const left='关于增设湖面观测';
const options=ask(left);
assert.ok(options.length>=2&&options.includes('平台'));
assert.deepEqual(ask(left,'函',1),options.filter(x=>x.length===1));
options.pop();
assert.ok(ask(left,'函',64,'关于采购办公').includes('平台'));
for(const input of [
 '关于施工','关于组织施工单位现场检查给排','关于调整安排的通','关于增设观测点','关于增设观测平台',
 '关于增设监测设备','关于申请活动经费','关于申请使用会议室','关于采购办公用品','关于征集摄影作品',
 '关于调整开放时间','关于增设垃圾分类投放点的','关于调整开放时间的公告',
 '关于征求摄影','关于不采购办公','关于暂缓增设观测','关于已开通预约','关于申请人购置办公',
 '关于采购办公编号','关于调整账号管理','关于采购三楼办公\n','关于采购A区办公','',null
])assert.deepEqual(ask(input),[],String(input));
for(const room of [0,-1,NaN,1.5,'2',1])assert.deepEqual(ask('关于采购办公','函',room),[]);
assert.deepEqual(ask(left,'正文'),[]);
assert.deepEqual(Array.from(api.suggest(null)),[]);

{
 const request=require('./query-mac-continuation.cjs');
 const open=request('关于申请增设候鸟观测',{title:true});
 assert.ok(open.options.includes('点'));
 assert(!open.options.some(s=>s.startsWith('的')));
 assert(request('关于采购应急',{title:true}).options.includes('物资'));
 assert.equal(request('关于申请人增设观测',{title:true}).options.length,0);
}

// Simulate successive choices. Check the remainder after each character,
// not just the first response. The final noun must not be offered twice.
for(const [topic,action,noun] of [
 ['地下车库照明','维修','方案'],['河岸长椅','维修','计划'],
 ['山路护栏','抢修','安排'],['滨海公园绿化','养护','计划'],
 ['社区读书活动','策划','方案'],['城市记忆展览','策划','方案'],
 ['公益讲座','报名','方式'],['共享场地','预约','流程'],
 ['学术会议','筹备','工作'],['退役设备资料','归档','要求'],
 ['年度培训计划','编制','说明'],['售后服务流程','优化','方案'],
 ['文化交流经费','申请','材料'],['夜间接驳线路','调整','方案'],
 ['客户反馈数据','分析','报告'],['通识课程','设计','方案'],
 ['展台设备','采购','清单'],['框架合同','续签','事宜'],
 ['仓储物资','配送','范围'],['春游行程','规划','建议'],
 ['馆藏展品','征集','要求'],['调研报告','审核','流程'],
 ['馆藏图书','借阅','规定'],['办公用品','领用','登记']
]){
 const title='关于'+topic;
 assert.ok(ask(title+action[0]).includes(action.slice(1)),title+action[0]);
 const choices=ask(title+action);
 assert.ok(choices.includes(noun),title+action);
 assert.ok(!choices.some(x=>x==='复'||x==='补'||x.startsWith('的')),title+action);
 assert.ok(ask(title+action+noun[0],'通知',1).includes(noun.slice(1)),title+action+noun[0]);
 assert.deepEqual(ask(title+action+noun),[],title+action+noun);
}
assert.deepEqual(ask('关于照明维修','函',1),[]);
assert.ok(ask('关于社区活动策划','公告').length>1);
for(const left of ['关于施工','关于电梯维保','关于工程验收移交清','关于组织检查给排',
 '关于设备维修的','关于路面修','关于不安排座椅维修','关于暂停会议筹备','关于联系人课程设计',
 '关于项目活动策划方案的通知','关于夜间线路调整通','关于拒绝经费申请','关于档案资料归档要求'])
 assert.deepEqual(ask(left),[],left);

assert.deepEqual(ask('关于展厅照明维'),['修','护']);
{
 const request=require('./query-mac-continuation.cjs');
 for(const kind of ['工作联系函','对外通知']){
  let left='关于校园社团活动策';
  for(const suffix of ['划','方案']){
   const {options}=request(left,{title:true,kind});
   assert.ok(options.includes(suffix),left);
   if(suffix==='方案')assert.ok(options.includes('思路'));
   left+=suffix;
  }
  assert.ok(request('关于接驳线路调',{title:true,kind}).options.includes('整'));
  assert.ok(request('关于绿化养护计',{title:true,kind}).options.includes('划'));
 }
}
console.log('mac-title-slots OK, '+(count+1)+' direct calls + 11 native queries');
