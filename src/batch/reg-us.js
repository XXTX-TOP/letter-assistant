// Inject after regionalCatalog in createRegionalEditor. UI preferences do not
// change the English option keys or the contents of a US correspondence draft.
function batchUsRules(spec,prefs){
 'use strict';
 if(spec?.group!=='US')return null;
 let example,help;
 switch(spec.id){
  case 'block':
   example={
    date:'2032-02-29',
    address:'Sample Events Desk\nFictional Map Studio\nExample City, ZZ 00000',
    greeting:'Dear Events Team:',
    body:'Could we reserve two tables for a map workshop?\nPlease suggest a time when we can check the room layout.',
    close:'Sincerely,',name:'Workshop Coordinator\nFictional Atlas Club'
   };
   help='日期按 YYYY-MM-DD 填写，收件地址和落款可分行，称呼无需重复添加冒号。';
   break;
  case 'state-letter':
   example={
    date:'',address:'Sample Exhibits Desk\nFictional Paper Museum\nExample City, ZZ 00000',
    greeting:'Dear Exhibits Team:',
    body:'Please send a list of display cases available for a practice exhibit.\nCould you include the inside dimensions of each case?',
    close:'Sincerely,',name:'Exhibit Planning Desk\nFictional Workshop Group',
    spacing:'Double',font:'Times New Roman 14'
   };
   help='仅在当日签署且直接寄送时填写日期，字体按本单位要求核定，正文少于八行选 Double。';
   break;
  case 'state-memo':
   example={
    date:'',to:'DEMO/ROOM - Sample Room Desk',through:'',from:'DEMO/PLAN - Sample Planning Desk',
    subject:'Practice seating plan',tags:'',ref:'Sample floor plan 0007',
    body:'Please compare the two seating plans for the practice session.\nMark any seats that would block the aisle.',
    attachment:'Sample layout A\nSample layout B',spacing:'Double'
   };
   help='转签时日期留空，REF 只填引用，TAGS 按核定值填写，附件每行一个标题。';
   break;
  case 'fhwa-memo':
   example={
    purpose:'ACTION',date:'',subject:'Review of a mock route map',routing:'DEMO-0042',
    from:'Fictional Map & Design Desk',to:'Sample Review Desk',
    body:'Please review the labels on the practice map.\nList any labels that overlap the route line.',
    attachment:'Fictional route map 0003'
   };
   help='需回复选 ACTION，仅告知选 INFORMATION，回复标识按原文填写，留给签发方填写的日期请留空。';
   break;
  default:return null;
 }
 function validate(v){
  // Draft preview uses non-strict mode. Check against the actual writer
  // before generating any files, without normalizing the caller's values.
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==spec.keys.length||
   !spec.keys.every(k=>Object.hasOwn(v,k)&&typeof v[k]==='string'))
   throw Error('美国文稿字段不完整或不是文本，请按原模板核对列名。');
  for(const {key,label,type,limit,required,options} of spec.fields){
   const s=v[key];
   if(required&&!s.trim())throw Error(label+' 为必填项。');
   if(options&&!Object.hasOwn(options,s))throw Error(label+' 请使用选项值 '+Object.keys(options).join(' / ')+'。');
   if(s.length>limit)throw Error(label+' 超过 '+limit+' 个字符。');
   if(/[\u0000-\u0009\u000b-\u001f\ud800-\udfff\ufffe\uffff]/u.test(s)||type!=='textarea'&&s.includes('\n'))
    throw Error(label+' 含不支持的控制符或换行，请核对单元格。');
  }
  if(v.date&&!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(v.date))throw Error('日期请按 YYYY-MM-DD 填写。');
  try{letterUS.model(spec.id,v,true)}
  catch(error){
   if(error.message==='Invalid calendar date')throw Error('日期不存在，请核对年、月、日。');
   throw error;
  }
 }
 function probes(v){
  // Probe the original lines, never generated punctuation, attachment
  // numbering, localized dates or the font and line-spacing selectors.
  return spec.keys.filter(k=>!['date','font','spacing'].includes(k))
   .flatMap(k=>v[k].split('\n')).filter(line=>line.trim());
 }
 // Neither REF nor In Reply Refer To identifies an outgoing serial here.
 return {example,required:[],number:'',help,validate,probes};
}
