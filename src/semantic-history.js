// Experimental, local-only handoff for the optional BGE companion. No network,
// background reading, telemetry, or changes to the existing keyword search.
const semanticHistory=(()=>{
 const schema='letter-semantic-source-v1',resultSchema='letter-semantic-results-v1';
 const hash=/^[a-f0-9]{64}$/;
 function source(row,draft){
  if(!row||row.kind!=='工作联系函'||typeof row.id!=='string'||!hash.test(row.draft||'')||
   typeof draft?.body!=='string'||!draft.body.trim())throw Error('该函没有可用的正文快照。');
  const title=typeof row.title==='string'?row.title.trim():'';
  if(!title||title.length>300||draft.body.length>50000)throw Error('标题或正文超出实验版范围。');
  return {schema,id:row.id,digest:row.draft,title,body:draft.body};
 }
 function matches(payload,rows){
  if(payload?.schema!==resultSchema||payload.model!=='BAAI/bge-small-zh-v1.5@7999e1d3359715c523056ef9478215996d62a620'||
   !Array.isArray(payload.results)||payload.results.length>100)throw Error('不支持的语义检索结果。');
  const byId=new Map(rows.map(r=>[r.id,r])),seen=new Set(),hits=[];
  for(const hit of payload.results){
   if(typeof hit?.id!=='string'||!hash.test(hit.digest||'')||!Number.isFinite(hit.score)||Math.abs(hit.score)>1.00001||seen.has(hit.id))throw Error('检索结果格式错误。');
   seen.add(hit.id);const row=byId.get(hit.id);
   // A local result cannot open arbitrary paths or substitute document content.
   if(row?.kind==='工作联系函'&&row.draft===hit.digest)hits.push({row,score:hit.score});
  }
  return hits;
 }
 return {source,matches};
})();
if(typeof module!=='undefined')module.exports=semanticHistory;
