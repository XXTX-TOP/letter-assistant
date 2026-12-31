// Public historical sources only. A catalog match is not institutional approval.
;(() => {
 'use strict';
 const id='ynu-0835-academic-master-2016-writing';
 const school='云南大学',degree='学术硕士',discipline='软件工程（0835）',year='2016';
 const stage='撰写核对（历史版，专业适用性待核）';
 const sourceTitle='云南大学研究生学位论文写作规范';
 const sourceUrl='https://office.ynu.edu.cn/info/1080/1701.htm';
 const clone=value=>JSON.parse(JSON.stringify(value));
 // Keep the source's named sizes separate from their Word point equivalents.
 const points={'小三':'15','四号':'14','小四':'12','五号':'10.5'};
 const rows={},evidence=[];
 function record(role,section,scope,font,size,extra={}){
  rows[role]={scope,font,size:points[size],...extra};
  evidence.push({role,section,size,fields:Object.keys(rows[role]),sourceUrl});
 }
 const spaced={rule:'auto',line:'1.5'};
 record('body','三、6','中文正文，标准字距。未给出统一首行缩进数值。','宋体','小四',spaced);
 record('abstract','三、3','仅中文摘要内容。中文摘要标题另用小三黑体，英文摘要单独核对。','宋体','小四',spaced);
 record('chapter','三、6（1）②','仅章标题，不推定与 Word 一级标题等同。','黑体','小三');
 record('tableCaption','三、6（2）①','表名加粗，表号与表名排在表格上方。字重和位置需另核。','宋体','五号',{align:'center'});
 record('figureCaption','三、6（3）①','图名加粗，图号与图名排在图下。字重和位置需另核。','宋体','五号',{align:'center'});
 record('references','三、8','只适用于参考文献标题。','黑体','小三');
 record('referenceEntry','三、8','只适用于文献条目。英文和数字另有可选字体，不指定唯一西文字体。','宋体','五号',spaced);
 rows.keywords={scope:'中文关键词另起一行，置于摘要下方，以分号分隔。'};
 evidence.push({role:'keywords',section:'三、3',fields:['scope'],sourceUrl});
 // Non-equivalent roles must never be guessed from heading numbers. Page dimensions
 // stay outside the paragraph editor, which has no gutter or header/footer fields.
 const page={section:'三、6',paper:'A4',unit:'mm',top:30,bottom:25,left:25,right:25,gutter:10,header:16,footer:15};
 const manual=[
  {section:'三、3',role:'中文摘要标题',font:'黑体',size:points['小三']},
  {section:'三、4',role:'英文摘要',latin:'Times New Roman'},
  {section:'三、6（1）③',role:'节标题',font:'黑体',size:points['四号']},
  {section:'三、6（1）④',role:'目及以下标题',font:'黑体',size:points['小四']}
 ];
 const missing=[];
 for(const role of ['title','part','chapter','heading1','heading2','heading3','heading4','heading5',
  'abstract','keywords','body','figureCaption','tableCaption','references','referenceEntry','thanks','appendix']){
  const fields=['font','latin','size','rule','line','align','indentUnit','indent','before','after','keepNext','keepLines','widow']
   .filter(k=>!Object.hasOwn(rows[role]||{},k));
  missing.push({role,fields,status:'待核'});
 }
 const info={
  id,name:'云南大学 · 软件工程学硕 · 2016 校级写作规范（历史参考）',school,degree,discipline,year,stage,
  sourceUrl,sourceTitle,issued:'2016-02-27',posted:'2016-10-26',verification:'pending',
  applicability:'年份为校级写作规范版本。专业仅作筛选，未核明专业补充细则和现行手册。不得用于自动判定送审或归档合规。',
  evidence,missing,page,manual,
  context:[
   {purpose:'学术硕士授权沿革',url:'https://www.sei.ynu.edu.cn/info/1072/2384.htm',section:'一、学位点总体概况'},
   {purpose:'学硕专业代码，非排版依据',url:'https://www.sei.ynu.edu.cn/info/1057/2652.htm',section:'一、申请条件'},
   {purpose:'字号换算，非校规',url:'https://www.wps.cn/learning/question/detail/id/2940.html',points}
  ]
 };
 function get(key){
  if(key!==id)return null;
  return {format:'letter-reading-profile/1',verification:'pending',origin:info.name,
   scope:{type:'school',name:school,degree,major:discipline,year,stage},
   source:{kind:'official',publisher:'云南大学研究生院',title:sourceTitle+'（2016 年历史文本）',
    locator:sourceUrl,page:'第三部分第 3、4、6、8、11 项。仅作校级历史参考，专业细则待核。'},
   rows:clone(rows)};
 }
 globalThis.letterAcademicLibrary=Object.freeze({list:()=>[clone(info)],get});
})();
