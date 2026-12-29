// Generic business samples only. Regional official forms own their schema and mandatory layout rules.
const letterLocaleDocument=(()=>{
 'use strict';
 const node=typeof module!=='undefined'&&module.exports;
 const l=node?require('./index.js'):letterLocale;
 const samples=node?require('./examples.json'):letterLocaleResources.examples;
 // Printed reference prefixes belong to the document, independent of UI label availability.
 const references=(node?require('./profiles.json'):letterLocaleResources.profiles).referenceLabels;
 const fmt='business-locales/v1',kinds=Object.freeze(['函','通知']);
 const fields=Object.freeze({title:240,to:240,body:50000,closing:500,sender:240});
 const keys=['format','kind','document','secondary','region','paper','pageBreak','number','date','first','second'];
 const blank=()=>Object.fromEntries(Object.keys(fields).map(k=>[k,'']));
 function fail(code,field,section){
  throw Object.assign(new Error(code),{code,field,section});
 }
 const validObject=(o,expected)=>o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===expected.length&&expected.every(k=>Object.prototype.hasOwnProperty.call(o,k));
 function today(){
  const utils=node?require('../letter.js'):typeof letterTools!=='undefined'&&letterTools;
  if(utils?.today)return utils.today();
  const d=new Date();
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
 }
 function create({kind='函',document='zh-Hans-CN',secondary='',region='auto',paper='auto',date,number='',pageBreak=false}={},example=false){
  const a=l.profile(document,region, paper),b=secondary?l.profile(secondary,a.region,paper):null;
  if(!kinds.includes(kind))fail('error.draft');
  function content(tag){
   if(!example||!tag)return blank();
   const {letter,notice,...rest}=samples[tag];
   return {title:kind==='函'?letter:notice,...rest};
  }
  return {format:fmt,kind,document:a.document,secondary:b?.document||'',region:a.region,paper,pageBreak,
   number,date:date??today(),first:content(a.document),second:content(b?.document)};
 }
 // Preserve even unfinished bilingual drafts. Explicitly reject other formats instead of dropping fields.
 function restore(raw){
  const d=typeof raw==='string'?JSON.parse(raw):raw;
  if(!validObject(d,keys)||d.format!==fmt||!kinds.includes(d.kind)||!l.normalize(d.document)||
     !l.regionIds.includes(d.region)||!['auto','A4','Letter'].includes(d.paper)||
     (d.secondary!==''&&!l.normalize(d.secondary))||typeof d.pageBreak!=='boolean'||
     typeof d.number!=='string'||typeof d.date!=='string'||d.number.length>100||/[\r\n]/u.test(d.number)||
     d.date!==''&&!/^\d{4}-\d{2}-\d{2}$/u.test(d.date))fail('error.draft');
  if(d.date)l.formatDate(d.date,d.document);
  for(const part of ['first','second']){
   const s=d[part];
   if(!validObject(s,Object.keys(fields)))fail('error.draft');
   for(const [field,limit] of Object.entries(fields)){
    const v=s[field];
    if(typeof v!=='string'||v.includes('\r')||(field!=='body'&&v.includes('\n')))fail('error.draft');
    if(v.length>limit)fail('error.tooLong',field,part);
   }
  }
  return {...d,document:l.normalize(d.document),secondary:l.normalize(d.secondary)||'',first:{...d.first},second:{...d.second}};
 }
 const hidden=d=>!d.secondary&&Object.values(d.second).some(s=>s.length>0);
 const invalid=/[\u0000-\u0008\u000b-\u001f\ud800-\udfff\ufffe\uffff]/u;
 const rtl=/[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}\p{Bidi_Control}]/u;
 const blankText=/^[\s\p{Default_Ignorable_Code_Point}]*$/u;
 function validate(raw){
  let d;
  try{d=restore(raw)}catch(error){return [{code:error.code||'error.draft',field:error.field,section:error.section}]}
  const issues=[];
  const add=(code,field,section)=>issues.push({code,field,section});
  if(!d.date)add('error.invalidDate','date');
  if(hidden(d))add('error.hidden','secondary');
  if(d.secondary===d.document)add('error.duplicate','secondary');
  const check=(v,k,section)=>{
   if(invalid.test(v))add('error.character',k,section);
   if(rtl.test(v))add('error.rtl',k,section);
  };
  check(d.number,'number');
  for(const key of d.secondary?['first','second']:['first']){
   for(const [k,v] of Object.entries(d[key])){
    if((k==='title'||k==='body'||k==='sender'||k==='to'&&d.kind==='函')&&blankText.test(v))add('error.required',k,key);
    check(v,k,key);
   }
  }
  return issues;
 }
 // Derive labels and date text at render time. Never rewrite user punctuation, spaces or numbers.
 function plan(d){
  const sections=(d.secondary?['first','second']:['first']).map((key,index)=>{
   const profile=l.profile(index?d.secondary:d.document,d.region,d.paper);
   const {size,line,indent,cjk,document:lang,punctuation}=profile;
   const content=d[key],items=[];
   function paragraph(field,text,opts={}){
    items.push({type:'p',role:field,field,text,size,line,align:'left',indent:0,before:0,after:0,...opts});
   }
   paragraph('title',content.title,{size:profile.titleSize,line:profile.titleLine,align:cjk?'center':'left',
    bold:true,keep:true,together:true,pageBefore:!!index&&d.pageBreak,before:index&&!d.pageBreak?440:0,after:200});
   if(d.number)paragraph('number',(references?.[lang]?references[lang]+punctuation.colon:'')+d.number,
    {size:11,line:340,align:'right',keep:true,after:160});
   const lg=content.to && !/[：:，,。.!！?？]$/u.test(content.to.trimEnd());
   if(content.to)paragraph('to',content.to+(lg&&cjk?punctuation.colon:''),{keep:true,after:120});
   const lines=content.body.split('\n');
   lines.forEach((s,i)=>paragraph('body',s,{indent,align:cjk?'both':'left',
    keep:i===lines.length-1,after:cjk?0:100}));
   if(content.closing)paragraph('closing',content.closing,{keep:true,before:120});
   const align=cjk?'right':'left';
   paragraph('sender',content.sender,{align,keep:true,together:true,before:240});
   let stamp=d.date;
   if(stamp)try{stamp=l.formatDate(stamp,lang)}catch{} // Invalid input never reaches the writer.
   paragraph('date',stamp,{align,together:true});
   return {key,profile,items};
  });
  return {geo:sections[0].profile.geo,sections};
 }
 function checked(raw){
  const issue=validate(raw)[0];
  if(issue)fail(issue.code,issue.field,issue.section);
  return plan(restore(raw));
 }
 const hostPlatform=()=>typeof navigator==='object'?navigator.platform:node?process.platform:'';
 function typefaces(profile,platform=hostPlatform()){
  const prefer=list=>{
   const order=/^win/i.test(platform)?/^(MingLiU_HKSCS|SimSun|PMingLiU|Times New Roman)$/u:
    /linux/i.test(platform)?/^(?:Noto |Liberation Serif)/u:null;
   return order&&list.find(s=>order.test(s))||list[0];
  };
  return {latin:prefer(profile.fonts.latin),east:prefer(profile.fonts.eastAsia)};
 }
 // Adapt generated properties only. The original project writer still handles XML escaping,
 // paragraph keeps, page geometry and ZIP. No substitutions are performed on document text.
 function props(xml,profile,platform){
  const {word,cjk}=profile,{latin,east}=typefaces(profile,platform);
  return xml.replace(/<w:rFonts [^>]*\/>/gu,'<w:rFonts w:ascii="'+latin+'" w:hAnsi="'+latin+
   '" w:eastAsia="'+east+'" w:cs="'+latin+'" w:hint="'+(cjk?'eastAsia':'default')+'"/>')
   .replace(/<w:lang [^>]*\/>/gu,'<w:lang w:val="'+word.western+'" w:eastAsia="'+word.eastAsia+'"/>');
 }
 async function docx(raw,{platform}={}){
  const {sections,geo}=checked(raw);
  const make=node?require('../docx.js'):typeof makeDocx==='function'&&makeDocx;
  const write=node?require('../project-docx.js'):typeof writeProject==='function'&&writeProject;
  const tools=node?require('../letter.js'):typeof letterTools!=='undefined'&&letterTools;
  if(typeof make!=='function'||typeof write!=='function'||typeof tools?.esc!=='function')fail('error.dependency','Word');
  const first=sections[0].profile;
  const model={project:true,kind:raw.kind,geo,embed:false,pageStyle:'single',family:typefaces(first,platform).latin,size:first.size};
  const writer=make(tools,{
   projectWriter(m,kit){
    return sections.flatMap(({items,profile})=>{
     const font=(...args)=>props(kit.font(...args),profile,platform);
     const family=typefaces(profile,platform).latin;
     return write({...m,items:items.map(p=>({...p,font:family}))},{...kit,font});
    });
   },
   packageWriter(files){
    for(const entry of files){
     if(entry[0]==='word/styles.xml'||entry[0]==='word/footer1.xml')entry[1]=props(entry[1],first,platform);
    }
    return writer.packParts(files);
   }
  });
  return writer(model);
 }
 return Object.freeze({create,format:fmt,kinds,fields,restore,hidden,validate,plan,checked,typefaces,docx});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterLocaleDocument;
