// The catalogue's Chinese identifiers are draft keys. Never resolve a document by its display name.
const letterLocale=(()=>{
 'use strict';
 const data=typeof module!=='undefined'&&module.exports?
  {profiles:require('./profiles.json'),messages:require('./messages.json'),catalog:require('./catalog.json'),variants:require('./variants.json')}:
  letterLocaleResources;
 const {locales,regions,papers,aliases,fonts,columns,months,default:base}=data.profiles;
 const own=(obj,k)=>obj!=null&&typeof k==='string'&&Object.prototype.hasOwnProperty.call(obj,k);
 const supported=Object.freeze(Object.keys(locales)),regionIds=Object.freeze(Object.keys(regions));
 const api=typeof Intl==='object'&&Intl?Intl:{};
 const rtlScript=/^(?:ar|arc|ckb|dv|fa|he|iw|ps|sd|ug|ur|yi)(?:-|$)|-(?:Arab|Hebr|Syrc|Thaa|Nkoo|Adlm)(?:-|$)/iu;
 const tagString=value=>typeof value==='string'?value.trim().slice(0,128).replace(/_/g,'-'):'';
 function canonical(value){
  if(typeof value!=='string'||value.length>128)return '';
  let tag=tagString(value);
  if(!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u.test(tag))return '';
  try{
   if(api.getCanonicalLocales)tag=api.getCanonicalLocales(tag)[0];
   if(api.Locale)return new api.Locale(tag).baseName;
  }catch{return ''}
  const pieces=tag.split(/-[a-z0-9]-/iu,1)[0].split('-');
  return pieces.map((p,i)=>!i?p.toLowerCase():p.length===2?p.toUpperCase():
   p.length===4?p.slice(0,1).toUpperCase()+p.slice(1).toLowerCase():p).join('-');
 }
 // Explicit document tags only accept supported locales or their regional aliases.
 // A host locale (e.g. en-AU) may use a language fallback for UI chrome alone.
 function normalize(tag){
  // Internal calls pass canonical, fixed identifiers for every menu label.
  if(own(locales,tag))return tag;
  if(own(aliases,tag))return aliases[tag];
  const code=canonical(tag);
  if(own(locales,code))return code;
  if(own(aliases,code))return aliases[code];
  if(/^en-Latn-(GB|US|SG)$|^pt-Latn-MO$/u.test(code))return code.replace('-Latn-','-');
  return null;
 }
 function systemLocales(){
  const list=[];
  try{
   if(typeof navigator==='object'){
    if(Array.isArray(navigator.languages))list.push(...navigator.languages.slice(0,16));
    if(navigator.language)list.push(navigator.language);
   }
  }catch{} // A restricted web view can deny access to host preferences.
  try{list.push(api.DateTimeFormat().resolvedOptions().locale)}catch{}
  return [...new Set(list.filter(tag=>typeof tag==='string'&&tag))];
 }
 function languageMatch(tag){
  const code=canonical(tag);
  if(!code||rtlScript.test(code))return null;
  const exact=normalize(code);
  if(exact)return exact;
  const [lang,second]=code.split('-');
  if(lang==='zh'&&/^Han[st]$/u.test(second))return aliases['zh-'+second];
  if(second?.length===4&&(lang==='zh'||second!=='Latn'))return null;
  return own(aliases,lang)?aliases[lang]:null;
 }
 function negotiate(languages=systemLocales()){
  const list=(Array.isArray(languages)?languages:[languages]).slice(0,16);
  for(const tag of list){
   const lang=languageMatch(tag);
   if(lang){
    const region=canonical(tag).split('-').slice(1).find(k=>/^[A-Z]{2}$/u.test(k));
    return {document:lang,region:own(regions,region)?region:locales[lang].region};
   }
  }
  return {document:base,region:locales[base].region};
 }
 function detect(languages){return negotiate(languages).document}
 function resolve(input={},languages){
  const issues=[],auto=input.ui==null||input.ui==='auto';
  const host=auto||input.document==='auto'?languages??systemLocales():[];
  const preferred=Array.isArray(host)?host:[host];
  const ui=auto?detect(preferred):languageMatch(input.ui)||base;
  if(auto?preferred.length&&normalize(preferred[0])!==ui:!normalize(input.ui))issues.push('uiFallback');
  const automatic=input.document==='auto'?negotiate(preferred):null;
  const normalized=automatic?automatic.document:normalize(input.document??base);
  if(input.document==='auto'&&preferred.length&&normalize(preferred[0])!==normalized)issues.push('documentFallback');
  if(!normalized)issues.push(rtlScript.test(tagString(input.document))?'rtl':'document');
  const document=normalized||base;
  const regionKey=input.region==null||input.region==='auto'?(automatic?.region||locales[document].region):
   (typeof input.region==='string'?input.region.toUpperCase():'');
  const region=own(regions,regionKey)?regionKey:locales[document].region;
  if(region!==regionKey)issues.push('region');
  const paperKey=input.paper??'auto';
  if(paperKey!=='auto'&&!own(papers,paperKey))issues.push('paper');
  const paper=own(papers,paperKey)?paperKey:regions[region].paper;
  return Object.freeze({ui,document,region,paper,issues:Object.freeze(issues),dir:'ltr'});
 }
 // Host chrome and proofing languages are independent. A saved document has priority over both.
 function resolveOffice(context,input={}){
  function read(key){
   try{return canonical(context?.[key])}catch{return ''}
  }
  const displayLanguage=read('displayLanguage'),contentLanguage=read('contentLanguage');
  const automatic=input.document==='auto';
  const document=automatic?(contentLanguage&&contentLanguage!=='auto'?contentLanguage:base):input.document;
  const state=resolve({ui:input.ui,document,region:input.region,paper:input.paper},displayLanguage?[displayLanguage]:[]);
  const issues=[...state.issues];
  if(automatic&&!normalize(contentLanguage))issues.push('documentFallback');
  return Object.freeze({...state,displayLanguage,contentLanguage,issues:Object.freeze(issues)});
 }
 function get(tag,table,key){
  const l=normalize(tag)||languageMatch(tag)||base;
  if(data.lookup)return data.lookup(l,table,key)??key;
  const row=own(data[table],key)?data[table][key]:null;
  const special=data.variants?.[l]?.[table];
  const backup=table==='messages'&&own(data.baseLabels,key)?data.baseLabels[key]:null;
  const values=[own(special,key)?special[key]:null,row?.[columns.indexOf(locales[l].ui)],row?.[0],backup];
  return values.find(value=>typeof value==='string'&&value.trim())??key;
 }
 function text(tag,key,values={}){
  if(typeof key!=='string')throw new TypeError('i18n.key');
  return get(tag,'messages',key).replace(/\{([A-Za-z]+)\}/gu,(token,k)=>own(values,k)?String(values[k]):token);
 }
 function templateName(id,ui,otherwise=id){
  // Optional adapters supply their own IDs. A translated label never registers an adapter.
  if(data.lookup){
   if(typeof id!=='string')return id;
   const language=normalize(ui)||languageMatch(ui)||base;
   return data.lookup(language,'catalog',id)??data.lookup(language,'messages','template.'+id)??otherwise;
  }
  if(typeof id!=='string'||own(data.catalog,id))return get(ui,'catalog',id);
  const key='template.'+id;
  return own(data.messages,key)||own(data.baseLabels,key)?get(ui,'messages',key):otherwise;
 }
 function languageName(tag){return locales[normalize(tag)]?.name||tag}
 function strict(tag){
  const resolved=normalize(tag);
  if(!resolved)throw new RangeError('error.unsupported');
  return resolved;
 }
 const mm=x=>Math.round(x*1440/25.4);
 function profile(document=base,region='auto',paper='auto'){
  const choice=resolve({ui:base,document,region,paper});
  if(choice.issues.some(k=>k!=='documentFallback'))throw new RangeError(choice.issues.includes('rtl')?'error.rtl':'error.unsupported');
  const locale=locales[choice.document],area=regions[choice.region];
  const cjk=locale.font!=='latin';
  const eastAsia=cjk?locale.word:area.eastAsia;
  const western=cjk?area.latin:locale.word;
  const [width,height]=papers[choice.paper],w=mm(width),h=mm(height),margin=mm(area.margin);
  const eastFonts=fonts[locales[aliases[eastAsia]].font];
  return Object.freeze({document:choice.document,region:choice.region,paper:choice.paper,cjk,dir:choice.dir,
   width,height,margin:area.margin,
   geo:Object.freeze({w,h,t:margin,b:margin,l:margin,r:margin,width:w-2*margin,header:720,footer:720}),
   punctuation:Object.freeze({quotes:Object.freeze([...locale.quotes]),stop:locale.stop,colon:locale.colon,comma:locale.comma,list:locale.list}),
   fonts:Object.freeze({eastAsia:Object.freeze([...eastFonts]),latin:Object.freeze([...fonts.latin])}),
   word:Object.freeze({eastAsia,western}),...data.profiles.typography[cjk?'cjk':'latin']});
 }
 function dateParts(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(value))throw new RangeError('error.invalidDate');
  const [y,m,d]=value.split('-').map(Number),date=new Date(0);
  date.setUTCFullYear(y,m-1,d);
  if(!y||date.toISOString().slice(0,10)!==value)throw new RangeError('error.invalidDate');
  return {date,y,m,d};
 }
 function cache(Ctor,options){
  const cache=new Map();
  return tag=>{
   if(!cache.has(tag)){
    let formatter;
    try{if(Ctor?.supportedLocalesOf([tag]).length)formatter=new Ctor(tag,options)}catch{}
    cache.set(tag,formatter);
   }
   return cache.get(tag);
  };
 }
 const datePrinter=cache(api.DateTimeFormat,{timeZone:'UTC',calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'long',day:'numeric'});
 const numberPrinter=cache(api.NumberFormat,{numberingSystem:'latn',maximumSignificantDigits:17});
 const collator=cache(api.Collator,{numeric:true,usage:'sort'});
 const words=cache(api.Segmenter,{granularity:'word'});
 function formatDate(iso,tag){
  const key=strict(tag),{date,y,m,d}=dateParts(iso),format=datePrinter(key);
  if(format)return format.format(date);
  switch(locales[key].date){
   case 'cjk':return y+'年'+m+'月'+d+'日';
   case 'pt':return d+' de '+months.pt[m-1]+' de '+y;
   case 'mdy':return months.en[m-1]+' '+d+', '+y;
   default:return d+' '+months.en[m-1]+' '+y;
  }
 }
 // Display only. Keep the original value for subsequent calculations and saving.
 function formatNumber(value,tag){
  if(value==null||value==='')return '';
  if((typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER)&&typeof value!=='bigint')
   throw new RangeError('number.invalid');
  const key=strict(tag),format=numberPrinter(key);
  if(format)return format.format(value);
  const [whole,fraction]=String(value).split('.'),pt=key==='pt-MO';
  if(/[eE]/u.test(String(value)))return String(value);
  return whole.replace(/\B(?=(\d{3})+(?!\d))/gu,pt?'\u00A0':',')+(fraction?(pt?',':'.')+fraction:'');
 }
 function sort(values,tag){
  const compare=collator(strict(tag))?.compare;
  return Array.from(values).sort(compare);
 }
 // A missing dictionary must not silently turn a grapheme count into a word count.
 function segment(value,tag){
  const engine=words(strict(tag));
  if(!engine)return {unit:'codePoint',items:Array.from(value)};
  return {unit:'word',items:Array.from(engine.segment(value)).filter(x=>x.isWordLike).map(x=>x.segment)};
 }
 function capabilities(tag){
  const key=strict(tag);
  return {date:!!datePrinter(key),number:!!numberPrinter(key),sort:!!collator(key),segment:!!words(key)};
 }
 return Object.freeze({supported,regionIds,normalize,resolve,resolveOffice,detect,systemLocales,languageName,templateName,text,
  formatDate,formatNumber,sort,segment,capabilities,profile});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterLocale;
