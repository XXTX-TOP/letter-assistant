'use strict';
// Inspect the two in-memory inventories the existing test already takes.
// Only the constants in group(), integers and booleans may leave this module.
// Do not upload graph fragments, DOM attributes, property names or heap IDs.
const assert=require('node:assert/strict');
function tracePanel({snapshot:{meta},nodes,edges,strings}){
 const nf=meta.node_fields,ef=meta.edge_fields,w=nf.length,h=ef.length;
 const nt=nf.indexOf('type'),nn=nf.indexOf('name'),nc=nf.indexOf('edge_count');
 const et=ef.indexOf('type'),en=ef.indexOf('name_or_index'),to=ef.indexOf('to_node');
 assert.ok([nt,nn,nc,et,en,to].every(i=>i>=0)&&nodes.length%w===0&&edges.length%h===0);
 const count=nodes.length/w,first=new Uint32Array(count+1),edgeTypes=meta.edge_types[et],types=meta.node_types[nt];
 const type=i=>types[nodes[i*w+nt]],name=i=>strings[nodes[i*w+nn]]||'';
 const targets=new Set(),references=new Set(),excluded=new Uint8Array(edges.length/h);
 const possibleMarks=[],marks=new Map();
 const group=i=>{
  const t=type(i);
  if(t==='native'){
   const n=name(i).replace(/^Detached /,'');
   if(/^blink::(?:MouseEvent|PointerEvent|MouseWheelEvent|HitTestResult|EventHandler|EventDispatcher)/.test(n))return 'pointer';
   if(/^blink::(?:Performance|EventTiming|Responsiveness)/.test(n))return 'timing';
   if(/^blink::(?:Focus|Selection|FrameSelection)/.test(n))return 'focus';
   if(/^<section\b/i.test(n)&&n.includes('la-center'))return 'center';
   if(/^<button\b/i.test(n)&&n.includes('lc-resume'))return 'resume';
   return 'native';
  }
  if(t==='object'&&name(i)==='WeakRef')return 'weakRef';
  if(t==='object'&&name(i)==='system / Context')return 'scope';
  return ['closure','array','object','synthetic','hidden','code'].includes(t)?t:'other';
 };
 for(let i=0;i<count;i++){
  const end=first[i+1]=first[i]+nodes[i*w+nc]*h;
  if(group(i)==='center')targets.add(i);
  for(let e=first[i];e<end;e+=h){
   const k=edgeTypes[edges[e+et]],key=(k==='hidden'||k==='element')?'':strings[edges[e+en]]||'';
   const j=edges[e+to]/w;
   if(k==='property'&&key==='_markedElements')possibleMarks.push(e);
   if(k==='context'&&key==='retired'&&group(j)==='weakRef')references.add(j);
   if(k==='weak'||k==='shortcut'&&i!==0||k==='internal'&&/part of key|ephemeron/i.test(key)||
      /target/i.test(key)&&group(i)==='weakRef')excluded[e/h]=1;
  }
 }
 assert.equal(first[count],edges.length);
 // Playwright's injected locator can retain its last click target. Only
 // recognise a structured marker in this snapshot, never an arbitrary name.
 // The walks below exclude an edge in the graph, not in the tested page.
 for(const edge of possibleMarks){
  const obj=edges[edge+to]/w;
  let hasCall=false,set=-1;
  for(let e=first[obj];e<first[obj+1];e+=h){
   if(edgeTypes[edges[e+et]]!=='property')continue;
   const key=strings[edges[e+en]],v=edges[e+to]/w;
   if(key==='callId')hasCall=true;
   if(key==='elements'&&type(v)==='object'&&name(v)==='Set')set=v;
  }
  if(hasCall&&set>=0)marks.set(edge,set);
 }
 const wrappers=new Set();
 for(const i of references)for(let e=first[i];e<first[i+1];e+=h){
  const j=edges[e+to]/w;
  if(excluded[e/h]&&(/Element$/.test(name(j))||group(j)==='center'))wrappers.add(j);
 }
 // A shortest path is a clue only. A second walk asks whether *any* strong
 // route remains in this snapshot without pointer-related browser nodes.
 const seen=new Int32Array(count),queue=new Uint32Array(count);
 const onPath=new Map();
 function walk(skip,omitMark=false){
  seen.fill(-1);seen[0]=-2;queue[0]=0;
  let tail=1;
  for(let head=0;head<tail;head++){
   const i=queue[head];
   for(let e=first[i];e<first[i+1];e+=h){
    if(excluded[e/h]||(omitMark&&marks.has(e)))continue;
    const j=edges[e+to]/w;
    if(seen[j]!==-1||skip&&group(j)==='pointer')continue;
    if(!skip&&!omitMark&&marks.has(e))onPath.set(j,marks.get(e));
    seen[j]=i;queue[tail++]=j;
   }
  }
 }
 const tracked=[...new Set([...wrappers,...targets])].slice(0,4);
 if(!tracked.length)return {centers:0,wrappers:0,paths:[]};
 walk(false);
 const paths=tracked.map(j=>{
  const chain=[];
  if(seen[j]!==-1)for(let i=j;i>=0;i=seen[i])chain.push(i);
  chain.reverse();
  const groups=chain.map(group),mark=chain.findIndex(i=>onPath.has(i));
  const set=mark>=0&&chain[mark+1]===onPath.get(chain[mark]);
  const resume=set&&groups.slice(mark+2,mark+5).join('/')==='array/object/resume';
  let rootKind='other';
  for(const i of chain){
   if(type(i)!=='synthetic')break;
   if(name(i)==='(Global handles)')rootKind='global';
   if(name(i)==='(Traced handles)')rootKind='traced';
  }
  return {depth:groups.length,groups:groups.slice(-24),rootKind,
   viaPlaywrightMark:marks.size?mark>=0:null,targetSetConfirmed:mark>=0?set:null,
   resumeInTargetSet:set?resume:null};
 });
 walk(true);
 paths.forEach((p,i)=>{p.withoutPointer=seen[tracked[i]]!==-1});
 walk(false,true);
 paths.forEach((p,i)=>{p.withoutPlaywrightMark=seen[tracked[i]]!==-1});
 walk(true,true);
 paths.forEach((p,i)=>{p.withoutPointerAndMark=seen[tracked[i]]!==-1});
 return {centers:targets.size,wrappers:wrappers.size,paths};
}
function check(){
 const meta={node_fields:['type','name','edge_count'],node_types:[['synthetic','native','object','closure']],
  edge_fields:['type','name_or_index','to_node'],edge_types:[['internal','context','weak','property']]};
 const data={snapshot:{meta},nodes:[0,0,3,1,1,1,2,2,1,2,3,1,1,4,0,3,5,1],
  edges:[0,0,3,1,6,6,0,0,15,0,0,9,2,0,9,0,0,12,2,7,9],
  strings:['root','blink::MouseEventManager','WeakRef','HTMLElement','Detached <section class="la-center" aria-label="SECRET">','SECRET','retired','SECRET']};
 const fromMouse=tracePanel(data);
 assert.equal(fromMouse.wrappers,1);assert.equal(fromMouse.centers,1);
 assert.deepEqual(fromMouse.paths.map(p=>p.withoutPointer),[false,false]);
 assert.ok(fromMouse.paths[0].groups.includes('pointer'));
 data.edges[18]=3; // Independent closure retains the same wrapper.
 const alsoJS=tracePanel(data);
 assert.deepEqual(alsoJS.paths.map(p=>p.withoutPointer),[true,true]);
 assert.ok(!JSON.stringify([fromMouse,alsoJS]).includes('SECRET'));
 data.edges[18]=2;data.edges[9]=2;
 assert.ok(tracePanel(data).paths.every(p=>!p.depth));
 // Root -> agent -> marker -> Set -> table -> wrapper -> button -> panel.
 // A second, optional incoming edge must prevent a false attribution.
 const tagged={snapshot:{meta:{...meta,node_types:[meta.node_types[0].concat('array')]}},
  strings:['(Global handles)','SECRET','_markedElements','callId','elements','Set',
   'Detached <button class="lc-resume">','Detached <section class="la-center" title="SECRET">'],
  nodes:[0,0,2, 2,1,1, 2,1,2, 2,5,1, 4,1,1, 2,1,1, 1,6,1, 1,7,0, 2,1,0],
  edges:[0,1,3, 2,1,21, 3,2,6, 3,3,24, 3,4,9, 0,1,12, 0,1,15, 0,1,18, 0,1,21]};
 const markerPath=tracePanel(tagged).paths[0];
 assert.equal(markerPath.rootKind,'global');
 assert.ok(markerPath.viaPlaywrightMark&&markerPath.targetSetConfirmed&&markerPath.resumeInTargetSet);
 assert.ok(markerPath.withoutPointer&&!markerPath.withoutPlaywrightMark&&!markerPath.withoutPointerAndMark);
 assert.ok(!JSON.stringify(markerPath).includes('SECRET'));
 tagged.edges[3]=0;
 assert.ok(tracePanel(tagged).paths[0].withoutPointerAndMark);
 tagged.edges[3]=2;tagged.edges[10]=1; // Without callId, a coincidental property must not count.
 const other=tracePanel(tagged).paths[0];
 assert.ok(other.withoutPlaywrightMark&&other.viaPlaywrightMark===null);
}
module.exports={tracePanel,check};
