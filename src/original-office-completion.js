// Original neutral office phrases and engineering vocabulary; separate from
// external-source licensed catalogs. All output requires existing explicit
// acceptance; no document text, model, network or stored history.
const letterOriginalOfficeCompletion=(()=>{
 const catalog=/* ORIGINAL_COMPLETION_V1 */ null;
 const han=/^[\u3400-\u9fff]+$/u, text=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const privateText=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|账户|密码|密钥|金额|单价|银行卡|合同编号|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
 const boundary=/[，。；：！？、（）《》“”‘’…— \u3000]$/u;
 const neutral=/(?:发现|存在|疑似|未见|排查|核实|处理|检查|核查|复查|观察|出现|协调|涉及|关于|针对|现场|组织|防止|需)$/u;
 const groups=Object.freeze({'工作联系函':'函','函':'函','协调函':'函','整改函':'函','催办函':'函','回复函':'函','请示':'请示','项目请示':'请示','报告':'报告','工作报告':'报告','专题报告':'报告','通知':'通知','对外通知':'通知','公告':'通知','通告':'通知','会议通知':'通知','温馨提示':'通知','整改通知书':'通知','纪要':'纪要'});
 const engineering=new Set(['工作联系函','协调函','整改函','整改通知书','项目请示','工作报告','专题报告']);
 function admitted(line){return typeof line==='string'&&line.length<=120&&text.test(line)&&!privateText.test(line)}
 function decision(options){
  const values=[...new Set(options)].sort();
  if(!values.length)return null;
  if(values.length===1)return {type:'unique',suffix:values[0],alternatives:[],count:1};
  const a=values[0],z=values.at(-1);let n=0;while(n<a.length&&n<z.length&&a[n]===z[n])n++;
  const shared=a.slice(0,n);
  return {type:shared?'shared':'choices',suffix:shared||null,alternatives:values.slice(0,5),count:values.length};
 }
 function create(data,generalFactory){
  const enabled=data?.schema==='letter-original-completion/v1'&&typeof generalFactory==='function'&&typeof data.words==='string'&&
   data.words.length<=6000&&Array.isArray(data.phrases)&&data.phrases.length<=256&&Array.isArray(data.anchors)&&data.anchors.length<=64;
  const words=enabled?generalFactory({schema:'letter-general-office-lexicon/v1',words:data.words}):null;
  const buckets=Object.fromEntries(['函','请示','报告','通知','纪要'].map(k=>[k,new Map()])),anchors=new Map();
  if(enabled){
   for(const row of data.phrases){
    if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||row[0].length<6||row[0].length>32||!admitted(row[0])||!Array.isArray(row[1]))throw Error('invalid original phrase');
    for(const kind of row[1]){
     if(!Object.prototype.hasOwnProperty.call(buckets,kind))throw Error('invalid original phrase kind');
     const key=row[0].slice(0,5),list=buckets[kind].get(key)||[];
     list.push(row[0]);buckets[kind].set(key,list);
    }
   }
   for(const row of data.anchors){
    if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||!han.test(row[0])||row[0].length>2||anchors.has(row[0])||
       !Array.isArray(row[1])||row[1].length<(row[0].length===1?2:1)||row[1].length>5||row[1].some(x=>typeof x!=='string'||!han.test(x)||x.length>5||privateText.test(row[0]+x)))throw Error('invalid original anchor');
    anchors.set(row[0],row[1]);
   }
  }
  function short(kind,line){
   if(!enabled||!engineering.has(kind)||!admitted(line))return null;
   for(const len of [2,1]){
    const key=line.slice(-len),before=line.slice(0,-len),choices=anchors.get(key);
    if(key.length===len&&choices&&(!before||boundary.test(before)||neutral.test(before)))return decision(choices);
   }
   return null;
  }
  function phrase(kind,line){
   const map=buckets[groups[kind]];if(!map||/[。！？]$/.test(line))return null;
   // Never guess from a generic three-character stem. Demand a reviewed
   // longer start (at least five Han characters) at a clear phrase boundary.
   // Preserve the complete term if it is also a prefix of another phrase.
   for(let n=Math.min(32,line.length);n>=5;n--){
    const prefix=line.slice(-n),before=line.slice(0,-n);
    if(before&&!boundary.test(before))continue;
    if((prefix.match(/[\u3400-\u9fff]/gu)||[]).length<5)continue;
    const list=map.get(prefix.slice(0,5));if(!list)continue;
    if(list.includes(prefix))return null;
    const options=list.filter(x=>x.startsWith(prefix)&&x.length>n).map(x=>x.slice(n));
    if(options.length)return {decision:decision(options),matchedLength:n};
   }
   return null;
  }
  function matchPhrase(kind,line){
   return enabled&&Object.prototype.hasOwnProperty.call(groups,kind)&&admitted(line)?phrase(kind,line):null;
  }
  function resolve(kind,line,originalWordAllows){
   if(!enabled||!Object.prototype.hasOwnProperty.call(groups,kind)||!admitted(line))return null;
   const p=matchPhrase(kind,line);if(p)return {source:'phrase',decision:p.decision};
   // Existing open catalog has strict priority, including complete-term or
   // other abstention. Do not allow a new lookup to reinterpret its result.
   if(originalWordAllows!==true)return null;
   const w=words.resolve(line);if(w)return {source:'word',decision:w};
   if(!words.allowsExtension(line))return null; // known complete original term
   const s=short(kind,line);return s?{source:'anchor',decision:s}:null;
  }
  return Object.freeze({short,resolve,matchPhrase,stats:()=>({phrases:data?.phrases?.length??0,anchors:anchors.size,words:words?.stats()??null})});
 }
 const runtime=create(catalog,typeof letterGeneralOfficeLexicon!=='undefined'?letterGeneralOfficeLexicon.create:null);
 return Object.freeze({create,short:runtime.short,resolve:runtime.resolve,matchPhrase:runtime.matchPhrase,stats:runtime.stats});
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterOriginalOfficeCompletion;
