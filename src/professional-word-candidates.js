// Versioned, manually reviewed engineering word candidates. Not a general IME:
// standalone short committed prefixes or a bounded neutral domain boundary.
// All entries are public vocabulary only; rank is explicit, not a probability.
const letterProfessionalWordCandidates=(()=>{
 const kinds=new Set(['工作联系函','协调函','整改函','整改通知书','项目请示','工作报告','专题报告']);
 const none=Object.freeze([]);
 const one=Object.freeze({
  '消':['防','除','耗','毒'],
  '渗':['漏','漏水','水','透'],
  '排':['水','查','污','风'],
  '电':['梯','气','源','缆','表'],
  '水':['表','泵','管','井','位'],
  '验':['收','证','算'],
  '整':['改','理','修'],
  '核':['实','查','对','验'],
  '修':['复','缮','改','理'],
  '通':['风','道','行','电','知'],
  '工':['程','作','序','期','艺']
 });
 const two=Object.freeze({
  '消防':['系统','设施','设备','联动','通道'],
  '渗漏':['水','点','处理','检测'],
  '排水':['管道','系统','立管','设施'],
  '电梯':['维保','调试','设备','机房','底坑'],
  '整改':['方案','计划','措施','进度'],
  '工程':['整改','验收','移交','进度','资料']
 });
 for(const row of [...Object.values(one),...Object.values(two)])Object.freeze(row);
 const safe=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const boundary=/[，。；：！？、（）《》“”‘’…— \u3000]$/u;
 const neutral=/(?:发现|存在|疑似|未见|排查|核实|处理|检查|核查|复查|观察|出现|协调|涉及|关于|针对|现场|组织|防止|需)$/u;
 const sensitive=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|密码|密钥|金额|单价|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
 function atBoundary(before){return !before||boundary.test(before)||neutral.test(before)}
 function find(kind,line){
  if(!kinds.has(kind)||typeof line!=='string'||line.length>120||!safe.test(line)||sensitive.test(line))return none;
  for(const [len,table] of [[2,two],[1,one]]){
   if(line.length<len)continue;const key=line.slice(-len);
   if(Object.prototype.hasOwnProperty.call(table,key)&&atBoundary(line.slice(0,-len)))return table[key];
  }
  return none;
 }
 return Object.freeze({find});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterProfessionalWordCandidates;
