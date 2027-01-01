// Bounded compact original completion index. The build validates and sorts
// every record. Runtime holds two fixed-width strings, not one object per
// word or phrase. All prefix ranges are found by binary search and only the
// at-most-five visible alternatives are materialized.
const letterOriginalOfficeCompletion=(()=>{
 // Delay the catalogue and its regex/anchor setup until a completion lookup.
 let runtime=null;
 const active=()=>runtime||(runtime=initialize());
 function initialize(){
 const catalog=/* ORIGINAL_COMPLETION_PACKED_V2 */ null;
 const han=/^[\u3400-\u9fff]+$/u, text=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const assetText=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u;
 const privateText=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|账户|密码|密钥|金额|单价|银行卡|合同编号|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
 const boundary=/[，。；：！？、（）《》“”‘’…— \u3000]$/u;
 const neutral=/(?:发现|存在|疑似|未见|排查|核实|处理|检查|核查|复查|观察|出现|协调|涉及|关于|针对|现场|组织|防止|需)$/u;
 const groups=Object.freeze({'工作联系函':'函','函':'函','协调函':'函','整改函':'函','催办函':'函','回复函':'函','请示':'请示','项目请示':'请示','报告':'报告','工作报告':'报告','专题报告':'报告','通知':'通知','对外通知':'通知','公告':'通知','通告':'通知','会议通知':'通知','温馨提示':'通知','整改通知书':'通知','纪要':'纪要'});
 const codes=Object.freeze({'函':'0','请示':'1','报告':'2','通知':'3','纪要':'4'});
 const engineering=new Set(['工作联系函','协调函','整改函','整改通知书','项目请示','工作报告','专题报告']);
 const WORD_WIDTH=8, PHRASE_WIDTH=33, MAX_WORDS=2048, MAX_PHRASES=768, MAX_PHRASE_RECORDS=3072, MAX_ANCHORS=64;
 const blocked=Symbol('complete or invalid record');
 function admitted(line){return typeof line==='string'&&line.length<=120&&text.test(line)&&!privateText.test(line)}
 function decision(options){
  const values=[...new Set(options)].sort();
  if(!values.length)return null;
  if(values.length===1)return {type:'unique',suffix:values[0],alternatives:[],count:1};
  const a=values[0],z=values.at(-1);let n=0;while(n<a.length&&n<z.length&&a[n]===z[n])n++;
  const shared=a.slice(0,n);
  return {type:shared?'shared':'choices',suffix:shared||null,alternatives:values.slice(0,5),count:values.length};
 }
 function countOK(n,max){return Number.isSafeInteger(n)&&n>0&&n<=max}
 function at(table,width,i){return table.slice(i*width,(i+1)*width).trimEnd()}
 function lessAt(table,width,i,key){
  const start=i*width,limit=Math.min(width,key.length);
  for(let j=0;j<limit;j++){
   const c=table.charCodeAt(start+j),k=key.charCodeAt(j);
   if(c===32)return true; // padding is end-of-record, not a literal space
   if(c!==k)return c<k;
  }
  return width<key.length;
 }
 function lowerBound(table,width,count,key){
  let lo=0,hi=count;
  while(lo<hi){const mid=(lo+hi)>>>1;if(lessAt(table,width,mid,key))lo=mid+1;else hi=mid}
  return lo;
 }
 function wordOK(word){return typeof word==='string'&&word.length>=3&&word.length<=8&&han.test(word)&&!privateText.test(word)}
 function phraseOK(record){const body=record.slice(1);return /^[0-4]$/.test(record[0]||'')&&body.length>=6&&body.length<=32&&assetText.test(body)&&!privateText.test(body)&&/[。；：，]$/.test(body)}
 function inRange(table,width,count,key,firstIndex,valid,upper){
  if(firstIndex>=count)return null;
  const first=at(table,width,firstIndex);
  if(!first.startsWith(key))return null;
  if(!valid(first)||first===key)return blocked;
  const end=upper??lowerBound(table,width,count,key+'\uffff'),size=end-firstIndex;
  if(size<1)return blocked;
  if(size===1)return {type:'unique',suffix:first.slice(key.length),alternatives:[],count:1};
  const last=at(table,width,end-1);
  if(!valid(last)||!last.startsWith(key))return blocked;
  let common=key.length;while(common<first.length&&common<last.length&&first[common]===last[common])common++;
  const suffix=first.slice(key.length,common),alternatives=[];
  for(let i=firstIndex;i<Math.min(end,firstIndex+5);i++){
   const v=at(table,width,i);if(!valid(v)||!v.startsWith(key)||v.length<=key.length)return blocked;
   alternatives.push(v.slice(key.length));
  }
  return {type:suffix?'shared':'choices',suffix:suffix||null,alternatives,count:size};
 }
 function create(data,builtIn=false){
  const enabled=data?.schema==='letter-original-completion/packed-v2'&&countOK(data.wordCount,MAX_WORDS)&&
   typeof data.wordTable==='string'&&data.wordTable.length===data.wordCount*WORD_WIDTH&&
   countOK(data.phraseCount,MAX_PHRASES)&&countOK(data.phraseRecordCount,MAX_PHRASE_RECORDS)&&
   data.phraseRecordCount>=data.phraseCount&&data.phraseRecordCount<=data.phraseCount*5&&
   typeof data.phraseTable==='string'&&data.phraseTable.length===data.phraseRecordCount*PHRASE_WIDTH&&
   Array.isArray(data.anchors)&&data.anchors.length<=MAX_ANCHORS;
  const wordTable=enabled?data.wordTable:'',wordCount=enabled?data.wordCount:0;
  const phraseTable=enabled?data.phraseTable:'',phraseCount=enabled?data.phraseCount:0,phraseRecordCount=enabled?data.phraseRecordCount:0;
  const anchors=new Map();
  if(enabled)for(const row of data.anchors){
   if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||!han.test(row[0])||row[0].length>2||anchors.has(row[0])||
      !Array.isArray(row[1])||row[1].length<(row[0].length===1?2:1)||row[1].length>5||row[1].some(x=>typeof x!=='string'||!han.test(x)||x.length>5||privateText.test(row[0]+x))||
      new Set(row[1]).size!==row[1].length)throw Error('invalid original anchor');
   anchors.set(row[0],row[1]);
  }
  let fast=null;
  if(enabled&&builtIn&&typeof letterDocumentCore!=='undefined')
   letterDocumentCore.original(wordTable,wordCount,phraseTable,phraseRecordCount).then(f=>{fast=f});
  function short(kind,line){
   if(!enabled||!engineering.has(kind)||!admitted(line))return null;
   for(const len of [2,1]){
    const key=line.slice(-len),before=line.slice(0,-len),choices=anchors.get(key);
    if(key.length===len&&choices&&(!before||boundary.test(before)||neutral.test(before)))return decision(choices);
   }
   return null;
  }
  function word(line){
   // Full 8-Han word guard and longest suffix preference are identical to
   // original general lexicon behavior; no array needs materializing.
   const rawTail=line.match(/[\u3400-\u9fff]{3,8}$/u)?.[0];
   if(!rawTail)return null;
   if(fast){
    try{
     const hit=fast.word(rawTail);
     if(hit===-1)return blocked;
     if(!hit)return null;
     return inRange(wordTable,WORD_WIDTH,wordCount,rawTail.slice(-hit.length),hit.start,wordOK,hit.end);
    }catch(_){fast=null}
   }
   if(rawTail.length===8){const i=lowerBound(wordTable,WORD_WIDTH,wordCount,rawTail);if(i<wordCount&&at(wordTable,WORD_WIDTH,i)===rawTail)return blocked}
   const tail=rawTail.slice(-7);
   for(let n=tail.length;n>=3;n--){
    const key=tail.slice(-n),i=lowerBound(wordTable,WORD_WIDTH,wordCount,key);
    const got=inRange(wordTable,WORD_WIDTH,wordCount,key,i,wordOK);
    if(got)return got;
   }
   return null;
  }
  function phrase(kind,line){
   const code=codes[groups[kind]];
   if(code===undefined||/[。！？]$/.test(line))return null;
   if(fast){
    try{
     const hit=fast.phrase(code,line);
     if(!hit)return null;
     const key=code+line.slice(-hit.length);
     const got=inRange(phraseTable,PHRASE_WIDTH,phraseRecordCount,key,hit.start,phraseOK,hit.end);
     return !got||got===blocked?null:{decision:got,matchedLength:hit.length};
    }catch(_){fast=null}
   }
   for(let n=Math.min(32,line.length);n>=5;n--){
    const prefix=line.slice(-n),before=line.slice(0,-n);
    if(before&&!boundary.test(before))continue;
    if((prefix.match(/[\u3400-\u9fff]/gu)||[]).length<5)continue;
    const key=code+prefix,i=lowerBound(phraseTable,PHRASE_WIDTH,phraseRecordCount,key);
    const got=inRange(phraseTable,PHRASE_WIDTH,phraseRecordCount,key,i,phraseOK);
    if(got===blocked)return null;
    if(got)return {decision:got,matchedLength:n};
   }
   return null;
  }
  function matchPhrase(kind,line){
   return enabled&&Object.prototype.hasOwnProperty.call(groups,kind)&&admitted(line)?phrase(kind,line):null;
  }
  function resolve(kind,line,originalWordAllows){
   if(!enabled||!Object.prototype.hasOwnProperty.call(groups,kind)||!admitted(line))return null;
   const p=matchPhrase(kind,line);if(p)return {source:'phrase',decision:p.decision};
   if(originalWordAllows!==true)return null;
   const w=word(line);if(w===blocked)return null;
   if(w)return {source:'word',decision:w};
   const s=short(kind,line);return s?{source:'anchor',decision:s}:null;
  }
  return Object.freeze({short,resolve,matchPhrase,stats:()=>({phrases:phraseCount,phraseRecords:phraseRecordCount,anchors:anchors.size,words:{loaded:false,entries:wordCount,wordStringUnits:wordTable.length},phraseStringUnits:phraseTable.length,representation:'fixed-width strings; no per-record index objects'})});
 }
 const index=create(catalog,true);
 return Object.freeze({create:data=>create(data),short:index.short,resolve:index.resolve,matchPhrase:index.matchPhrase,stats:index.stats});
 }
 return Object.freeze({create:(...args)=>active().create(...args),short:(...args)=>active().short(...args),
  resolve:(...args)=>active().resolve(...args),matchPhrase:(...args)=>active().matchPhrase(...args),stats:()=>active().stats()});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterOriginalOfficeCompletion;
