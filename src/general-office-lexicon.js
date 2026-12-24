// MIT source notices are embedded with the compact word string at build
// time. Exact per-word source references and DF remain in the versioned
// data catalog, not duplicated as a live runtime object or parsed on startup.
const letterGeneralOfficeLexicon=(()=>{
 const catalog=/* GENERAL_OFFICE_LEXICON_V1 */ null;
 const zh=/^[\u3400-\u9fff]{2,8}$/u;
 const sorted=(a,b)=>a<b?-1:a>b?1:0;
 function lowerBound(words,key){
  let lo=0,hi=words.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(words[mid]<key)lo=mid+1;else hi=mid}
  return lo;
 }
 function create(data){
  const text=data?.schema==='letter-general-office-lexicon/v1'&&typeof data.words==='string'&&data.words.length<=100000?data.words:'';
  let words=null;
  function prepare(){
   if(words)return words;
   // Lazy array only: no per-word prefix Maps, trie nodes or source objects.
   const list=text?text.split('\n'):[];
   if(list.length>10000||list.some((word,i)=>!zh.test(word)||(i>0&&sorted(list[i-1],word)>=0)))words=[];
   else words=list;
   return words;
  }
  function find(line){
   if(typeof line!=='string'||line.length>120||!/[\u3400-\u9fff]{3}$/.test(line))return null;
   const source=prepare(),tail=line.slice(-7);
   for(let n=Math.min(7,tail.length);n>=3;n--){
    const key=tail.slice(-n);
    if(!zh.test(key))break;
    const i=lowerBound(source,key),word=source[i];
    if(word===key)return null; // complete term: don't guess continuation
    if(word?.startsWith(key)){
     if(source[i+1]?.startsWith(key))return null; // ambiguous: no shorter fallback
     return word.slice(n);
    }
   }
   return null;
  }
  return Object.freeze({find,stats:()=>({loaded:words!==null,entries:words?.length??0,wordStringUnits:text.length})});
 }
 const runtime=create(catalog);
 return Object.freeze({create,find:runtime.find,stats:runtime.stats});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterGeneralOfficeLexicon;
