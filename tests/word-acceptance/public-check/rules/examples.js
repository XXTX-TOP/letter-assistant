'use strict';

// Fictional, non-authoritative records. The seals are page ranges only, never images.
const slot = (paragraph,text)=>({paragraph,text});
const empty = ()=>({listed:[],actual:[],complete:true});
function request() {
  return {
    profile:'official',kind:'请示',
    fields:{
      number:slot(2,'示管请〔2026〕7号'),title:slot(3,'关于增补交接图册的请示'),
      recipient:slot(4,'示例主管局：'),issuer:slot(11,'示例资料处'),date:slot(12,'2026年2月8日')
    },
    signers:[slot(2,'示例签发人甲')],
    body:[slot(5,'一、现状'),slot(6,'现有资料缺少两处交接点位图。'),
          slot(7,'二、拟办事项'),slot(8,'申请补印一套交接图册。')],
    annexes:{listed:[slot(9,'附件：1.图册目录'),slot(10,'2.补印清单')],
      actual:[{text:'图册目录',sequence:1,paragraph:14},{text:'补印清单',sequence:2,paragraph:18}],
      complete:true}
  };
}

function joint() {
  const doc = request();
  doc.joint = true;
  doc.issuers = [{name:'示例资料处',code:'示管请',lead:true,signedAt:'2026-02-08'},
    {name:'示例协作处',code:'示协请',signedAt:'2026-02-06'}];
  doc.signers = doc.issuers.map((unit,i)=>({agency:unit.name,paragraph:2,text:'示例签发人'+(i?'乙':'甲')}));
  doc.fields.issuer = slot(11,'示例资料处\n示例协作处');
  return doc;
}

function seal() {
  const doc = request();
  doc.sealed = true;
  doc.annexes = empty();
  doc.fields.issuer = slot(9,'示例资料处');
  doc.fields.date = slot(10,'2026年2月8日');
  doc.evidence = {
    source:'simulated',count:2,signature:{paragraph:9,from:1,to:2},
    seals:[{paragraph:9,from:1,to:1}],lastContentPage:1,
    labels:[{page:1,text:'— 1 —',align:'right'},{page:2,text:'— 2 —',align:'left'}]
  };
  return doc;
}

function report() {
  const doc = request();
  doc.kind = '报告';
  doc.fields.title = slot(3,'关于核对交接资料情况的报告');
  doc.body = [slot(5,'一、核对情况'),slot(6,'本次核对了交接图册目录。'),
    slot(7,'二、后续安排'),slot(8,'请予批准另行补印一套图册。')];
  return doc;
}

// A one-row letter can be addressed solely through the greeting. The number
// and two dates have intentionally different values.
function company() {
  return {profile:'company',kind:'工作联系函',singleRow:true,
    fields:{number:slot(3,'LAB/HN-2026-11-007'),greeting:slot(11,'致：示例协作处'),
      issueDate:slot(3,'2026.12.2'),date:slot(19,'2026年12月16日')},
    body:[slot(12,'请协助核对公共区域资料。')],
    annexes:{listed:[slot(15,'附件：1、现场记录'),slot(16,'2、点位表')],
      actual:[{text:'现场记录'},{text:'点位表'}],complete:true}};
}

module.exports = {request,joint,seal,report,company};
