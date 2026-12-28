// node tests/mac-title-continuation.cjs — no WebView, draft or provider.
'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync(require.resolve('../src/mac-title-continuation.js'),'utf8');
const api=vm.runInNewContext(source+'\nletterTitleContinuation',Object.create(null));
assert(Object.isFrozen(api));
let checks=0;
function options(left,kind='对外通知',room=64){
 const result=api.suggest(Object.freeze({left,kind,room}));
 assert(Array.isArray(result)&&result.length<=5);
 assert.equal(new Set(result).size,result.length);
 for(const s of result)assert(typeof s==='string'&&/^[\u3400-\u9fff]{1,64}$/u.test(s)&&s.length<=room);
 checks++;
 return Array.from(result);
}

// A topic outside the equipment vocabulary. Only the form changes.
const topic='关于共享书架旧刊轮换的';
for(const [kind,first] of Object.entries({
 通知:'通知',对外通知:'通知',公告:'公告',通告:'通告',温馨提示:'温馨提示',
 会议通知:'会议通知',整改通知书:'整改通知书',工作联系函:'函',函:'函',协调函:'协调函',
 回复函:'回复函',催办函:'催办函',整改函:'整改函',请示:'请示',项目请示:'请示',
 报告:'报告',工作报告:'工作报告',专题报告:'专题报告',会议纪要:'会议纪要',会议记录:'会议记录',纪要:'纪要'
})){
 const values=options(topic,kind);
 assert.equal(values[0],first,kind);
 for(const ending of values)assert.deepEqual(options(topic+ending,kind),[]);
}
for(const [left,kind,best] of [
 ['关于举办邻里旧物交换集市','对外通知','的通知'],
 ['关于亲子绘本借阅规则调整','公告','的公告'],
 ['关于增设雨伞寄放架','项目请示','的请示'],
 ['关于布展动线优化','工作联系函','的函'],
 ['关于开展种子互赠活动的请','请示','示'],
 ['关于漂流书箱补充的工作联','工作联系函','系函'],
 ['关于召开春季读书交流会议的','会议通知','通知'],
 ['关于旧衣循环利用工作的','工作报告','报告'],
 ['周末便民摊位调整通','对外通知','知'],
 ['作品征集通','通告','告'],
 ['共享画室开放公','公告','告'],
 ['旧书交换温馨提','温馨提示','示'],
 ['花种领用登记台','报告','账'],
 ['失物借还记录台','台账','账'],
 ['应急物品盘点工','工作安排','作'],
 ['阅览角轮值工作总','工作报告','结'],
 ['雨具清点工作安','工作联系函','排'],
 ['展品借用情况说','专题报告','明'],
 ['器具清点工作','工作报告','报告'],
 ['服务动线调整事','通知','项'],
 ['亲子活动协调会纪','会议纪要','要'],
 ['关于《共享工具借用细则》修订的','公告','公告']
])assert.equal(options(left,kind)[0],best,left);

assert.deepEqual(options('阅览角轮值工作总','工作报告',1),['结']);
assert.deepEqual(options(topic,'工作联系函',1),['函']);
assert.deepEqual(options(topic,'工作联系函',5),['函','工作联系函']);
assert.deepEqual(options(topic,'对外通知',1),[]);
assert.deepEqual(options('文具借用登记','报告'),['台账','表']);
assert(options('花圃巡视工作').includes('安排'));
assert(options('花圃巡视工作').includes('总结'));

// No takeover of the existing ambiguous picker or equipment stems.
// Finished titles, even under a different open form, remain untouched.
for(const left of [
 '关于施工','施工','关于施工单','消防通','关于加强消防通','地下疏散通','设备平台',
 '关于借用物品的通知','屋顶花园开放公告','暑期阅读工作安排','公益活动工作总结',
 '物资回收台账','旧书捐赠情况报告','会场布置方案','休息区调整工作联系函',
 '旧物寄存请示','读书交流会议纪要','临时车位调整通告','巡查月报','书刊收发登记表',
 '关于','关于的','关于午休的的','关于换行\n的','关于借用的。','关于试用\u200b的','甲'.repeat(181)+'的'
])assert.deepEqual(options(left),[],left);
for(const bad of [0,-1,1.5,Infinity,'5',null])assert.deepEqual(options(topic,'公告',bad),[]);
for(const bad of [null,{},true,1])assert.deepEqual(options(bad),[]);
assert.deepEqual(options(topic,'未知文种'),[]);
assert.deepEqual(options(topic,'constructor'),[]);
console.log('mac-title-continuation OK',checks,'queries');
