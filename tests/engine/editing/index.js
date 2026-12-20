// Synthetic local and dispersed edits. Offsets are UTF-16 units, never physical coordinates.
// The small edit always occurs inside one paragraph and preserves its line delimiter.
(()=>{
'use strict';
const [engine,size,mode]=Array.from(params), n=Number(size)*24;
const rows=Array.from({length:n},(_,i)=>'第'+i+'项 现场 A4，偏差 ±1㎜。𠮷字复查。\n');
const original=rows.join(''), reference=rows.slice();
function check(ok){if(!ok)throw Error('Mismatch '+engine+' '+size+' '+mode)}
function offsets(){
 const starts=new Uint32Array(n+1);
 for(let i=0;i<n;i++)starts[i+1]=starts[i]+rows[i].length;
 return {begin:i=>starts[i],shift(i,d){for(let j=i+1;j<=n;j++)starts[j]+=d}};
}
function fenwick(){
 const sums=new Uint32Array(n+1);
 function shift(i,d){for(let j=i+1;j<=n;j+=j&-j)sums[j]+=d}
 for(let i=0;i<n;i++)shift(i,rows[i].length);
 return {begin(i){let r=0;for(;i;i-=i&-i)r+=sums[i];return r},shift};
}
// One immutable string per paragraph. A change to the paragraph updates its length index.
function indexed(make){
 const index=make(), a=rows.slice();
 return {replace(i,s){index.shift(i,s.length-a[i].length);a[i]=s;return index.begin(i+1)},
  read:()=>a.join('')};
}
// Immutable binary rope with structural sharing. Each leaf contains one paragraph.
function rope(){
 const pair=(l,r)=>({l,r,length:l.length+r.length});
 function build(i,j){const m=(i+j)>>1;return j-i===1?rows[i]:pair(build(i,m),build(m,j))}
 function change(node,i,j,k,s){
  if(j-i===1)return s;
  const m=(i+j)>>1;
  return k<m?pair(change(node.l,i,m,k,s),node.r):pair(node.l,change(node.r,m,j,k,s));
 }
 function pos(node,i,j,k){
  if(j===k)return node.length;
  const m=(i+j)>>1;
  return k<=m?pos(node.l,i,m,k):node.l.length+pos(node.r,m,j,k);
 }
 function join(node){return typeof node==='string'?node:join(node.l)+join(node.r)}
 let root=build(0,n);
 return {replace(i,s){root=change(root,0,n,i,s);return pos(root,0,n,i+1)},read:()=>join(root)};
}
function flat(){
 const index=fenwick();let text=original;
 return {replace(i,s){
  const a=index.begin(i),b=index.begin(i+1);
  text=text.slice(0,a)+s+text.slice(b);
  index.shift(i,s.length-(b-a));return a+s.length;
 },read:()=>text};
}
// Linear piece table referencing immutable buffers. A replacement never references discarded edits.
function pieces(){
 const index=fenwick(), spans=[{text:original,a:0,b:original.length}];
 function split(at){
  for(let i=0;i<spans.length;i++){
   const p=spans[i];
   if(!at)return i;
   if(at<p.b-p.a){
    spans.splice(i+1,0,{text:p.text,a:p.a+at,b:p.b});
    p.b=p.a+at;return i+1;
   }
   at-=p.b-p.a;
  }
  check(at===0);return spans.length;
 }
 return {replace(i,s){
  const a=index.begin(i),b=index.begin(i+1),l=split(a),r=split(b);
  spans.splice(l,r-l,{text:s,a:0,b:s.length});
  index.shift(i,s.length-(b-a));return a+s.length;
 },read:()=>spans.map(p=>p.text.slice(p.a,p.b)).join('')};
}
function gap(){
 const index=fenwick(), buf=new Uint16Array(original.length+4096);
 for(let j=0;j<original.length;j++)buf[j]=original.charCodeAt(j);
 let lo=original.length,hi=buf.length;
 function text(a,b){
  let s='';
  for(let j=a;j<b;j+=4096)s+=String.fromCharCode(...buf.subarray(j,Math.min(j+4096,b)));
  return s;
 }
 return {replace(i,s){
  const a=index.begin(i),b=index.begin(i+1);
  if(a<lo)buf.copyWithin(hi-(lo-a),a,lo);
  if(a>lo)buf.copyWithin(lo,hi,hi+(a-lo));
  hi+=b-lo;lo=a;
  check(hi-lo>=s.length);
  for(let j=0;j<s.length;j++)buf[lo++]=s.charCodeAt(j);
  index.shift(i,s.length-(b-a));return lo;
 },read:()=>text(0,lo)+text(hi,buf.length)};
}
const factories={flat,gap,pieces,rope,offsets:()=>indexed(offsets),fenwick:()=>indexed(fenwick)};
const t=tick(), doc=factories[engine](), initUs=tick()-t;
const timings=[],snapshots=[],empty=[];
for(let i=0;i<120;i++){const stamp=tick();empty.push(tick()-stamp)}
let seed=128,verified=0;
for(let j=0;j<152;j++){
 seed=(Math.imul(seed,1664525)+1013904223)>>>0;
 const i=mode==='local'?n-2:seed%n;
 const s=rows[i].slice(0,-2)+(j%2?'完毕':'未')+'。\n';
 const start=tick(),end=doc.replace(i,s),stop=tick();
 reference[i]=s;
 let correct=0;
 for(let k=0;k<=i;k++)correct+=reference[k].length;
 check(end===correct);
 if(j>=32)timings.push(stop-start);
 // Force the full string to be consumed at regular draft boundaries.
 if(j%4===3){
  const expected=reference.join('');
  const before=tick(),ok=doc.read()===expected,after=tick();
  check(ok);verified++;
  if(j>=32)snapshots.push(after-before);
 }
}
function stats(a){
 a.sort((x,y)=>x-y);
 const p=q=>+(a[Math.ceil(q*a.length)-1]).toFixed(3);
 return {n:a.length,p50:p(.5),p95:p(.95),p99:p(.99)};
}
return JSON.stringify({engine,mode,payload:size,units:original.length,verified,initUs,
 clockPairUs:stats(empty),editUs:stats(timings),snapshotPlusCompareUs:stats(snapshots)});
})()
