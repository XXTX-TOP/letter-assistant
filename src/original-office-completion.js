// Bounded compact original completion index. The build validates and sorts
// every record. Runtime holds fixed-width strings or bounded physical pages,
// never one object per word or phrase. Prefix ranges use binary search and only the
// at-most-five visible alternatives are materialized.
const letterOriginalOfficeCompletion=(()=>{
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
 const WORD_PAGE_SIZE=2048, PHRASE_PAGE_SIZE=1024, MAX_WORD_PAGES=4, MAX_PHRASE_PAGES=8, MAX_SHARDED_PHRASES=2048, MAX_SHARDED_UNITS=160000;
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
 function at(table,width,i){
  if(typeof table!=='string'){const page=Math.floor(i/table.size);i-=page*table.size;table=table.pages[page]}
  return table.slice(i*width,(i+1)*width).trimEnd()
 }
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
  if(typeof table!=='string'){
   // Page tails are ordered by the compiler. Locate exactly one physical
   // page before binary-searching it; ranges and indices remain global.
   let lo=0,hi=table.pages.length;
   while(lo<hi){const mid=(lo+hi)>>>1;const page=table.pages[mid];
    if(lessAt(page,width,page.length/width-1,key))lo=mid+1;else hi=mid;
   }
   if(lo===table.pages.length)return count;
   const page=table.pages[lo];return lo*table.size+lowerBound(page,width,page.length/width,key)
  }
  let lo=0,hi=count;
  while(lo<hi){const mid=(lo+hi)>>>1;if(lessAt(table,width,mid,key))lo=mid+1;else hi=mid}
  return lo;
 }
 function wordOK(word){return typeof word==='string'&&word.length>=3&&word.length<=8&&han.test(word)&&!privateText.test(word)}
 function phraseOK(record){const body=record.slice(1);return /^[0-4]$/.test(record[0]||'')&&body.length>=6&&body.length<=32&&assetText.test(body)&&!privateText.test(body)&&/[。；：，]$/.test(body)}
 function inRange(table,width,count,key,firstIndex,valid){
  if(firstIndex>=count)return null;
  const first=at(table,width,firstIndex);
  if(!first.startsWith(key))return null;
  if(!valid(first)||first===key)return blocked;
  const end=lowerBound(table,width,count,key+'\uffff'),size=end-firstIndex;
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
 function pageTable(pages,width,size,count,maxPages,valid){
  if(!Array.isArray(pages)||pages.length!==Math.ceil(count/size)||pages.length>maxPages)return null;
  let previous=null;
  for(let i=0;i<pages.length;i++){
   const page=pages[i],n=Math.min(size,count-i*size);
   if(typeof page!=='string'||page.length!==n*width)return null;
   // Validate every v3 record before enabling either table, including
   // interior order, duplicates, invalid text and exact padding. No data
   // from a damaged page or any other page can be partially accepted.
   for(let j=0;j<n;j++){
    const record=at(page,width,j);
    if(!valid(record)||record.padEnd(width) !== page.slice(j*width,(j+1)*width)||(previous!==null&&previous>=record))return null;
    previous=record;
   }
  }
  return {pages:Object.freeze(pages.slice()),size};
 }
 function create(data){
  const legacy=data?.schema==='letter-original-completion/packed-v2'&&countOK(data.wordCount,MAX_WORDS)&&
   typeof data.wordTable==='string'&&data.wordTable.length===data.wordCount*WORD_WIDTH&&
   countOK(data.phraseCount,MAX_PHRASES)&&countOK(data.phraseRecordCount,MAX_PHRASE_RECORDS)&&
   data.phraseRecordCount>=data.phraseCount&&data.phraseRecordCount<=data.phraseCount*5&&
   typeof data.phraseTable==='string'&&data.phraseTable.length===data.phraseRecordCount*PHRASE_WIDTH&&
   Array.isArray(data.anchors)&&data.anchors.length<=MAX_ANCHORS;
  const sharded=data?.schema==='letter-original-completion/packed-v3'&&countOK(data.wordCount,WORD_PAGE_SIZE*MAX_WORD_PAGES)&&
   countOK(data.phraseCount,MAX_SHARDED_PHRASES)&&countOK(data.phraseRecordCount,PHRASE_PAGE_SIZE*MAX_PHRASE_PAGES)&&
   data.phraseRecordCount>=data.phraseCount&&data.phraseRecordCount<=data.phraseCount*5&&
   data.wordCount*WORD_WIDTH+data.phraseRecordCount*PHRASE_WIDTH<=MAX_SHARDED_UNITS&&
   Array.isArray(data.anchors)&&countOK(data.anchors.length,MAX_ANCHORS)&&
   Object.keys(data).sort().join(',')==='anchors,phraseCount,phrasePages,phraseRecordCount,schema,wordCount,wordPages';
  const wp=sharded?pageTable(data.wordPages,WORD_WIDTH,WORD_PAGE_SIZE,data.wordCount,MAX_WORD_PAGES,wordOK):null;
  // Temporary unique-body counting verifies the declared unexpanded phrase
  // count. Not retained as an index, and never runs on the v2 hot path.
  function checkedPhrases(){
   if(!sharded)return null;
   const bodies=new Set();
   const pages=pageTable(data.phrasePages,PHRASE_WIDTH,PHRASE_PAGE_SIZE,data.phraseRecordCount,MAX_PHRASE_PAGES,
    r=>{if(!phraseOK(r))return false;bodies.add(r.slice(1));return true});
   return pages&&bodies.size===data.phraseCount?pages:null;
  }
  const pp=checkedPhrases();
  const enabled=legacy||!!(wp&&pp);
  const wordTable=legacy?data.wordTable:wp||'',wordCount=enabled?data.wordCount:0;
  const phraseTable=legacy?data.phraseTable:pp||'',phraseCount=enabled?data.phraseCount:0,phraseRecordCount=enabled?data.phraseRecordCount:0;
  const anchors=new Map();
  if(enabled)for(const row of data.anchors){
   if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||!han.test(row[0])||row[0].length>2||anchors.has(row[0])||
      !Array.isArray(row[1])||row[1].length<(row[0].length===1?2:1)||row[1].length>5||row[1].some(x=>typeof x!=='string'||!han.test(x)||x.length>5||privateText.test(row[0]+x))||
      new Set(row[1]).size!==row[1].length)throw Error('invalid original anchor');
   anchors.set(row[0],legacy?row[1]:Object.freeze(row[1].slice()));
  }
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
  return Object.freeze({short,resolve,matchPhrase,stats:()=>({phrases:phraseCount,phraseRecords:phraseRecordCount,anchors:anchors.size,words:{loaded:false,entries:wordCount,wordStringUnits:wordCount*WORD_WIDTH},phraseStringUnits:phraseRecordCount*PHRASE_WIDTH,representation:enabled&&!legacy?'bounded fixed-width pages; no per-record index objects':'fixed-width strings; no per-record index objects',...(enabled&&!legacy?{wordPages:wp.pages.length,phrasePages:pp.pages.length}:{})})});
 }
 const runtime=create(catalog);
 return Object.freeze({create,short:runtime.short,resolve:runtime.resolve,matchPhrase:runtime.matchPhrase,stats:runtime.stats});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterOriginalOfficeCompletion;
