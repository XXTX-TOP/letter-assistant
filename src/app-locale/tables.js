// The desktop page embeds the exact same rows as the standalone locale
// package. Decode keys once, then only the UI column in use and its overrides.
const letterLocaleResources=(function (data) {
 'use strict';
 const read=id=>JSON.parse(document.getElementById('laI18n-'+id).textContent);
 const groups=new Map();
 function table(group){
  if(!groups.has(group)){
   const keys=read(group+'-keys');
   const ids=new Map();
   for(let i=0;i<keys.length;i++)ids.set(keys[i],i);
   groups.set(group,{ids});
  }
  return groups.get(group);
 }
 function column(group,rows,code){
  if(code==='cn')return rows.base||(rows.base=read(group+'-cn'));
  if(rows.code!==code){
   rows.values=read(group+'-'+code);
   rows.code=code;
  }
  return rows.values;
 }
 let language,variants;
 function lookup(tag,type,key){
  if(typeof key!=='string')return;
  const group=type==='catalog'?'catalog':key.startsWith('journal.')?'journal':
   key.startsWith('template.')||data.common.includes(key)?'common':'other';
  const rows=table(group),i=rows.ids.get(key);
  if(i===undefined)return;
  // Original Chinese catalogue names are also the stable draft keys.
  if(group==='catalog'&&tag===data.profiles.default&&data.identityCatalog)return key;
  if(language!==tag){
   variants=data.special.includes(tag)?read('variants-'+tag):null;
   language=tag;
  }
  const special=variants?.[type];
  if(special&&Object.prototype.hasOwnProperty.call(special,key)&&special[key]?.trim())return special[key];
  const value=column(group,rows,data.profiles.locales[tag].ui)[i];
  return value?.trim()?value:column(group,rows,'cn')[i];
 }
 function journalKeys(){
  const rows=table('journal'),labels=column('journal',rows,'cn');
  const result=new Map();
  for(const [key,i] of rows.ids)result.set(labels[i],key);
  return result;
 }
 function chromeKeys(labelsOnly=false){
  const labels=read('chrome');
  if(labelsOnly)return new Set(labels);
  const keys=read('chrome-ids'),result=new Map();
  if(labels.length!==keys.length)throw Error('Inconsistent offline UI table');
  for(let i=0;i<labels.length;i++)result.set(labels[i],keys[i]);
  return result;
 }
 return {profiles:data.profiles,examples:data.examples,restored:data.restored,lookup,chromeKeys,journalKeys};
})(/*__DATA__*/);
