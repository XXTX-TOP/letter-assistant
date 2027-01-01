// Pure, bounded dictionary lookups. The caller retains all editor/IME controls.
// Only one winner per exact committed prefix; no per-keystroke catalog scan.
const letterPhraseIndex=(()=>{
 const han=/[\u3400-\u9fff]/gu;
 const text=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u;
 const lineText=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const privateText=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/;
 // Additional protected input markers are checked only on typed context,
 // not on the public catalog source: generic terms are not private records.
 const privateContext=/账号|账户|密码|密钥|金额|单价|银行卡|合同编号/u;
 const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
 const groupFor=Object.freeze({'函':'letter','请示':'request','报告':'report','通知':'notice','纪要':'minutes'});
 const roleOrder=Object.freeze({
  letter:['coordination','suggestion','problem','closing'],
  request:['request','problem','suggestion','coordination'],
  report:['report','problem','suggestion','coordination','closing'],
  notice:['notice','problem'],
  minutes:['minutes','coordination','suggestion','problem']
 });
 function create(legacy,kinds,compiled,reload){
  let fast,retry;
  const maps=Object.fromEntries(Object.keys(roleOrder).map(k=>[k,new Map()]));
  const shortMaps=Object.fromEntries(Object.keys(roleOrder).map(k=>[k,new Map()]));
  let longest=0,entries=0,shortAnchors=0,maxBucket=0;
  function add(group,phrase,order,role,legacyRow,id){
   if(!own(maps,group)||typeof phrase!=='string'||phrase.length<3||phrase.length>32||!text.test(phrase))throw Error('Invalid phrase entry');
   const rank=legacyRow?-1:roleOrder[group].indexOf(role);
   if(rank<0&&!legacyRow)throw Error('Invalid phrase role');
   longest=Math.max(longest,phrase.length-1);
   // Retain only one row per entire phrase per group, rather than a
   // separate suffix object for every length of every prefix.
   const key=phrase.slice(0,3),map=maps[group];
   let bucket=map.get(key);
   if(!bucket){bucket=[];map.set(key,bucket);}
   bucket.push({phrase,rank,order,id,legacyRow});
   maxBucket=Math.max(maxBucket,bucket.length);
   entries++;
  }
  for(const [group,phrases] of Object.entries(legacy)){
   if(!Array.isArray(phrases)||phrases.length>64)throw Error('Invalid legacy groups');
   phrases.forEach((p,i)=>add(group,p,i,'',true,String(i)));
  }
  if(compiled!==null){
   if(!compiled||compiled.schema!==1||!Array.isArray(compiled.rows)||compiled.rows.length>512)throw Error('Invalid phrase catalog');
   const seen=new Set();
   for(const row of compiled.rows){
    if(!Array.isArray(row)||row.length!==5)throw Error('Invalid phrase row');
    const [id,phrase,allowed,role,priority]=row;
    if(typeof id!=='string'||seen.has(id)||!Array.isArray(allowed)||allowed.length<1||allowed.length>5||new Set(allowed).size!==allowed.length||
       !Number.isSafeInteger(priority)||priority<0||typeof phrase!=='string'||privateText.test(phrase))throw Error('Invalid phrase row');
    seen.add(id);
    for(const kind of allowed){
     if(!own(groupFor,kind))throw Error('Invalid phrase kind');
     add(groupFor[kind],phrase,priority,role,false,id);
    }
   }
   if(compiled.terms!==undefined){
    if(!Array.isArray(compiled.terms)||compiled.terms.length>64)throw Error('Invalid short engineering terms');
    const anchors=new Set();
    for(const row of compiled.terms){
     if(!Array.isArray(row)||row.length!==3)throw Error('Invalid short engineering term');
     const [anchor,suffix,allowed]=row;
     if(typeof anchor!=='string'||!/^[\u3400-\u9fff]{2}$/u.test(anchor)||anchors.has(anchor)||
        typeof suffix!=='string'||!/^[\u3400-\u9fff]{1,5}$/u.test(suffix)||privateText.test(anchor+suffix)||
        !Array.isArray(allowed)||allowed.length<1||allowed.length>5||new Set(allowed).size!==allowed.length)throw Error('Invalid short engineering term');
     anchors.add(anchor);
     for(const kind of allowed){
      if(!own(groupFor,kind))throw Error('Invalid short engineering kind');
      shortMaps[groupFor[kind]].set(anchor,suffix);
     }
    }
    shortAnchors=anchors.size;
   }
  }
  // Sort each short-prefix bucket once; longest valid prefix still wins.
  for(const map of Object.values(maps))for(const bucket of map.values())
   bucket.sort((a,b)=>a.rank-b.rank||a.order-b.order||(a.id<b.id?-1:a.id>b.id?1:0));
  // Bounded by at most 29 bucket lookups, catalog limit, and a 120-character admitted line.
  const maxPrefix=Math.min(31,longest),prefixes=Object.values(maps).reduce((n,m)=>n+m.size,0);
  // Only the immutable built-in catalogue supplies a rebuild function.
  // Drop all JS long-prefix buckets on handoff, retaining short anchors.
  if(reload&&typeof letterDocumentCore!=='undefined'){
   letterDocumentCore.phrases(maps,entries,maxPrefix).then(lookup=>{
    if(lookup){
     fast=lookup;
     for(const map of Object.values(maps))map.clear();
    }
   });
  }
  function admitted(kind,line){
   return typeof kind==='string'&&own(kinds,kind)&&typeof line==='string'&&line.length<=120&&lineText.test(line)&&!privateText.test(line)&&!privateContext.test(line);
  }
  // Only reviewed two-Han anchors. Standalone/after punctuation is safe;
  // within a running sentence require a bounded neutral engineering context.
  const boundary=/[，。；：！？、（）《》“”‘’…— \u3000]$/u;
  const context=/(?:发现|存在|疑似|未见|排查|核实|处理|检查|核查|复查|观察|出现|协调|涉及|关于|针对|现场|组织|检查了|防止|需|对|与|及|和|无|的)$/u;
  function findShort(kind,line){
   if(!admitted(kind,line)||line.length<2)return null;
   const suffix=shortMaps[kinds[kind]]?.get(line.slice(-2));
   if(!suffix)return null;
   const before=line.slice(0,-2);
   return !before||boundary.test(before)||context.test(before)?suffix:null;
  }
  function find(kind,line,detail=false){
   if(!admitted(kind,line))return null;
   const map=maps[kinds[kind]];
   if(!map)return null;
   if(retry)return detail?retry.findMatch(kind,line):retry.find(kind,line);
   if(fast){
    try{
     const hit=fast(kinds[kind],line);
     if(hit)return detail?hit:hit.suffix;
    }catch(_){
     fast=null;
     retry=create(legacy,kinds,reload());
     return detail?retry.findMatch(kind,line):retry.find(kind,line);
    }
   }else for(let n=Math.min(line.length,maxPrefix);n>=3;n--){
    const prefix=line.slice(-n),bucket=map.get(prefix.slice(0,3));
    if(!bucket)continue;
    const enoughHan=(prefix.match(han)||[]).length>=3;
    for(const row of bucket)
     if(row.phrase.length>n&&row.phrase.startsWith(prefix)&&(row.legacyRow||enoughHan)){
      const suffix=row.phrase.slice(n);return detail?{suffix,matchedLength:n}:suffix;
     }
   }
   const suffix=findShort(kind,line);return detail&&suffix?{suffix,matchedLength:2}:suffix;
  }
  const findMatch=(kind,line)=>find(kind,line,true);
  return Object.freeze({find,findShort,findMatch,stats:Object.freeze({entries,prefixes,maxPrefix,shortAnchors,maxBucket})});
 }
 return Object.freeze({create});
})();
if(typeof module!=='undefined')module.exports=letterPhraseIndex;
