// Offline structural check for the "补全追踪" part of a synthetic diagnostic
// export. This file never opens an application or trusts/prints arbitrary labels.
// An intact receipt is NOT proof that the operator ran genuine model weights.
'use strict';
const {strict:assert}=require('node:assert');
const predictionSource=36;
const vocab=new Set(['INPUT','REQUEST','CONTEXT','ROUTE','WAIT','BRIDGE','NATIVE','SCHEDULE','FIRST_READY','PREDICT_END','PREDICT_TRY','PREDICT_SENT',
 'PREP','INFER','TOKEN','HAN','GENERATE','RANK','FILTER','CACHE','CANCEL','STALE',
 'OFFER','SHOWN','ACCEPT','UNDO','REJECT','START','LOAD','TIMEOUT','FAULT','FALLBACK'].map(k=>'CP_'+k));
const rowFields=new Set(['time','mono','id','doc','trace','parent','code','ms','repeat','values']);
const integer=(x,max)=>Number.isSafeInteger(x)&&x>=0&&x<=max;
function safe(e){
 if(!e||typeof e!=='object'||!vocab.has(e.code)||!Object.keys(e).every(k=>rowFields.has(k))||
    !integer(e.trace,0xffffffffffff)||!e.trace||!integer(e.doc,Number.MAX_SAFE_INTEGER)||
    !integer(e.id,Number.MAX_SAFE_INTEGER)||e.parent!==0||e.repeat!==1||
    ![e.time,e.mono,e.ms].every(k=>Number.isFinite(k)&&k>=0)||e.ms>600000)return false;
 const v=e.values;
 return !!v&&typeof v==='object'&&Object.keys(v).every(k=>['surface','source','reason','count'].includes(k))&&
    integer(v.surface,6)&&(integer(v.source,12)||v.source===predictionSource)&&integer(v.reason,42)&&
    (v.count===undefined||integer(v.count,65535));
}
function complete(chain){
 if(chain.some(e=>e.values.source===predictionSource||e.code==='CP_FIRST_READY'||e.code==='CP_PREDICT_END'))return null;
 const first=chain[0];
 if(first.code!=='CP_INPUT'||chain.some((e,i)=>e.doc!==first.doc||e.values.surface!==first.values.surface||
    (i>0&&e.id<=chain[i-1].id)||['CP_CANCEL','CP_STALE','CP_FILTER','CP_TIMEOUT','CP_FAULT','CP_FALLBACK'].includes(e.code)))return null;
 // A bridge transfer and an actual model receipt have different origins.
 const stages=['CP_INPUT','CP_REQUEST','CP_CONTEXT','CP_ROUTE','CP_WAIT','CP_BRIDGE','CP_ROUTE',
    'CP_NATIVE','CP_SCHEDULE','CP_PREP','CP_CACHE','CP_TOKEN','CP_INFER','CP_GENERATE','CP_SHOWN'];
 let cursor=0;
 const ordered=[];
 for(const name of stages){
  while(cursor<chain.length&&chain[cursor].code!==name)cursor++;
  if(cursor>=chain.length)return null;
  ordered.push(chain[cursor++]);
 }
 const model=ordered[6].values.source;
 if(![9,10,11].includes(model)||ordered.slice(3,6).some(e=>e.values.source!==8)||
    chain.slice(chain.indexOf(ordered[6])).some(e=>e.values.source!==model))return null;
 for(const name of new Set([...stages,'CP_HAN','CP_ACCEPT','CP_REJECT','CP_UNDO','CP_OFFER'])){
  if(chain.filter(e=>e.code===name).length>(name==='CP_CONTEXT'||name==='CP_ROUTE'?2:1))return null;
 }
 const find=name=>chain.find(e=>e.code===name);
 const token=find('CP_TOKEN'),infer=find('CP_INFER'),han=find('CP_HAN'),shown=find('CP_SHOWN');
 if(token.ms>infer.ms||han&&(han.ms<token.ms||han.ms>infer.ms||han.id<token.id||han.id>infer.id))return null;
 if(find('CP_REQUEST').ms>shown.ms||![19,20].includes(find('CP_CACHE').values.reason))return null;
 const offer=find('CP_OFFER'),take=find('CP_ACCEPT'),reject=find('CP_REJECT'),undo=find('CP_UNDO');
 if(first.values.surface===1&&(!offer||offer.id>=shown.id))return null;
 if(take&&reject||take&&take.id<=shown.id||reject&&reject.id<=shown.id||undo&&(!take||take.id>=undo.id))return null;
 return {model,han:!!han,taken:!!take,undone:!!undo,rejected:!!reject,
  tokenMs:token.ms,hanMs:han?.ms??null,inferMs:infer.ms,showMs:shown.ms};
}
// Count direct generation apart from historical chooser/compose receipts.
// A verified paint and both ordered worker phases are necessary for this
// sample. Cancellation, no result or hidden-only results remain uncounted.
function generated(chain){
 const first=chain[0],route=chain.find(e=>e.code==='CP_ROUTE');
 if(![1,2,3].includes(first.values.surface)||first.code!=='CP_INPUT'||!route)return null;
 const local=new Set(['CP_INPUT','CP_CONTEXT','CP_REQUEST','CP_ROUTE','CP_GENERATE','CP_OFFER','CP_SHOWN',
  'CP_ACCEPT','CP_UNDO','CP_REJECT']);
 const model=new Set(['CP_ROUTE','CP_CACHE','CP_FIRST_READY','CP_PREDICT_END','CP_SHOWN','CP_ACCEPT','CP_UNDO','CP_REJECT','CP_PREDICT_TRY','CP_PREDICT_SENT']);
 const seen=new Set();
 for(const [i,e] of chain.entries()){
  const m=e.values.source===predictionSource;
  const key=(m?'m':'l')+e.code;
  if(e.doc!==first.doc||e.values.surface!==first.values.surface||i&&chain[i-1].id>=e.id||
     !(m?model:local).has(e.code)||seen.has(key)||!m&&e.values.source>6)return null;
  seen.add(key);
 }
 const get=(code,direct=true)=>chain.find(e=>e.code===code&&(e.values.source===predictionSource)===direct);
 const request=get('CP_REQUEST',false),context=get('CP_CONTEXT',false);
 const cache=get('CP_CACHE'),initial=get('CP_FIRST_READY'),end=get('CP_PREDICT_END'),shown=get('CP_SHOWN');
 const tryEvent=get('CP_PREDICT_TRY'),sent=get('CP_PREDICT_SENT');
 if(!tryEvent||!sent||route.id>=tryEvent.id||tryEvent.id>=sent.id||!cache||sent.id>=cache.id)return null;
 if(!request||!context||!initial||!end||!shown||![27,28].includes(cache.values.reason)||
    request.id>=context.id||context.id>=route.id||route.id>=cache.id||cache.id>=initial.id||
    initial.id>=end.id||initial.ms>end.ms||initial.id>=shown.id||end.ms>10000)return null;
 if(get('CP_ROUTE')&&get('CP_ROUTE',false))return null;
 const take=get('CP_ACCEPT'),reject=get('CP_REJECT'),undo=get('CP_UNDO'),other=get('CP_ACCEPT',false);
 if(take&&other||take&&reject||take&&take.id<=shown.id||reject&&reject.id<=shown.id||
    undo&&(!take||undo.id<=take.id))return null;
 return {firstReadyMs:initial.ms,workerMs:end.ms,showMs:shown.ms,reused:cache.values.reason===27,
    taken:!!take,undone:!!undo,rejected:!!reject};
}
// Denominators are the retained, sampled editor events only. Do not infer
// model quality from these metadata-only counters or from complete traces alone.
function coverage(traces){
 const result={nativeInputs:0,prepared:0,sent:0,first:0,ended:0,shown:0,accepted:0,undone:0,
  endedWithoutPaint:0,cancelled:0,timeout:0,unavailable:0,writeFailed:0,unconfirmed:0,invalid:0};
 const outcomes={CP_PREDICT_END:'ended',CP_CANCEL:'cancelled',CP_TIMEOUT:'timeout',
    CP_FILTER:'unavailable',CP_FAULT:'writeFailed'};
 for(const chain of traces.values()){
  const first=chain[0];
  if(![1,2,3].includes(first.values.surface))continue;
  if(first.code!=='CP_INPUT'||chain.some((e,i)=>e.doc!==first.doc||e.values.surface!==first.values.surface||
       i&&(e.id<=chain[i-1].id||e.code==='CP_INPUT'))){result.invalid++;continue}
  result.nativeInputs++;
  const events=chain.filter(e=>e.values.source===predictionSource);
  if(!events.length)continue;
  const order=events.map(e=>e.code),index=name=>order.indexOf(name);
  const initial=index('CP_FIRST_READY'),end=index('CP_PREDICT_END'),seen=index('CP_SHOWN');
  const start=index('CP_PREDICT_TRY'),sent=index('CP_PREDICT_SENT'),accepted=index('CP_ACCEPT'),undo=index('CP_UNDO');
  const outcomesSeen=order.filter(key=>Object.hasOwn(outcomes,key));
  if(start<0||new Set(order).size!==order.length||outcomesSeen.length>1||sent>=0&&sent<start||
    initial>=0&&(sent<0||initial<sent)||end>=0&&(sent<0||end<sent||initial>end)||
    seen>=0&&(sent<0||seen<sent||!(initial>=0&&initial<seen||end>=0&&end<seen))||
    accepted>=0&&(seen<0||accepted<seen)||undo>=0&&(accepted<0||undo<accepted)){
   result.invalid++;continue;
  }
  result.prepared++;
  if(sent>=0)result.sent++;
  if(initial>=0)result.first++;
  if(seen>=0)result.shown++;
  else if(end>=0)result.endedWithoutPaint++;
  if(accepted>=0)result.accepted++;
  if(undo>=0)result.undone++;
  result[outcomes[outcomesSeen[0]]||'unconfirmed']++;
 }
 return result;
}
function audit(report){
 assert(report?.schema===1&&Array.isArray(report.proof)&&report.proof.length<=64*24);
 const traces=new Map();
 for(const e of report.proof){
  assert(safe(e));
  const chain=traces.get(e.trace)||[];assert(chain.length<24);chain.push(e);traces.set(e.trace,chain);
 }
 assert(traces.size<=64);
 const verified=Array.from(traces.values()).map(complete).filter(Boolean);
 const direct=Array.from(traces.values()).map(generated).filter(Boolean);
 const sample=(key)=>{const v=direct.map(r=>r[key]).sort((a,b)=>a-b);
  return [.5,.95,.99].map(p=>v.length?v[Math.ceil(p*v.length)-1]:null)};
 const percentile=(name,p)=>{
  const values=verified.map(v=>v[name]).filter(Number.isFinite).sort((a,b)=>a-b);
  return values.length?values[Math.ceil(values.length*p)-1]:null;
 };
 const times={};
 for(const name of ['tokenMs','hanMs','inferMs','showMs'])
  times[name]=[.50,.95,.99].map(p=>percentile(name,p));
 const count=key=>verified.filter(v=>v[key]).length;
 return {structuralOnly:true,traces:traces.size,completeModelReceipts:verified.length,
  direct:{sampled:coverage(traces),complete:direct.length,cacheReuse:direct.filter(x=>x.reused).length,accepted:direct.filter(x=>x.taken).length,
   rejected:direct.filter(x=>x.rejected).length,undone:direct.filter(x=>x.undone).length,
   sampleP50P95P99:{firstReadyMs:sample('firstReadyMs'),workerMs:sample('workerMs'),showMs:sample('showMs')}},
  firstHan:count('han'),accepted:count('taken'),undone:count('undone'),rejected:count('rejected'),
  routes:[9,10,11].map(m=>verified.filter(v=>v.model===m).length),sampleP50P95P99:times};
}
async function consume(){
 if(!['--stdin','--stdin-han','--stdin-direct'].includes(process.argv[2])||process.argv.length!==3)
  throw Error('expected --stdin');
 let size=0;const chunks=[];
 for await(const chunk of process.stdin){
  if((size+=chunk.length)>2*1024*1024)throw Error('bounded input');
  chunks.push(chunk);
 }
 const result=audit(JSON.parse(Buffer.concat(chunks).toString('utf8')));
 console.log(JSON.stringify(result));
 if(process.argv[2]==='--stdin-direct'?!result.direct.complete:
    !result.completeModelReceipts||process.argv[2]==='--stdin-han'&&!result.firstHan)process.exitCode=1;
}
module.exports={audit};
if(require.main===module)consume().catch(()=>{
 // Never print malformed input, a caller-supplied path, or parser diagnostics.
 console.error('需要通过标准输入提供符合上限的合成诊断包。未核实任何真实模型。');process.exitCode=2;
});
