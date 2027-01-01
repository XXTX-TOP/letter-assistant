// Embedded in both the editor and its export worker. Synchronous callers
// keep using JS while the first asynchronous compilation is in flight.
const letterDocumentCore=(()=>{
 'use strict';
 const chunkBytes=131072,unitsPerBlock=65535;
 let pending,program,work;
 function instance(){
  const api=new WebAssembly.Instance(program).exports;
  if(api.capacity()!==80000||api.memory.buffer.byteLength!==262144)throw Error('document core ABI');
  const words=new Uint16Array(api.memory.buffer,api.input(),api.capacity());
  return {api,words,bytes:new Uint8Array(words.buffer,words.byteOffset,chunkBytes)};
 }
 async function load(){
  try{
   if(!globalThis.crypto?.subtle||typeof WebAssembly==='undefined')return;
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
 function scan(text,mode){
  let context;
  try{
   context=scratch();
   if(!context)return;
   const {words,api}=context;
   const positions=mode==='positions',lines=mode==='lines';
   const output=positions?new (text.length>65535?Uint32Array:Uint16Array)(text.length+1):lines?[]:null;
   let count=0;
   for(let start=0;start<text.length;){
    let size=Math.min(text.length-start,unitsPerBlock);
    if(start+size<text.length){
     const last=text.charCodeAt(start+size-1);
     if((last>=0xd800&&last<=0xdbff)||(last===13&&text.charCodeAt(start+size)===10))size--;
    }
    for(let i=0;i<size;i++)words[i]=text.charCodeAt(start+i);
    if(!output)count+=api.characters(size);
    else{
     const n=api.boundaries(size,lines);
     if(lines)for(let i=0;i<n;i++)output.push(start+words[i]);
     else if(!start){output.set(words.subarray(0,n),1);count=n}
     else for(let i=0;i<n;i++)output[++count]=start+words[i];
    }
    start+=size;
   }
   return positions?output.subarray(0,count+1):lines?output:count;
  }catch(_){discard()}
  finally{if(context)context.words.fill(0,0,Math.min(unitsPerBlock,text.length))}
 }
 // One distinct instance per validated, lazy public index. Only the public
 // sorted terms are stored. Pass at most eight eligible Han units by value.
 function dictionary(source){
  if(!program){prepare();return}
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
 return Object.freeze({prepare,crc,scan,dictionary});
})();
