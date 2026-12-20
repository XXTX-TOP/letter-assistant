// Start native decompression of approved offline faces while the rest of the
// HTML arrives. This is a hint, never a prerequisite or a trust decision.
// The normal reader still checks both CRCs, the key, lengths and identity.
const fontPrimer=(()=>{
 const pending=new WeakMap();
 async function start(asset,expected){
  if(!asset||typeof Uint8Array.fromBase64!=='function'||typeof DecompressionStream!=='function'||
     !globalThis.crypto?.subtle)return;
  const text=asset.textContent;
  if(!text||text.length>28000000||pending.has(asset))return;
  let item;
  try{
   const stream=new DecompressionStream('deflate-raw');
   const data=Uint8Array.fromBase64(text);
   if(data.length<=32)return;
   const view=new DataView(data.buffer,data.byteOffset,32),size=view.getUint32(4,true);
   if(view.getUint32(0)!==0x46444631||!size||size>20000000)return;
   item={data,text};
   pending.set(asset,item);
   // Only the build-time font container can enter the speculative path.
   const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
   if(pending.get(asset)!==item||Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==expected)return;
   const reader=new Blob([data.subarray(32)]).stream().pipeThrough(stream).getReader();
   item.reader=reader;
   const out=new Uint8Array(size);
   let offset=0;
   for(;;){
    const {value,done}=await reader.read();
    if(pending.get(asset)!==item)return;
    if(done){
     item.reader=null;
     if(offset===size)item.raw=out;
     return;
    }
    if(value.length>size-offset){await reader.cancel();return}
    out.set(value,offset);
    offset+=value.length;
   }
  }catch{ /* Unsupported, malformed or too late. Keep the synchronous path. */ }
 }
 function take(asset){
  const item=pending.get(asset);
  if(!item)return;
  pending.delete(asset);
  if(item.reader)item.reader.cancel().catch(()=>{});
  if(item.text===asset.textContent)return {data:item.data,raw:item.raw};
 }
 return {start,take};
})();
if(typeof module!=='undefined')module.exports=fontPrimer;
