'use strict';
// Compare both independently calculated arms from the same trusted host.
const A=require('node:assert/strict');
function partition(rows,flag){
 const bins={neither:0,offOnly:0,onOnly:0,both:0};
 for(const [off,on] of rows){
   const a=off.flags[flag],b=on.flags[flag];
   A.ok(typeof a==='boolean'&&typeof b==='boolean');
   bins[a?(b?'both':'offOnly'):(b?'onOnly':'neither')]++;
 }
 return {n:rows.length,...bins,deltaPercentagePoints:Number((100*(bins.onOnly-bins.offOnly)/rows.length).toFixed(4))};
}
function pair(off,on){
 A.equal(off.meta.arm,'stable'); A.equal(on.meta.arm,'experiment');
 A.equal(off.meta.isolated.experiment,false);A.equal(on.meta.isolated.experiment,true);
 // Comparing two different commits does not identify the effect of the switch.
 for(const k of ['revision','tree','controlCommit','image','hashes','manifest','host','workflow','adapter'])
   A.deepEqual(off.meta[k],on.meta[k]);
 for(const k of ['revision','tree','controlCommit'])A.match(off.meta[k],/^[0-9a-f]{40}$/);
 A.equal(off.meta.isolated.embedded,on.meta.isolated.embedded);
 A.ok(off.instrumentValid&&on.instrumentValid);
 A.equal(off.results.length,52); A.equal(on.results.length,52);
 A.equal(off.controls.length,26); A.equal(on.controls.length,26);
 const all=[],anchor=[],transitions={};
 for(const [i,a] of off.results.entries()){
   const b=on.results[i];A.equal(a.id,b.id);A.equal(a.points.length,b.points.length);
   for(const [j,pt] of a.points.entries()){
     const other=b.points[j];A.equal(pt.j,j);A.equal(other.j,j);
     A.equal(pt.canonical,other.canonical);A.deepEqual(pt.remaining,other.remaining);
     all.push([pt,other]);if(!j)anchor.push([pt,other]);
   }
 }
 A.equal(all.length,103); A.equal(anchor.length,52);
 for(const [i,x] of off.controls.entries()){
   const y=on.controls[i];A.equal(x.id,y.id);
   for(const row of [x,y])A.ok(['pass','fail','inconclusive'].includes(row.result));
   const k=x.result+'->'+y.result;
   transitions[k]=(transitions[k]||0)+1;
 }
 const flags=['coverage','tabPresent','tabAbstention','noOffer','primaryFull','primaryPartial',
    'primaryUnsupported','top3Full','top3Useful','anyUseful','allUnsupported','primaryFitsOtherContext',
    'factualRisk','lateEmission','hostRejected','conflictingReply'];
 const split=rows=>Object.fromEntries(flags.map(k=>[k,partition(rows,k)]));
 const comparison={candidate:off.meta.revision,tree:off.meta.tree,anchor:split(anchor),all:split(all),
  controls:transitions,netCharactersSaved:{}};
 for(const k of ['tabOnly','menuOrTab']){
   const a=off.stats.continuous[k].netCharactersSaved,b=on.stats.continuous[k].netCharactersSaved;
   comparison.netCharactersSaved[k]={off:a,on:b,delta:b-a};
 }
 return comparison;
}
module.exports={partition,pair};
