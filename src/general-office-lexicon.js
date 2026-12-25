// MIT source notices are embedded with the compact word string at build
// time. Exact per-word source references and DF remain in the versioned
// data catalog, not duplicated as a live runtime object or parsed on startup.
const letterGeneralOfficeLexicon=(()=>{
 const catalog=()=>(/* GENERAL_OFFICE_LEXICON_V1 */ null);
 const zh=/^[\u3400-\u9fff]{2,8}$/u;
 const lineText=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const privateText=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|账户|密码|密钥|金额|单价|银行卡|合同编号|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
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
  function lookup(line,choices=false,allowFallback=false){
   if(typeof line!=='string'||line.length>120||!lineText.test(line)||privateText.test(line))return allowFallback?false:null;
   // Only the actual contiguous Han tail counts; a safe committed punctuation
   // boundary must not suppress a legitimate unique term (现场：消防联动控制).
   // Any private-marked, numeric or mixed-code line abstains before index load.
   const rawTail=line.match(/[\u3400-\u9fff]{3,8}$/u)?.[0];
   if(!rawTail)return allowFallback?true:null;
   const source=prepare();
   // The catalog admits eight-Han completed terms, even though an insertable
   // prefix can only be up to seven. Check the full eight before truncation.
   // Otherwise e.g. 电力系统暂态稳定 is misread as a shorter suffix prefix.
   if(rawTail.length===8&&source[lowerBound(source,rawTail)]===rawTail)return allowFallback?false:null;
   const tail=rawTail.slice(-7);
   for(let n=Math.min(7,tail.length);n>=3;n--){
    const key=tail.slice(-n);
    if(!zh.test(key))break;
    const i=lowerBound(source,key),word=source[i];
    if(word===key)return allowFallback?false:null; // complete term: don't guess continuation
    if(word?.startsWith(key)){
     if(allowFallback)return false;
     if(!source[i+1]?.startsWith(key))return choices?{type:'unique',suffix:word.slice(n),alternatives:[],count:1}:word.slice(n);
     if(!choices)return null; // legacy unique-only API; no shorter fallback
     // Lexicographic prefix ranges are contiguous. Use both endpoints of the
     // whole range to find its common continuation, not merely the top 5.
     const end=lowerBound(source,key+'\uffff'),count=end-i,last=source[end-1];
     let shared=n;
     while(shared<word.length&&shared<last.length&&word[shared]===last[shared])shared++;
     const suffix=word.slice(n,shared),alternatives=source.slice(i,Math.min(end,i+5)).map(term=>term.slice(n));
     return {type:suffix?'shared':'choices',suffix:suffix||null,alternatives,count};
    }
   }
   return allowFallback?true:null;
  }
  const find=line=>lookup(line,false),resolve=line=>lookup(line,true),allowsExtension=line=>lookup(line,true,true);
  return Object.freeze({find,resolve,allowsExtension,stats:()=>({loaded:words!==null,entries:words?.length??0,wordStringUnits:text.length})});
 }
 let runtime=null;
 const active=()=>runtime||(runtime=create(catalog()));
 return Object.freeze({create,find:(...args)=>active().find(...args),resolve:(...args)=>active().resolve(...args),
  allowsExtension:(...args)=>active().allowsExtension(...args),stats:()=>active().stats()});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterGeneralOfficeLexicon;
