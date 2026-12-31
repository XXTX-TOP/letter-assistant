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
   if(k==='context'&&key==='retired'&&group(j)==='weakRef')references.add(j);
   if(k==='weak'||k==='shortcut'&&i!==0||k==='internal'&&/part of key|ephemeron/i.test(key)||
      /target/i.test(key)&&group(i)==='weakRef')excluded[e/h]=1;
  }
 }
 assert.equal(first[count],edges.length);
 const wrappers=new Set();
 for(const i of references)for(let e=first[i];e<first[i+1];e+=h){
  const j=edges[e+to]/w;
  if(excluded[e/h]&&(/Element$/.test(name(j))||group(j)==='center'))wrappers.add(j);
 }
 // A shortest path is a clue only. A second walk asks whether *any* strong
 // route remains in this snapshot without pointer-related browser nodes.
 const seen=new Int32Array(count),queue=new Uint32Array(count);
 function walk(skip){
  seen.fill(-1);seen[0]=-2;queue[0]=0;
  let tail=1;
  for(let head=0;head<tail;head++){
   const i=queue[head];
   for(let e=first[i];e<first[i+1];e+=h){
    if(excluded[e/h])continue;
    const j=edges[e+to]/w;
    if(seen[j]!==-1||skip&&group(j)==='pointer')continue;
    seen[j]=i;queue[tail++]=j;
   }
  }
 }
 const tracked=[...new Set([...wrappers,...targets])].slice(0,4);
 if(!tracked.length)return {centers:0,wrappers:0,paths:[]};
 walk(false);
 const paths=tracked.map(j=>{
  const groups=[];
  if(seen[j]!==-1)for(let i=j;i>=0;i=seen[i])groups.push(group(i));
  return {depth:groups.length,groups:groups.slice(0,24).reverse()};
 });
 walk(true);
 paths.forEach((p,i)=>{p.withoutPointer=seen[tracked[i]]!==-1});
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
}
module.exports={tracePanel,check};
