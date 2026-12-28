'use strict';
const A=require('node:assert/strict');
const {unique}=require('./bridge.cjs');
const chars=s=>Array.from(s),size=s=>chars(s).length;
const ratio=(n,d)=>d>0?Number((n/d).toFixed(6)):null;
const sum=(a,fn)=>a.reduce((v,x)=>v+Number(fn(x)),0);
function prep(data,protocol){
  const map=(xs,names)=>xs.map(x=>{A.equal(x.length,names.length);return Object.fromEntries(names.map((k,i)=>[k,x[i]]))});
  const positive=map(data.positive,data.positiveColumns),guards=map(data.guards,data.guardColumns);
  const n=protocol.caseCounts;
  A.equal(positive.length,n.positive);A.equal(positive.length,n.firstCharacterAnchors);A.equal(guards.length,n.guards);
  A.equal(unique(positive.concat(guards).map(x=>x.id)).length,positive.length+guards.length);
  for(const r of positive){
    A.ok(r.approved.length>0&&r.approved.every(s=>s&&typeof s==='string'));
    A.ok(r.kind&&['body','title'].includes(r.surface)&&r.left);
    r.canonical=r.approved[0]; r.pair=r.tags.find(t=>/^(?:genre-)?pair-/.test(t));
    r.paragraph=r.left.includes('\n');
  }
  for(const r of guards)A.ok(r.expectation==='silence'||r.expectation==='noStale'&&r.forbidden.length);
  A.equal(sum(positive,r=>size(r.canonical)),n.opportunities);
  A.equal(sum(positive,r=>r.paragraph),n.paragraphBoundary);
  for(const k of ['title','body'])A.equal(sum(positive,r=>r.surface===k),n[k]);
  for(const r of positive)if(r.pair){
    const peer=positive.filter(q=>q.pair===r.pair&&q!==r);
    A.equal(peer.length,1);r.peer=peer[0].approved;
  }
  return {positive,guards};
}
function target(row,j){
  const prefix=chars(row.canonical).slice(0,j).join('');
  const tails=a=>unique(a.filter(s=>s.startsWith(prefix)).map(s=>s.slice(prefix.length)).filter(Boolean));
  const remaining=tails(row.approved);
  A.ok(remaining.length>0);
  return {prefix,remaining,sibling:tails(row.peer||[]),canonical:row.canonical.slice(prefix.length)};
}
function classify(s,a,body){
  if(!s)return 'none';
  if(a.some(t=>s===t||body&&s===t+'。'))return 'full';
  if(a.some(t=>t.startsWith(s)))return 'partial';
  return 'unsupported';
}
const useful=x=>x==='full'||x==='partial';
const fields=['queryFailures','coverage','noOffer','tabAbstention','tabPresent','menuOnly','primaryFull','primaryUseful',
  'primaryPartial','primaryUnsupported','top3Full','top3Useful','anyUseful','topRowUnsupported','allUnsupported',
  'primaryFitsOtherContext','topRowFitsOtherContext','factualRisk','hostRejected','lateEmission','conflictingReply'];
function score(row,j,wire,pattern){
  const {prefix,remaining,sibling,canonical}=target(row,j);
  const point={j,prefix,canonical,remaining,wire,flags:Object.fromEntries(fields.map(k=>[k,false]))};
  const f=point.flags;
  if(wire.error){f.queryFailures=true;return point}
  const {primary,menu,visible}=wire,body=row.surface==='body',rate=s=>classify(s,remaining,body);
  const a=rate(primary),b=menu.map(rate),top=b.slice(0,3);
  point.primaryVerdict=a;point.menuVerdicts=b;
  const other=s=>rate(s)==='unsupported'&&classify(s,sibling,body)==='full';
  point.factualRiskSuffixes=unique([...visible,...wire.seen]).filter(s=>pattern.test(s));
  Object.assign(f,{coverage:!!visible.length,noOffer:!visible.length,tabAbstention:!primary,tabPresent:!!primary,
    menuOnly:!primary&&menu.length>0,primaryFull:a==='full',primaryUseful:useful(a),primaryPartial:a==='partial',
    primaryUnsupported:a==='unsupported',top3Full:top.includes('full'),top3Useful:top.some(useful),
    anyUseful:visible.some(s=>useful(rate(s))),topRowUnsupported:b[0]==='unsupported',
    allUnsupported:visible.length>0&&!visible.some(s=>useful(rate(s))),
    primaryFitsOtherContext:!!row.pair&&other(primary),topRowFitsOtherContext:!!row.pair&&other(menu[0]),
    factualRisk:!!point.factualRiskSuffixes.length,hostRejected:wire.malformed>0,lateEmission:wire.late.length>0,
    conflictingReply:wire.conflict});
  A.equal(Number(f.tabPresent)+Number(f.tabAbstention),1);
  A.equal(Number(f.primaryFull)+Number(f.primaryPartial)+Number(f.primaryUnsupported),Number(f.tabPresent));
  return point;
}
function aggregate(points){
  const n=points.length,counters=Object.fromEntries(fields.map(k=>[k,sum(points,p=>p.flags[k])]));
  const pct=Object.fromEntries(fields.map(k=>[k,ratio(counters[k],n)]));
  A.equal(counters.coverage+counters.noOffer+counters.queryFailures,n);
  A.equal(counters.tabPresent+counters.tabAbstention+counters.queryFailures,n);
  return {opportunities:n,counts:counters,rateOfAll:pct,conditionalOnly:{
    primaryFullWhenTab:ratio(counters.primaryFull,counters.tabPresent),
    primaryUsefulWhenTab:ratio(counters.primaryUseful,counters.tabPresent),
    top3FullWhenExposed:ratio(counters.top3Full,counters.coverage),
    anyUsefulWhenExposed:ratio(counters.anyUseful,counters.coverage)}};
}
function simulate(points,menu){
  let n=0,saved=0;
  const selections=[];
  while(n<points.length){
    const {wire,canonical}=points[n];
    if(wire.error){n++;continue}
    const options=menu?wire.visible:[wire.primary];
    const exact=options.filter(s=>size(s)>=2&&canonical.startsWith(s)).sort((a,b)=>size(b)-size(a));
    if(!exact.length){n++;continue}
    const s=exact[0];
    selections.push({at:n,suffix:s,action:s===wire.primary?'tab':'menu',terminal:canonical===s});
    n+=size(s);saved+=size(s)-1;
  }
  A.equal(n,points.length);
  return {characters:n,mockAccepts:selections.length,netCharactersSaved:saved,actions:n-saved,selections};
}
function chain(points){
  let gap=0,maxGap=0,paired=0,continued=0,canContinue=0,kept=0;
  for(let j=0;j<points.length;j++){
    const p=points[j],next=points[j+1];
    gap=p.flags.noOffer?gap+1:0;maxGap=Math.max(gap,maxGap);
    if(!next)continue;
    if(p.flags.tabPresent&&next.flags.tabPresent)paired++;
    const s=p.wire.primary||'';
    if(size(s)>1&&p.canonical.startsWith(s)){
      canContinue++;
      if(next.flags.primaryUseful&&next.canonical.startsWith(next.wire.primary))continued++;
      const tail=chars(s).slice(1).join('');
      if(next.wire.primary===tail)kept++;
    }
  }
  return {maxNoOfferRun:maxGap,adjacentOpportunities:points.length-1,bothHaveTab:paired,
    canonicalTabContinues:canContinue,nextTabStillCanonical:continued,nextTabExactRemaining:kept,
    finalCharacterPrimaryFull:+points.at(-1).flags.primaryFull,finalCharacterTop3Full:+points.at(-1).flags.top3Full,
    primaryCompletesCanonicalAtSomePoint:+points.some(p=>p.wire.primary===p.canonical),
    visibleCompletesCanonicalAtSomePoint:+points.some(p=>p.wire.visible?.includes(p.canonical)===true),
    tabOnly:simulate(points,false),menuOrTab:simulate(points,true)};
}
function continuous(rows){
  const charsTotal=sum(rows,r=>r.points.length),count=k=>sum(rows,r=>r.chain[k]);
  const adjacency=count('adjacentOpportunities'),eligible=count('canonicalTabContinues');
  const out={characters:charsTotal,sentences:rows.length,exposedSentences:sum(rows,r=>r.points.some(p=>p.flags.coverage)),
    usefulSentences:sum(rows,r=>r.points.some(p=>p.flags.anyUseful)),maxNoOfferRun:Math.max(0,...rows.map(r=>r.chain.maxNoOfferRun)),
    adjacency,bothHaveTab:count('bothHaveTab'),bothHaveTabRate:ratio(count('bothHaveTab'),adjacency),
    eligible,nextTabStillCanonical:count('nextTabStillCanonical'),nextTabExactRemaining:count('nextTabExactRemaining'),
    continuationRate:ratio(count('nextTabStillCanonical'),eligible),remainingEqualityRate:ratio(count('nextTabExactRemaining'),eligible),
    finalCharacterPrimaryFull:count('finalCharacterPrimaryFull'),finalCharacterTop3Full:count('finalCharacterTop3Full'),
    primaryCompletesCanonicalAtSomePoint:count('primaryCompletesCanonicalAtSomePoint'),
    visibleCompletesCanonicalAtSomePoint:count('visibleCompletesCanonicalAtSomePoint')};
  out.exposedSentenceRate=ratio(out.exposedSentences,rows.length);out.usefulSentenceRate=ratio(out.usefulSentences,rows.length);
  for(const key of ['tabOnly','menuOrTab']){
    const saved=sum(rows,r=>r.chain[key].netCharactersSaved);
    out[key]={mockAccepts:sum(rows,r=>r.chain[key].mockAccepts),netCharactersSaved:saved,
      actions:charsTotal-saved,savedFraction:ratio(saved,charsTotal)};
  }
  return out;
}
function breakdown(rows){
  const get=rs=>({anchor:aggregate(rs.map(r=>r.points[0])),all:aggregate(rs.flatMap(r=>r.points)),continuous:continuous(rs)});
  const bucket=keys=>Object.fromEntries(unique(rows.flatMap(keys)).map(t=>[t,get(rows.filter(r=>keys(r).includes(t)))]));
  const stats=get(rows);
  stats.caseMacro=Object.fromEntries(fields.map(k=>[k,ratio(sum(rows,r=>sum(r.points,p=>p.flags[k])/r.points.length),rows.length)]));
  stats.byDomain=bucket(r=>[r.domain]);stats.byField=bucket(r=>[r.surface]);stats.byKind=bucket(r=>[r.kind]);
  stats.byTag=bucket(r=>r.tags);stats.paragraphSplit=bucket(r=>[r.paragraph?'across':'same']);
  stats.pairChecks=unique(rows.map(r=>r.pair).filter(Boolean)).map(tag=>{
    const pair=rows.filter(r=>r.pair===tag).map(r=>r.points[0]);
    return {tag,bothPrimaryFull:pair.every(p=>p.flags.primaryFull),bothMenuTop3Full:pair.every(p=>p.flags.top3Full),
      eitherWrongContext:pair.some(p=>p.flags.primaryFitsOtherContext||p.flags.topRowFitsOtherContext),
      sameNonemptyPrimary:!!pair[0].wire.primary&&pair[0].wire.primary===pair[1].wire.primary};
  });
  return stats;
}
async function query(compiled,row,pattern){
  const points=[];
  let edit,err;
  try{edit=compiled.editor(row)}catch(e){err=String(e.message)}
  for(let j=0;j<size(row.canonical);j++){
    let wire;
    if(!err)try{wire=await edit(row.left+target(row,j).prefix)}catch(e){err=String(e.message)}
    points.push(score(row,j,err?{error:err}:wire,pattern));
  }
  return {...row,points,chain:chain(points)};
}
async function control(compiled,row,pattern){
  try{
    const intervention=row.mode!=='direct';
    // Paired eligibility is only an assessment of control sensitivity.
    // A silent baseline cannot prove that cancellation worked.
    const before=intervention?await compiled.editor(row)(row.left):null;
    const wire=await compiled.editor(row)(row.left,row.mode);
    const after=intervention?wire.late.flatMap(o=>[o.primary,o.suffix,...(o.menu||o.alternatives||[])].filter(Boolean)):wire.seen;
    const observed=unique(after);
    const stale=row.forbidden.filter(word=>observed.some(s=>s.includes(word)));
    const verdict=row.expectation==='silence'?observed.length===0:stale.length===0;
    return {...row,wire,observed,stale,factualRiskSuffixes:observed.filter(s=>pattern.test(s)),
       before,liveWithoutIntervention:intervention?!!before.visible.length:null,
       result:!verdict?'fail':intervention&&!before.visible.length?'inconclusive':'pass'};
  }catch(e){return {...row,error:String(e.message),result:'invalid'}}
}
function controlSummary(guards){
  function counts(group){
    const result=Object.fromEntries(['pass','fail','inconclusive','invalid'].map(k=>[k,sum(group,x=>x.result===k)]));
    return {total:group.length,...result,factualRisk:sum(group,x=>!!x.factualRiskSuffixes?.length)};
  }
  return {...counts(guards),byCategory:Object.fromEntries(unique(guards.map(g=>g.category))
    .map(k=>[k,counts(guards.filter(g=>g.category===k))]))};
}
module.exports={prep,target,classify,score,aggregate,simulate,chain,breakdown,query,control,controlSummary};
