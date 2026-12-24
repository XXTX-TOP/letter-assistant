// Pure, bounded dictionary lookups. The caller retains all editor/IME controls.
// Only one winner per exact committed prefix; no per-keystroke catalog scan.
const letterPhraseIndex=(()=>{
 const han=/[\u3400-\u9fff]/gu;
 const text=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u;
 const lineText=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const privateText=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/;
 const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
 const groupFor=Object.freeze({'函':'letter','请示':'request','报告':'report','通知':'notice','纪要':'minutes'});
 const roleOrder=Object.freeze({
  letter:['coordination','suggestion','problem','closing'],
  request:['request','problem','suggestion','coordination'],
  report:['report','problem','suggestion','coordination','closing'],
  notice:['notice','problem'],
  minutes:['minutes','coordination','suggestion','problem']
 });
 function create(legacy,kinds,compiled){
  const maps=Object.fromEntries(Object.keys(roleOrder).map(k=>[k,new Map()]));
  let longest=0,entries=0;
  function add(group,phrase,order,role,legacyRow,id){
   if(!own(maps,group)||typeof phrase!=='string'||phrase.length<3||phrase.length>32||!text.test(phrase))throw Error('Invalid phrase entry');
   const rank=legacyRow?-1:roleOrder[group].indexOf(role);
   if(rank<0&&!legacyRow)throw Error('Invalid phrase role');
   longest=Math.max(longest,phrase.length-1);
   for(let n=3;n<phrase.length;n++){
    const prefix=phrase.slice(0,n);
    // Preserve historical punctuation-complete "妥否，" as an existing
    // three-character prefix. New entries require three actual Han chars.
    if(!legacyRow&&(prefix.match(han)||[]).length<3)continue;
    const candidate={suffix:phrase.slice(n),rank,order,id};
    const map=maps[group],old=map.get(prefix);
    if(!old||rank<old.rank||rank===old.rank&&(order<old.order||order===old.order&&id<old.id))map.set(prefix,candidate);
   }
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
  }
  // Bounded by at most 31 lookups and a 120-character admitted line.
  const maxPrefix=Math.min(31,longest),prefixes=Object.values(maps).reduce((n,m)=>n+m.size,0);
  function find(kind,line){
   if(typeof kind!=='string'||!own(kinds,kind)||typeof line!=='string'||line.length>120||!lineText.test(line)||privateText.test(line))return null;
   const map=maps[kinds[kind]];
   if(!map)return null;
   for(let n=Math.min(line.length,maxPrefix);n>=3;n--){
    const result=map.get(line.slice(-n));if(result)return result.suffix;
   }
   return null;
  }
  return Object.freeze({find,stats:Object.freeze({entries,prefixes,maxPrefix})});
 }
 return Object.freeze({create});
})();
if(typeof module!=='undefined')module.exports=letterPhraseIndex;
