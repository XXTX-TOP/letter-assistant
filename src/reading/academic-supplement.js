;(() => {
 'use strict';
 const id='xju-physics-graduate-library-20260306';
 const school='新疆大学',degree='研究生（未区分硕博）',discipline='物理科学与技术学院（专业待核）';
 const year='2026',stage='图书馆提交核对（表单与 PDF）';
 const sourceTitle='研究生论文提交流程',sourceUrl='https://phy.xju.edu.cn/info/1027/1475.htm';
 const clone=value=>JSON.parse(JSON.stringify(value));
 // The submission form and the manuscript are separate. Never emit a paragraph style.
 const rows={},evidence=[];
 function note(role,section,scope){
  rows[role]={scope};
  evidence.push({role,section,fields:['scope'],sourceUrl});
 }
 note('title','二、2','仅核提交表单。题名与研究方向应和纸本相符。');
 note('abstract','二、2、5','仅核提交表单。中英文摘要栏分别填入与纸本一致的内容，省略栏名。保留论文摘要标题。');
 note('keywords','二、2、4','仅核提交表单。按纸本填入关键词，多项用半角分号（;）分隔。保留论文原标点。');
 note('referenceEntry','二、7、8','仅核提交表单。人工选取最相关的 15 篇，按 1 至 15 编号，使用半角标点。总数另按文后全部条目统计。少于 15 篇请向学校确认，勿增删论文条目。');
 const manual=[
  {role:'总页数',section:'二、6',scope:'统计整份论文，包含封面、文摘、目录和附录等，不能只读正文页码。'},
  {role:'提交主文件',section:'二、9',scope:'核对 PDF 各部分是否齐全、有无空白页，确认已合入作者及导师手签的权属页扫描件。'}
 ];
 const missing=['title','part','chapter','heading1','heading2','heading3','heading4','heading5',
  'abstract','keywords','body','figureCaption','tableCaption','references','referenceEntry','thanks','appendix']
  .map(role=>({role,status:'待核',fields:['font','latin','size','rule','line','align','indentUnit','indent',
   'before','after','keepNext','keepLines','widow']}));
 // The legacy archive view expects page labels even when no dimensions are available.
 const page={status:'unknown',paper:'纸型待核',unit:'mm',top:'待核',bottom:'待核',left:'待核',right:'待核',
  gutter:'待核',header:'待核',footer:'待核'};
 const info={
  id,name:'新疆大学 · 物理科学与技术学院 · 2026 年 3 月图书馆提交核对',school,degree,discipline,year,stage,
  sourceUrl,sourceTitle,posted:'2026-03-06',verification:'pending',
  applicability:'仅供一般研究生论文图书馆提交前人工核对，年份为公告发布年。整份计页，PDF 需含手签权属页扫描件且无空白页。送审、保密手续和论文排版另核。',
  evidence,missing,page,manual,context:[]
 };
 function get(key){
  if(key!==id)return null;
  return {format:'letter-reading-profile/1',verification:'pending',origin:info.name,
   scope:{type:'school',name:school,degree,major:discipline,year,stage},
   source:{kind:'official',publisher:'新疆大学物理科学与技术学院',title:sourceTitle+'（'+info.posted+'）',
    locator:sourceUrl,page:'第二部分第 2、4 至 9 项。仅核图书馆提交表单及 PDF，不能据此套版。'},
   rows:clone(rows)};
 }
 globalThis.letterAcademicSupplement=Object.freeze({list:()=>[clone(info)],get});
})();
