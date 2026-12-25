// UI-independent, deterministic candidate policy shared by the browser
// and the Windows editor's existing QuickJS resource. No document access.
const letterCompletionPolicy=(()=>{
 const groups=Object.freeze({
  letter:Object.freeze([
   '烦请贵中心协助核实相关情况。','烦请贵单位协助核实相关情况。',
   '建议贵单位结合实际情况统筹安排。','请协助核实相关情况，并反馈处理意见。',
   '现就有关事项函告如下：','以上事项，烦请协助核实并反馈。',
   '敬请核实有关情况。','特此函达。','感谢贵单位的支持与配合。'
  ]),
  request:Object.freeze([
   '现将有关事项请示如下：','妥否，请批示。','是否可行，请予批示。',
   '拟请予以审议。','有关事项请予审核。'
  ]),
  report:Object.freeze([
   '现将有关情况报告如下：','下一步，拟结合实际情况持续推进。',
   '具体情况以实际核实结果为准。','以上情况，特此报告。'
  ]),
  notice:Object.freeze([
   '现将有关事项通知如下：','请相关人员提前做好相关准备。',
   '请结合实际合理安排。','感谢您的理解与配合。','具体安排以实际通知为准。'
  ])
 });
 const types=Object.freeze({'工作联系函':'letter','函':'letter','协调函':'letter','整改函':'letter','催办函':'letter','回复函':'letter',
  '请示':'request','项目请示':'request','报告':'report','工作报告':'report','专题报告':'report','通知':'notice','对外通知':'notice',
  '公告':'notice','通告':'notice','会议通知':'notice','温馨提示':'notice','整改通知书':'notice','纪要':'minutes'});
 const owns=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
 // No inferred facts, amounts, codes, URLs, identifiers or line breaks in
 // any candidate; semantic providers pass the identical output gate.
 function validSuffix(s){return typeof s==='string'&&s.length>0&&s.length<=64&&/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u.test(s)}
 // Build-generated data is schema-checked and includes only dictionary fields.
 // Lazily allocate the fixed catalogue and prefix index only on first use.
 const catalogue=()=>(/* PROFESSIONAL_PHRASES_V1 */ null);
 let indexed=null;
 const index=()=>indexed||(indexed=letterPhraseIndex.create(groups,types,catalogue()));
 const phrases=(kind,line)=>index().find(kind,line);

 const hasKind=kind=>typeof kind==='string'&&owns(types,kind);
 function eligible(kind,prefix){
  if(!hasKind(kind)||typeof prefix!=='string'||prefix.length>120||/[\r\n]/.test(prefix))return false;
  return prefix.trim().length>=3||!!index().findShort(kind,prefix)||letterProfessionalWordCandidates.find(kind,prefix).length>0||!!letterOriginalOfficeCompletion.short(kind,prefix);
 }
 function generalResult(decision,source='general'){
  if(!decision)return null;
  return {...decision,alternatives:decision.type==='unique'?[decision.suffix]:decision.alternatives,source:decision.type==='shared'?'general-shared':decision.type==='choices'?'general-choices':source};
 }
 function resolve(kind,prefix){
  if(!eligible(kind,prefix))return null;
  const suggestion=phrases(kind,prefix),words=letterProfessionalWordCandidates.find(kind,prefix);
  // #75 explicit longer phrase is stronger than a shorter trailing hit.
  // Preserve old equal-length authority and shared/no-default decisions.
  const originalPhrase=letterOriginalOfficeCompletion.matchPhrase(kind,prefix);
  if(originalPhrase&&originalPhrase.matchedLength>=8&&(!suggestion||(index().findMatch(kind,prefix)?.matchedLength??0)<originalPhrase.matchedLength)){
   return generalResult(originalPhrase.decision,'dictionary');
  }
  if(suggestion){
   const ranked=words.length&&index().findShort(kind,prefix)===suggestion?letterProfessionalWordCandidates.rankDouble(kind,prefix,suggestion,words):null;
   if(ranked){const alternatives=ranked.filter(validSuffix).slice(0,5);return alternatives.length?{source:'word',type:'unique',suffix:alternatives[0],alternatives,count:alternatives.length}:null}
   if(!validSuffix(suggestion))return null;
   const alternatives=[suggestion,...words.filter(x=>x!==suggestion&&validSuffix(x))].slice(0,5);
   return {source:'dictionary',type:'unique',suffix:suggestion,alternatives,count:alternatives.length};
  }
  if(words.length){
   const ranked=letterProfessionalWordCandidates.rankDouble(kind,prefix,words[0],words)||words;
   const alternatives=ranked.filter(validSuffix).slice(0,5);
   if(!alternatives.length)return null;
   return {source:'word',type:'unique',suffix:alternatives[0],alternatives,count:alternatives.length};
  }
  const general=letterGeneralOfficeLexicon.resolve(prefix);
  if(general)return generalResult(general);
  const original=letterOriginalOfficeCompletion.resolve(kind,prefix,letterGeneralOfficeLexicon.allowsExtension(prefix));
  return original?generalResult(original.decision,original.source==='phrase'?'dictionary':'general'):null;
 }
 return Object.freeze({hasKind,eligible,resolve,validSuffix});
})();
