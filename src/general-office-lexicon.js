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
 // Complete terms win over shorter suffixes, including full eight-Han ones.
 // The Rust and JS implementations both use a half-open lexicographic range.
 function jsRange(source,tail){
  for(let n=tail.length;n>=3;n--){
   const key=tail.slice(-n),start=lowerBound(source,key),word=source[start];
   if(word===key)return -1;
   if(word?.startsWith(key)){
    const end=source[start+1]?.startsWith(key)?lowerBound(source,key+'\uffff'):start+1;
    return {start,end,length:n};
   }
  }
  return 0;
 }
 function create(data){
  const text=data?.schema==='letter-general-office-lexicon/v1'&&typeof data.words==='string'&&data.words.length<=100000?data.words:'';
  let words=null,accelerated=null,entries=0,attempted=false;
  function prepare(){
   if(words||accelerated)return;
   // Lazy array only: no per-word prefix Maps, trie nodes or source objects.
   const list=text?text.split('\n'):[];
   if(list.length>10000||list.some((word,i)=>!zh.test(word)||(i>0&&sorted(list[i-1],word)>=0)))words=[];
   else words=list;
   // Launch at most once per validated index. Do not capture a request
   // or replace a visible suggestion when the public table becomes ready.
   entries=words.length;
   if(entries&&!attempted&&typeof letterDocumentCore!=='undefined'){
    attempted=true;
    letterDocumentCore.dictionary(words).then(lookup=>{
     if(lookup){accelerated=lookup;words=null}
    });
   }
  }
  function lookup(line,choices=false,allowFallback=false){
   if(typeof line!=='string'||line.length>120||!lineText.test(line)||privateText.test(line))return allowFallback?false:null;
   // Only the actual contiguous Han tail counts; a safe committed punctuation
   // boundary must not suppress a legitimate unique term (现场：消防联动控制).
   // Any private-marked, numeric or mixed-code line abstains before index load.
   const rawTail=line.match(/[\u3400-\u9fff]{3,8}$/u)?.[0];
   if(!rawTail)return allowFallback?true:null;
   prepare();
   let range;
   if(accelerated){
    try{range=accelerated(rawTail)}catch(_){accelerated=null;prepare()}
   }
   range??=jsRange(words,rawTail);
   if(allowFallback)return range===0;
   if(range===0||range===-1)return null;
   const {start,end,length:n}=range,word=term(start),count=end-start;
   if(count===1)return choices?{type:'unique',suffix:word.slice(n),alternatives:[],count:1}:word.slice(n);
   if(!choices)return null;
   // Use both ends of the entire range, not just the first five alternatives.
   const last=term(end-1);
   let shared=n;
   while(shared<word.length&&shared<last.length&&word[shared]===last[shared])shared++;
   const suffix=word.slice(n,shared),alternatives=[];
   for(let i=start;i<Math.min(end,start+5);i++)alternatives.push(term(i).slice(n));
   return {type:suffix?'shared':'choices',suffix:suffix||null,alternatives,count};
  }
  function term(i){
   if(words)return words[i];
   // Packed words omit the line breaks in the original string.
   const bounds=accelerated.bounds,delta=i-(entries+1);
   return text.slice(bounds[i]+delta,bounds[i+1]+delta);
  }
  const find=line=>lookup(line,false),resolve=line=>lookup(line,true),allowsExtension=line=>lookup(line,true,true);
  return Object.freeze({find,resolve,allowsExtension,stats:()=>({loaded:!!(words||accelerated),entries,wordStringUnits:text.length})});
 }
 let runtime=null;
 const active=()=>runtime||(runtime=create(catalog()));
 return Object.freeze({create,find:(...args)=>active().find(...args),resolve:(...args)=>active().resolve(...args),
  allowsExtension:(...args)=>active().allowsExtension(...args),stats:()=>active().stats()});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterGeneralOfficeLexicon;
