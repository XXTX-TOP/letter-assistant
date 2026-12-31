;(() => {
 'use strict';
 // One cohort, one submission stage. The discipline narrows the selection,
 // not the scope of the college notice. Nothing here defines paragraph styles.
 const id='ynu-0835-academic-master-2026-autumn-review';
 const school='云南大学',college='软件学院、人工智能学院',degree='学术硕士';
 const discipline='软件工程（0835）',year='2026',stage=college+' · 秋季送审副本';
 const sourceUrl='https://www.sei.ynu.edu.cn/info/1057/2662.htm';
 const sourceTitle='软件学院 人工智能学院关于2026年秋季学期毕业研究生学位授予工作安排的通知';
 const clone=v=>JSON.parse(JSON.stringify(v));
 const rows={
  title:{scope:'送审封面隐去学生及导师姓名。中英文题名、学院、专业、研究方向、学号和导师职称须齐全。'},
  abstract:{scope:'送审摘要单独提交 TXT。50 MB 上限针对硕士论文 PDF，不能套到摘要或定稿。'},
  thanks:{scope:'仅在送审副本的致谢中隐去导师及其他教师姓名。'}
 };
 const evidence=Object.entries({title:'B',abstract:'A',thanks:'D'}).map(([role,item])=>
  ({role,section:'三、1、'+item,fields:['scope'],sourceUrl}));
 const manual=[
  {section:'三、1、A',role:'论文文件',scope:'硕士送审论文用 PDF，大小不得超过 50 MB。'},
  {section:'三、1、C',role:'扉页',scope:'送审时无需学生、导师签字。'},
  {section:'三、1、E',role:'科研成果',scope:'送审副本中的科研成果须隐去学生本人和导师姓名。'}
 ];
 // Keep unknown values out of the style engine, including historical defaults.
 const page={status:'unknown',paper:'纸型待核',unit:'mm',top:'待核',bottom:'待核',left:'待核',
  right:'待核',gutter:'待核',header:'待核',footer:'待核'};
 const missing=['title','part','chapter','heading1','heading2','heading3','heading4','heading5',
  'abstract','keywords','body','figureCaption','tableCaption','references','referenceEntry','thanks','appendix']
  .map(role=>({role,status:'待核',fields:['font','latin','size','rule','line','align','indentUnit','indent',
   'before','after','keepNext','keepLines','widow']}));
 const info={
  id,name:'云南大学 · 软件工程学硕 · 2026 年秋季送审核对',school,degree,discipline,year,stage,
  sourceUrl,sourceTitle,posted:'2026-08-28',verification:'pending',page,evidence,manual,missing,
  applicability:'仅核本院该批次普通硕士送审副本。0835 是筛选范围。扉页无需师生签字，科研成果隐去本人和导师姓名。保留署名原稿，定稿另核。',
  context:[
   {purpose:'学术型学位点沿革',url:'https://www.sei.ynu.edu.cn/info/1072/2384.htm',section:'一、学位授权点建设情况'},
   {purpose:'仅核学硕专业及代码',url:'https://www.sei.ynu.edu.cn/info/1057/2652.htm',section:'一、申请条件'}
  ]
 };
 function get(key){
  if(key!==id)return null;
  return {format:'letter-reading-profile/1',verification:'pending',origin:info.name,
   scope:{type:'school',name:school,degree,major:discipline,year,stage},
   source:{kind:'official',publisher:school+college,title:sourceTitle,locator:sourceUrl,
    page:'三、1、A–E。送审论文 PDF 不超过 50 MB，扉页无需师生签字，科研成果隐去本人和导师姓名。仅核送审副本，不改署名原稿。'},
   rows:clone(rows)};
 }
 globalThis.letterAcademicYunnan=Object.freeze({list:()=>[clone(info)],get});
})();
