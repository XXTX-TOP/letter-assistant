'use strict';
// Keep six visible synthetic rows and deliberately hold their image decoders.
// A source request returning does not mean the browser has finished decoding.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../src/document-center/view.js'),'utf8');
const turn=()=>new Promise(r=>setImmediate(r));
async function main(){
 let intersect,disconnected=false;
 const images=[],signals=[],visibilityListeners=new Set();
 const document={
  hidden:false,
  createElement(name){
   assert.equal(name,'img');
   const node={removeAttribute(k){delete this[k]},remove(){this.removed=true}};
   images.push(node);return node;
  },
  addEventListener(k,fn){assert.equal(k,'visibilitychange');visibilityListeners.add(fn)},
  removeEventListener(k,fn){assert.equal(k,'visibilitychange');visibilityListeners.delete(fn)}
 };
 class Observer {
  constructor(fn){intersect=fn}
  observe(){} unobserve(){} disconnect(){disconnected=true}
 }
 const ctx={document,AbortController,IntersectionObserver:Observer};
 vm.runInNewContext(source.replace('globalThis.mountLetterCenter =','globalThis.previews = previews; globalThis.mountLetterCenter ='),ctx);
 const queue=ctx.previews((row,signal)=>{signals.push(signal);return 'data:image/png;base64,AAAA'});
 const slots=Array.from({length:6},(_,i)=>({
  isConnected:true,firstElementChild:{hidden:false},querySelector(){return this.img},append(el){this.img=el},i
 }));
 for(const slot of slots)queue.watch(slot,{id:'draft-'+slot.i});
 const seen=(target,on=true)=>({target,isIntersecting:on,intersectionRatio:on?1:0});
 intersect(slots.map(slot=>seen(slot)));
 await turn();assert.equal(images.length,4,'limit must include active decoders');
 const stale=images[0].onload;
 intersect([seen(slots[0],false)]);
 await turn();assert.equal(images.length,5);
 assert.ok(signals[0].aborted);assert.equal(images[0].onload,null);assert.ok(!images[0].src);
 stale();assert.ok(!slots[0].img,'retired image was appended');
 images[1].onerror();await turn();
 assert.equal(images.length,6);assert.ok(!slots[1].img);
 images[2].onload();await turn();
 assert.equal(slots[2].img,images[2]);assert.ok(slots[2].firstElementChild.hidden);
 assert.equal(images[2].onload,null);assert.equal(images[2].onerror,null);
 queue.destroy();await turn();
 assert.ok(disconnected);assert.equal(visibilityListeners.size,0);
 assert.ok(signals.every(s=>s.aborted));
 assert.ok(images.every(im=>!im.onload&&!im.onerror&&!im.src));
 assert.ok(!slots[2].firstElementChild.hidden);
 const drawn=[];
 const local=ctx.previews(()=>{throw Error('unexpected image reader')},(row,signal)=>{
  const raster={width:250,height:360,remove(){this.removed=true},setAttribute(){}};
  drawn.push({signal,raster});
  return raster;
 });
 const one={isConnected:true,firstElementChild:{hidden:false},querySelector(){return null},append(e){this.cover=e}};
 local.watch(one,{id:'test'});intersect([seen(one)]);intersect([seen(one,false)]);
 await turn();assert.equal(drawn.length,0);
 intersect([seen(one)]);await turn();
 assert.equal(drawn.length,1);assert.equal(one.cover,drawn[0].raster);assert.ok(one.firstElementChild.hidden);
 intersect([seen(one,false)]);
 assert.ok(drawn[0].signal.aborted&&one.cover.removed);assert.equal(one.cover.width+one.cover.height,0);
 assert.equal(one.firstElementChild.hidden,false);
 intersect([seen(one)]);await turn();assert.equal(drawn.length,2);
 local.destroy();
 assert.equal(one.cover.width+one.cover.height,0);assert.equal(images.length,6);
 console.log('PASS thumbnail I/O and decoding share four slots; stale, failed and detached images release their source and callbacks');
}
main().catch(e=>{console.error(e);process.exitCode=1});
