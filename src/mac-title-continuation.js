// Title/subject only. The caller checks the active draft, privacy, IME and
// caret first. Return literal insertions only, never an extract of the title.
const letterTitleContinuation=(()=>{
 'use strict';
 const endings=new Map([
  ['通知',['通知']],['对外通知',['通知']],['通告',['通告']],['公告',['公告']],
  ['会议通知',['会议通知','通知']],['温馨提示',['温馨提示']],['整改通知书',['整改通知书']],
  ['函',['函']],['工作联系函',['函','工作联系函']],['协调函',['协调函','函']],
  ['整改函',['整改函','函']],['催办函',['催办函','函']],['回复函',['回复函','函']],
  ['请示',['请示']],['项目请示',['请示']],['报告',['报告']],
  ['工作报告',['工作报告','报告']],['专题报告',['专题报告','报告']],
  ['纪要',['纪要']],['会议纪要',['会议纪要']],['会议记录',['会议记录']],
  ['台账',['台账']],['工作总结',['工作总结']],['总结',['总结']],['工作安排',['工作安排']]
 ]);
 const complete=/(?:通知书?|告知书|公告|通告|提示|函|报告|请示|纪要|记录|台账|总结|汇报|简报|日报|周报|月报|年报|通报|汇总表?|清单|明细表|登记表|统计表|说明|指引|指南|细则|办法|方案|计划|安排|要点)$/u;
 const titleSubject=/(?:事项|事宜|情况|问题|事由|工作|会议|活动|调整|变更|优化|改造|维修|修复|更新|更换|迁移|搬迁|开放|启用|停用|维护|养护|保养|管理|服务|采购|购置|增设|安装|改建|建设|移交|交接|交付|整改|申请|备案|检查|核查|复查|排查|清理|清运|培训|演练|招募|征集|办理|登记|使用|发放|盘点|报送|缴纳|结算|续签|修订|执行|实施|保障|保护|防范|安全|秩序|环境|改进|落实|处理)$/u;
 const workNoun=/(?:培训班|座谈会|研讨会|例会|评选|报名|展览|竞赛|放假|停水|停电|值班|轮值|检修|换届|改期|延期|补充|变动|管制|绕行|清洗|借阅|归还|回收|扩容|调配|增补|招标|租赁|巡查|报修|报销|收支|领用|出入库|借用|调拨|收发|巡检|保管|签收|缴费|收缴|保洁|档案|物资|合同|资产|票据|物品|钥匙|车辆|工具|消耗品|备件|耗材|文件|设备|资料|隐患|投诉|跟踪|统计|报备|抢修)$/u;
 // Outside a 的 frame, only a title-like stem should promote a lone 通
 // over 通道, or a lone 台 over 台阶. Longer fragments disambiguate themselves.
 const fragments=[
  ['工作联','系函'],['工作联系','函'],['联系','函'],['温馨提','示'],
  ['温馨','提示'],['会议记','录'],
  ['工作计','划'],['工作方','案'],
  ['工作汇','报'],['总结报','告'],['专题报','告'],
  ['情况报','告'],['情况汇','报'],['情况说','明'],['情况反','馈'],
  ['登记','台账','表'],['统计','表','台账'],['明细','表'],
  ['实施方','案'],['实施计','划'],
  ['具体安','排'],['组织实','施'],['相关事','项','宜'],['有关事','项','宜'],
  ['调整事','项','宜'],['注意事','项'],['损坏修','复']
 ];
 function suggest(input){
  const {left,kind,room=64,paired=false}=input??{};
  const forms=endings.get(kind);
  if(!forms||!Number.isSafeInteger(room)||room<1||typeof left!=='string'||left.length>180||
     !/^[\u3400-\u9fff、（）《》 ]+$/u.test(left))return [];
  const line=left.replace(/ /gu,''),about=line.startsWith('关于');
  const topic=about?line.slice(2):line;
  if(topic.length<2||topic==='施工'||/^(?:关于|请勿|请各|尊敬)/u.test(topic)||
     /(?:、|的的|关于)$/u.test(topic))return [];
  const out=[];
  function offer(...choices){
   for(const s of choices)if(s&&s.length<=room&&out.length<5&&!out.includes(s))out.push(s);
   return out;
  }
  // When a meeting / work cue was typed before 的, do not repeat it.
  function genre(stem){
   if(/(?:会议|例会|座谈会|研讨会|协调会)$/u.test(stem)){
    if(kind==='会议通知')return ['通知'];
    if(kind==='会议纪要')return ['纪要'];
    if(kind==='会议记录')return ['记录'];
   }
   if(stem.endsWith('工作')&&kind==='工作报告')return ['报告'];
   return forms;
  }
  const joint=topic.lastIndexOf('的');
  if(joint===1||topic.startsWith('的'))return [];
  if(joint>=2){
   const base=topic.slice(0,joint),tail=topic.slice(joint+1);
   if(!tail)return offer(...genre(base));
   if(complete.test(tail))return [];
   for(const form of forms)if(form.startsWith(tail))offer(form.slice(tail.length));
   if(out.length)return out;
  }
  if(complete.test(topic)){
   // A plan can itself be the subject of a notice, but a finished title
   // must not grow another document label.
   if(about&&joint<0&&/(?:计划|方案|安排)$/u.test(topic))
    for(const form of genre(topic))if(!topic.endsWith(form))offer('的'+form);
   return out;
  }
  const stem=topic.slice(0,-1),last=topic.at(-1);
  const anchored=stem.length>=2&&(titleSubject.test(stem)||stem.endsWith('的'));
  const ready=anchored||workNoun.test(stem)||stem.endsWith('安排');
  if(last==='通'){
   if(!ready||/(?:安全|消防|疏散|应急|行人|车辆|设备)$/u.test(stem))return [];
   if(kind==='通告')return offer('告');
   if(kind==='整改通知书')return offer('知书');
   return offer('知');
  }
  if(last==='请'&&(ready||kind.endsWith('请示'))&&!/(?:申|邀|恳|提|敬|烦|报)$/u.test(stem))return offer('示');
  if(last==='台'){
   if(ready||/(?:记录|明细|领退|租借|巡更|进出|收发存|项目|清点|出借|借还|处置|报废|保修)$/u.test(stem))return offer('账');
   return [];
  }
  if(last==='总'&&(ready||/(?:年度|季度|月度|阶段|年终|专项|项目)$/u.test(stem)))return offer('结','结报告');
  if(last==='报'&&(ready||kind.endsWith('报告'))&&!/(?:申|上|填|通|汇|预|警|简|呈|提)$/u.test(stem))return offer('告');
  if(last==='公'&&(ready||about)&&kind==='公告')return offer('告');
  if(last==='安'&&/(?:工作|会议|活动|值班|行程|放假|培训|轮班|时间|日程|出行|巡检|交接|交付|检修|施工|演练|检查|维保|接待|调休)$/u.test(stem))return offer('排');
  if(last==='纪'&&(anchored||stem.endsWith('会')))return offer('要');
  if(last==='工'&&/(?:交接|收尾|巡查|筹备|宣传|值班|巡检|培训|治理|排查|整治|防汛|移交|盘点|整改|筹划|保障|防范|清点|组织|清理|准备)$/u.test(stem))return offer('作','作安排','作总结');
  if(kind.endsWith('函')&&/(?:回复|协调|催办)$/u.test(topic))return offer('函');
  if(about&&/[的和与及或并在将对为由]$/u.test(topic))return [];
  for(const [head,...tails] of fragments){
   if(!topic.endsWith(head))continue;
   if(about&&/^(?:登记|统计|联系)$/u.test(head))break;
   offer(...tails);
   if(about&&/(?:项|宜|施|复|排)$/u.test(tails[0]))offer(tails[0]+'的'+forms[0]);
   return out;
  }
  if(topic.length>=4&&topic.endsWith('巡检')){
   const label=genre(topic)[0];
   return offer(about?'的'+label:label,'情况','记录','计划');
  }
  if(about&&topic.length>=3&&!topic.endsWith('的工作')&&
     (paired||titleSubject.test(topic)||workNoun.test(topic)||/^(?:开展|举办|组织|加强|推进|完善|规范|优化|征集|申请|购置|采购|增设|调整|修订|印发|召开).{2,}$/u.test(topic))){
   for(const form of genre(topic))offer('的'+form);
   if(!/(?:事项|事宜|工作|安排|情况|问题|会议|活动)$/u.test(topic))offer('有关事项','相关事宜');
   return out;
  }
  if(topic.endsWith('工作')){
   if(kind.endsWith('报告'))offer('报告');
   if(kind.endsWith('总结'))offer('总结');
   return offer('安排','总结','计划','方案');
  }
  if(topic.endsWith('会议')){
   if(kind==='会议记录')return offer('记录','纪要');
   if(kind.endsWith('纪要'))return offer('纪要','记录');
   return offer('通知','纪要','安排');
  }
  if(topic.length>=4&&titleSubject.test(topic)){
   if(topic.endsWith('情况'))return offer('报告','汇总','说明');
   if(/(?:事项|事宜|问题)$/u.test(topic))return offer('清单','汇总');
   if(kind.endsWith('函'))return offer(...forms.map(x=>'的'+x),...forms);
   if(kind.endsWith('请示'))return offer('的请示','请示');
   if(kind.endsWith('报告'))return offer('报告','情况报告','工作总结');
   return offer(...forms,'工作安排');
  }
  return out;
 }
 function finished(line){
  // A plan can be the subject of a notice. A final genre cannot.
  return complete.test(line)&&!(/^关于/u.test(line)&&/(?:计划|方案|安排)$/u.test(line));
 }
 return Object.freeze({suggest,finished,label:kind=>endings.get(kind)?.[0]||'',
  subject:line=>titleSubject.test(line)||workNoun.test(line)});
})();
