// node tests/mac-next-object.cjs — isolated deterministic checks, no model or UI.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=name=>fs.readFileSync(__dirname+'/../src/'+name+'.js','utf8');
const moduleText=read('mac-next-object');
const api=vm.runInNewContext(read('completion-policy')+'\n'+moduleText+'\nmacNextObject');
const ask=(history,clause='请核实',extra={})=>{
 const options=Array.from(api.suggest({clause,history,kind:'工作联系函',room:64,...extra}));
 assert(options.length<=5&&new Set(options).size===options.length);
 assert(options.every(w=>/^[\u3400-\u9fff]{2,12}$/u.test(w)&&w.length<=(extra.room??64)));
 return options;
};
const cases=[
 ['车棚玻璃有裂纹','请核实','裂纹位置'],
 ['办公室复印机反复卡纸','请跟进','复印机维修进度'],
 ['套内地砖空鼓','需提交','空鼓点位清单'],
 ['感应灯不亮','请核实','感应灯供电情况'],
 ['投影仪画面模糊','请安排','投影仪调试'],
 ['地漏堵塞','请安排','地漏疏通'],
 ['雨棚积水','建议','排查积水原因'],
 ['发货单与实物数量不一致','需提交','差异清单'],
 ['报名表缺少附件','请完善','附件清单'],
 ['地面起砂','请完善','修补方案']
];
for(const [issue,verb,first] of cases){
 assert.equal(ask([issue],verb)[0],first);
 assert.equal(ask(issue+'。\n',verb)[0],first);
 assert.deepEqual(ask([issue],verb+first[0]),[]); // typed prefix belongs to existing resolvers
 assert(ask([issue],verb,{room:first.length-1}).every(w=>w!==first));
}
assert.equal(ask(['礼堂的投影仪','画面模糊'],'请安排')[0],'投影仪调试');
assert.equal(ask(['复印机卡纸','库房地面有裂缝'])[0],'裂缝位置');
assert.equal(ask(['虚构场馆西侧水管漏水'],'请尽快安排')[0],'水管检修');
for(const issue of [
 '撤回通知，玻璃有裂纹','没有发现空鼓','并非地砖空鼓','地漏堵塞已经疏通完毕','过道积水已解决',
 '如有玻璃破损','检测结果是否有裂纹','客户电话待填，墙面有裂缝','姓名待核，感应灯不亮',
 '某住户有漏水','合同编号待补，地砖空鼓','这是下一项，玻璃破损','文件名为地面空鼓',
 '玻璃破损.docx','《漏水维修方案》','水泵','渗水照片','路灯卡纸','墙面有裂纹和渗水',
 '打印机和复印机无法启动','废止文件已撤回','资料室','今天上午开会'
])assert.deepEqual(ask([issue]),[],issue);
for(const clause of ['','请','请勿核实','暂不安排','请核实玻璃','下一项请跟进','文件另存为','请提交验收结论'])
 assert.deepEqual(ask(['玻璃破损'],clause),[]);
for(const opts of [{title:true},{blocked:true},{truncated:true},{room:0},{room:2.5},{heading:'收件人信息'}])
 assert.deepEqual(ask(['玻璃破损'],'请核实',opts),[]);
for(const history of [[],null,{},['已取消','地漏堵塞'],['复印机卡纸','小组讨论'],['空鼓',''],['旧稿','新稿','地砖空鼓']])
 assert.deepEqual(ask(history,'请安排',{heading:'复印机卡纸'}),[]);
assert.deepEqual(ask(['地下通道有异响'],'请安排'),[]);
assert.equal(ask(['地下通道有异响'])[0],'异响来源');
assert.deepEqual(ask(['地漏堵塞现已疏通']),[]);
assert.deepEqual(ask(['空鼓','换个话题']),[]);
console.log('PASS mac-next-object: action slots, scope, history, no echo, prefix, limits and suppression');

// Compare the same compiled product with only the observation module
// disabled in a separate JS context. Never mutate the production object.
{
 const fixture=__dirname+'/query-mac-continuation.cjs';
 const loader=fs.readFileSync(fixture,'utf8');
 const anchor='vm.runInNewContext(source,env);';
 assert.equal(loader.split(anchor).length,2);
 function withoutObservation(source){
  const marker='const macNextObject=';
  assert.equal(source.split(marker).length,2);
  return source.replace(marker,'const macNextObject=Object.freeze({suggest:()=>[]}); const disabledObject=');
 }
 const after=require(fixture);
 const m={exports:{}};
 const patched=loader.replace(anchor,'vm.runInNewContext(withoutObservation(source),env);');
 vm.compileFunction(patched,['require','module','__dirname','withoutObservation'])(require,m,__dirname,withoutObservation);
 const before=m.exports;
 const samples=[
  ["车棚玻璃有裂纹。请核实", "裂纹位置 裂纹范围 玻璃破损范围"],
  ["坡道转弯处有积水。\n请安排", "现场排水 积水清理 清理积水"],
  ["办公室复印机反复卡纸。请跟进", "复印机维修进度 卡纸处理进度 维修进度"],
  ["二楼窗框雨后渗水。建议", "排查渗水原因 检查窗框密封 查找渗水点"],
  ["套内地砖空鼓。\n需提交", "空鼓点位清单 空鼓整改方案 空鼓位置图"],
  ["茶水间水龙头一直滴水。请安排", "水龙头检修 漏水排查 水龙头维修"],
  ["楼道感应灯不亮。请核实", "故障灯具位置 灯具供电情况 感应灯供电情况"],
  ["过道顶部油漆脱落。\n请完善", "修补方案 脱落部位记录 修补计划"],
  ["这批物资到货。外包装破损。请安排", "破损物品清点 破损查验 开箱查验"],
  ["洗手间地漏堵塞。请安排", "地漏疏通 管道疏通 疏通地漏"],
  ["会场投影仪画面模糊。\n请安排", "投影仪调试 投影仪检查 设备调试"],
  ["礼堂的音响有杂音。请核实", "杂音来源 音响连接情况 音响运行情况"],
  ["仓库盘点数量不符。\n请核实", "库存差异 账实差异 差异数量"],
  ["报名表缺少附件。请完善", "附件清单 补交说明 附件目录"],
  ["打印室的打印机无法启动。\n请跟进", "打印机维修进度 维修进度 故障排查进度"],
  ["发货单与实物数量不一致。需提交", "差异清单 数量差异说明 差异说明"],
  ["共享工位旁的扫描仪卡纸。请安排", "扫描仪检修"],
  ["中庭防护栏松动。\n请核查", "松动位置 松动部位"],
  ["花圃边缘有积水。需提供", "积水点位清单 积水位置"],
  ["地下通道有杂音。请核实", "杂音来源"],
  ["校门旁路灯闪烁。\n请核实", "路灯供电情况"],
  ["收货台数量有差异。请提交", "差异清单 差异说明"],
  ["活动教室的音响反复断线。\n建议", "安排音响检修 核实断线原因"],
  ["后勤处收到的票据缺失。请跟踪", "票据补交进度"],
 ];
 let filled=0,reranked=0,exactBefore=0,exactAfter=0;
 for(const [left,expected] of samples){
  const a=before(left).primary,b=after(left).primary;
  const wanted=expected.split(' ');
  exactBefore+=Number(wanted.includes(a));exactAfter+=Number(wanted.includes(b));
  if(a!==b){
   assert(wanted.includes(b),left);
   if(a)reranked++;else filled++;
  }
  if(process.argv.includes('--compare'))console.log(JSON.stringify({left,before:a,after:b}));
 }
 for(const left of ['图书室墙面开裂。请核实具体','地砖空鼓。请核实整改时','复印机反复卡纸。请核实联系电',
  '地砖空鼓。不要提交','会议延期。安排会议地','复印机卡纸。另有一事，请跟进','文书名为渗水照片.docx。请确认',
  '空鼓已经修好。请核实','水管漏水。请核实','屋顶瓦片破损。请安排']){
  assert.deepEqual(after(left),before(left),left);
 }
 assert(filled>0&&exactAfter>exactBefore);
 console.log({positions:samples.length,filled,reranked,exactBefore,exactAfter});
}
