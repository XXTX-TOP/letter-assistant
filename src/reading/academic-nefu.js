// NEFU public notices, scoped to their specific stages. No style or compliance inference.
;(() => {
 'use strict';
 const school='东北林业大学',degree='学术硕士',discipline='外国语言文学（0502）';
 const college=school+'外国语学院';
 const clone=value=>JSON.parse(JSON.stringify(value));
 const subject={purpose:'学科与学位类别，排除翻译专硕',section:'学科简介 · 外国语言文学一级学科（0502）',
  url:'https://cfl.nefu.edu.cn/rcpy/yjspy/xkjj.htm'};
 const page={status:'unknown',paper:'纸型待核',unit:'mm',top:'待核',bottom:'待核',left:'待核',right:'待核',
  gutter:'待核',header:'待核',footer:'待核'};
 const missing=['title','part','chapter','heading1','heading2','heading3','heading4','heading5',
  'abstract','keywords','body','figureCaption','tableCaption','references','referenceEntry','thanks','appendix']
  .map(role=>({role,status:'待核',fields:['font','latin','size','rule','line','align','indentUnit','indent',
   'before','after','keepNext','keepLines','widow']}));
 const entries=[
  {
   id:'nefu-0502-academic-master-midterm-20250512',posted:'2025-05-12',
   stage:'中期考核 · 专题文献综述',publisher:college,
   sourceTitle:'外国语学院中期考核实施方案',sourceUrl:'https://cfl.nefu.edu.cn/info/1115/6948.htm',
   locator:'外国语言文学各学术方向，时间及（一）第 3 项。年份为发布年，适用届别另核。',
   applicability:'仅核外国语言文学学硕第四学期末的中期考核材料。2025 为页面发布年，适用届别待核。不含翻译专硕、开题报告和学位论文定稿。',
   notes:[
    ['body','外国语言文学各学术方向（一）第 3 项',
     '中期考核的专题文献综述须围绕开题内容，不少于 3000 字。另备后续研究计划和小论文初稿。学位论文正文篇幅和参考文献篇数另核。']
   ],
   manual:[{role:'时间',section:'外国语言文学各学术方向，时间及（二）第 1 项',
    scope:'区分第四学期末的中期考核与三年毕业学生第五学期的论文进展检查。'}],
   context:[subject]
  },
  {
   id:'nefu-0502-academic-master-submission-20260106',posted:'2026-01-06',
   stage:'2026 年学位授予 · 格式检测与送审材料',publisher:school+'研究生院',
   sourceTitle:'关于做好2026年研究生学位授予工作的通知',sourceUrl:'https://gra.nefu.edu.cn/info/1127/2963.htm',
   locator:'通知正文第 2–3 页，三（二）、三（四）。仅限 2026 年授予批次，学院排版参数另核。',
   applicability:'仅供参加 2026 年学位授予的外国语言文学学硕核对校级流程。检测报告供修改参考，不能据此判断审核结果。其他批次另核。',
   notes:[
    ['body','第 2 页，三（二）',
     '仅限 2026 年授予批次。申请预答辩、提交终稿、提交存档稿时分别做格式检测并提交对应报告。结果仅供修改参考。'],
    ['title','第 2–3 页，三（四）','送审前核对系统内的论文题目、拟送审的二级学科或领域及研究方向。'],
    ['abstract','第 2 页，三（四）','按预答辩意见修改后，向管理系统提交论文终稿及摘要。'],
    ['keywords','第 3 页，三（四）','核对送审与学位注册所用关键词。数量及分隔方式另核。']
   ],
   manual:[{role:'隐名送审',section:'第 3 页，三（四）',
    scope:'学院审查终稿中的作者及学术成果隐名情况。保留原稿，另核送审副本。'}],
   context:[subject,{purpose:'学硕模板入口，附件内容及适用批次待核',section:'2026-11-23 学硕学位论文模板',
    url:'https://cfl.nefu.edu.cn/info/1115/9396.htm'}]
  }
 ];
 function identity(entry){
  return {id:entry.id,name:school+' · 外国语言文学学硕 · '+entry.posted+' · '+entry.stage,
   school,degree,discipline,year:entry.posted.slice(0,4),stage:entry.stage,verification:'pending'};
 }
 function list(){
  return entries.map(entry=>{
   const {sourceUrl,sourceTitle,posted,applicability,manual,context,notes}=entry;
   const evidence=notes.map(([role,section])=>({role,section,fields:['scope'],sourceUrl}));
   return clone({...identity(entry),sourceUrl,sourceTitle,posted,applicability,evidence,manual,context,missing,page});
  });
 }
 function get(key){
  const entry=entries.find(item=>item.id===key);
  if(!entry)return null;
  const {name,year,stage}=identity(entry);
  return {format:'letter-reading-profile/1',verification:'pending',origin:name,
   scope:{type:'school',name:school,degree,major:discipline,year,stage},
   source:{kind:'official',publisher:entry.publisher,title:entry.sourceTitle+'（'+entry.posted+'）',
    locator:entry.sourceUrl,page:entry.locator},
   rows:Object.fromEntries(entry.notes.map(([role,,scope])=>[role,{scope}]))};
 }
 globalThis.letterAcademicNefu=Object.freeze({list,get});
})();
