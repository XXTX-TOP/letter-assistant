// Embedded in both the editor and its export worker. Synchronous callers
// keep using JS while the first asynchronous compilation is in flight.
const letterDocumentCore=(()=>{
 'use strict';
 const chunkBytes=131072,unitsPerBlock=65535;
 let pending,program,work;
 function instance(){
  const api=new WebAssembly.Instance(program).exports;
  if(api.capacity()!==80000||api.memory.buffer.byteLength!==262144||api.input()%4)throw Error('document core ABI');
  const words=new Uint16Array(api.memory.buffer,api.input(),api.capacity());
  const pairs=new Uint32Array(words.buffer,words.byteOffset,words.length/2);
  return {api,words,pairs,bytes:new Uint8Array(words.buffer,words.byteOffset,chunkBytes)};
 }
 async function load(){
  try{
   if(!globalThis.crypto?.subtle||typeof WebAssembly==='undefined')return;
   if(new Uint8Array(Uint16Array.of(1).buffer)[0]!==1)return;
   const bytes=from64('%%DOCUMENT_WASM%%');
   const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
   if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!=='%%DOCUMENT_DIGEST%%')return;
   const module=await WebAssembly.compile(bytes);
   if(WebAssembly.Module.imports(module).length)return;
   program=module;
  }catch(_){/* The offline JS readers and writers remain available. */}
 }
 function prepare(){return pending??=load()}
 function scratch(){
  if(!program){prepare();return}
  return work??=instance();
 }
 function discard(){work=program=null}
 function crc(data,seed){
  let context;
  try{
   context=scratch();
   if(!context)return;
   const {bytes,api}=context;
   for(let i=0;i<data.length;i+=chunkBytes){
    const block=data.subarray(i,i+chunkBytes);
    bytes.set(block);
    seed=api.update(seed,block.length);
   }
   return seed;
  }catch(_){discard()} // Caller retries the original state and entire view.
  finally{if(context)context.bytes.fill(0,0,Math.min(chunkBytes,data.length))}
 }
 // Copy UTF-16 directly. A UTF-8 round trip would destroy lone surrogates.
 // Never retain a view into scratch or dispatch a caller callback during use.
 function characters(text){
  let context;
  try{
   context=scratch();
   if(!context)return;
   const {words,pairs,api}=context;
   let count=0;
   for(let start=0;start<text.length;){
    let size=Math.min(text.length-start,unitsPerBlock);
    if(start+size<text.length){
     const last=text.charCodeAt(start+size-1);
     if(last>=0xd800&&last<=0xdbff)size--;
    }
    // Two raw code units per little-endian store. Never read beyond the
    // current chunk or carry an unpaired tail into the next one.
    let i=0;
    for(;i+1<size;i+=2)pairs[i>>>1]=text.charCodeAt(start+i)|(text.charCodeAt(start+i+1)<<16);
    if(i<size)words[i]=text.charCodeAt(start+i);
    count+=api.characters(size);
    start+=size;
   }
   return count;
  }catch(_){discard()}
  finally{if(context)context.words.fill(0,0,Math.min(unitsPerBlock,text.length))}
 }
 // One distinct instance per validated, lazy public index. Only the public
 // sorted terms are stored. Pass at most eight eligible Han units by value.
 async function dictionary(source){
  // Neither compilation finishing between two keystrokes nor an earlier
  // export should put an entire index copy on the next input callback.
  // Only validated public terms cross this asynchronous boundary.
  try{
   await prepare();
   if(!program)return;
   await new Promise(ready=>{
    if(typeof requestIdleCallback==='function')requestIdleCallback(ready);
    else setTimeout(ready,0);
   });
  }catch(_){return}
  if(!program)return;
  try{
   const {api,words}=instance();
   for(let i=0;i<source.length;i++){
    const word=source[i];
    for(let j=0;j<word.length;j++)words[i*8+j]=word.charCodeAt(j);
   }
   const pair=(s,i)=>s.charCodeAt(i)|(s.charCodeAt(i+1)<<16);
   return tail=>{
    const result=api.lookup(source.length,tail.length,pair(tail,0),pair(tail,2),pair(tail,4),pair(tail,6));
    if(result<=0)return result;
    return {start:result&16383,end:(result>>>14)&16383,length:result>>>28};
   };
  }catch(_){discard()}
 }
 return Object.freeze({prepare,crc,characters,dictionary});
})();
