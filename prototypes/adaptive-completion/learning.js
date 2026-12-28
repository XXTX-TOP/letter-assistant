'use strict';
// Independent synthetic proof only. No production integration, no document text,
// DOM, storage, network, model, or OS input method access. Public IDs only.
const COUNT_MAX=31, MAX_IDS=1024, WAIT=2000, GRACE=5000, MAX_PENDING=8, MAX_JOURNAL=128;
const validId=x=>typeof x==='string'&&/^w[0-9]{4}$/.test(x);
function createLearning(publicIds){
 const valid=new Set(publicIds);
 if(valid.size!==publicIds.length||valid.size>MAX_IDS||[...valid].some(x=>!validId(x)))throw Error('invalid public registry');
 let enabled=false,counts=new Map(),journal=new Map(),pending=new Map(),serial=0;
 function clear(){counts.clear();pending.clear();journal.clear()}
 function setEnabled(value){if(typeof value!=='boolean')throw Error('boolean opt-in');if(enabled===value)return;enabled=value;pending.clear();journal.clear()}
 function load(raw){ // separate setting decides opt-in; never automatically enabled by loaded data
  if(enabled||typeof raw!=='string'||raw.length>24000)return false;
  try{
   const d=JSON.parse(raw);if(!d||Object.keys(d).sort().join(',')!=='counts,v'||d.v!==1||!Array.isArray(d.counts)||d.counts.length>MAX_IDS)return false;
   const next=new Map();
   for(const pair of d.counts){
    if(!Array.isArray(pair)||pair.length!==2)return false;
    const [id,n]=pair;if(!valid.has(id)||next.has(id)||!Number.isInteger(n)||n<1||n>COUNT_MAX)return false;
    next.set(id,n);
   }
   counts=next;return true;
  }catch(_){return false}
 }
 // JSON deliberately has no doc ID, timestamps, field, kind, domain, input,
 // output text or raw key events. The allowlist is a shipped public registry.
 function serialize(){return JSON.stringify({v:1,counts:[...counts].sort(([a],[b])=>a.localeCompare(b))})}
 function begin({id,shownIds,explicit,source,now}){
  if(Number.isFinite(now))for(const [token,row] of pending)if(now>row.deadline+GRACE)pending.delete(token);
  if(!enabled||explicit!==true||source!=='public-dictionary'||!valid.has(id)||
     !Array.isArray(shownIds)||shownIds.length>5||new Set(shownIds).size!==shownIds.length||shownIds.some(x=>!valid.has(x))||!shownIds.includes(id)||!Number.isFinite(now)||now<0||pending.size>=MAX_PENDING)return null;
  const token=++serial;pending.set(token,{id,deadline:now+WAIT});return token;
 }
 function confirm(token,now,verifiedSurvivingInsertion){
  const p=pending.get(token);if(!p||!enabled||!Number.isFinite(now))return false;
  // No caller may claim early learning. Other edits, composing, switch, close,
  // historyUndo/delete are handled by the editor by cancelling this token.
  if(now<p.deadline)return false;
  pending.delete(token);if(now>p.deadline+GRACE||verifiedSurvivingInsertion!==true)return false;
  const old=counts.get(p.id)||0,delta=old<COUNT_MAX?1:0;
  if(delta)counts.set(p.id,old+1);
  journal.set(token,{id:p.id,delta});
  if(journal.size>MAX_JOURNAL)journal.delete(journal.keys().next().value);
  return true;
 }
 function retract(token){ // known exact undo/deletion of this accepted insertion only
  if(pending.delete(token))return true;
  const row=journal.get(token);if(!row)return false;
  journal.delete(token);if(row.delta){const n=(counts.get(row.id)||0)-row.delta;if(n>0)counts.set(row.id,n);else counts.delete(row.id)}
  return true;
 }
 function cancelPending(){pending.clear()}
 function bucket(id){const n=(enabled&&valid.has(id)?counts.get(id)||0:0);return Math.min(3,Math.floor(Math.log2(n+1)))}
 // Remains downstream of original privacy/admission, candidate construction,
 // and authoritative contextual tier. No new candidates can ever be introduced.
 function rank(rows){
  if(!Array.isArray(rows)||rows.length>5||rows.some(r=>!Number.isSafeInteger(r.tier)))throw Error('candidate contract');
  if(!enabled||rows.some(r=>!valid.has(r.id)))return rows.slice();
  return rows.map((r,i)=>({r,i})).sort((a,b)=>b.r.tier-a.r.tier||bucket(b.r.id)-bucket(a.r.id)||a.i-b.i).map(x=>x.r);
 }
 return Object.freeze({setEnabled,begin,confirm,retract,cancelPending,rank,load,serialize,clear});
}
// Deterministic bounded public-domain-term segmentation. This is an adapter
// returning public hint IDs, not a general Chinese tokenizer. Longest public
// token at each position wins. Mixed/marked private line is rejected entirely.
function createContext(publicTerms){
 const trie=Object.create(null),privateLine=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|账户|密码|密钥|金额|单价|银行卡|合同编号|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
 const safe=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const registry=new Set();
 for(const {id,term,domain} of publicTerms){
  if(!/^h[0-9]{3}$/.test(id)||!/^[\u3400-\u9fff]{2,8}$/.test(term)||typeof domain!=='string'||!/^[a-z]{2,16}$/.test(domain)||privateLine.test(term)||registry.has(id))throw Error('public term');
  registry.add(id);
  let n=trie;for(const c of term)n=n[c]??=(Object.create(null));
  if(n.value)throw Error('duplicate term');n.value={id,domain};
 }
 function hints(line){
  if(typeof line!=='string'||line.length>120||!safe.test(line)||privateLine.test(line))return {ids:[],domains:[],blocked:true};
  const hits=[],domains=new Set();
  for(let i=0;i<line.length&&hits.length<12;){
   let node=trie,last=null,end=i;
   for(let j=i;j<Math.min(line.length,i+8);j++){
    node=node[line[j]];if(!node)break;
    if(node.value){last=node.value;end=j+1}
   }
   if(last){if(!hits.includes(last.id))hits.push(last.id);domains.add(last.domain);i=end}
   else i++;
  }
  return {ids:hits,domains:[...domains],blocked:false,ambiguous:domains.size>1};
 }
 return Object.freeze({hints});
}
module.exports={createLearning,createContext,WAIT,COUNT_MAX};
