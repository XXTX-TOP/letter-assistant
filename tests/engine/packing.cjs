// Candidate packing methods for paired comparisons in the same hosted browser.
function unrolledCRC(){
 const t=new Int32Array(2048);
 for(let i=0;i<256;i++){
  let c=i;
  for(let j=0;j<64;j++){
   c=c&1?0xedb88320^(c>>>1):c>>>1;
   if((j&7)===7)t[(j>>>3)*256+i]=c;
  }
 }
 return data=>{
  let c=-1,j=0;
  for(;j+8<=data.length;j+=8){
   c=t[1792+((c^data[j])&255)]^t[1536+(((c>>>8)^data[j+1])&255)]^t[1280+(((c>>>16)^data[j+2])&255)]^
    t[1024+((c>>>24)^data[j+3])]^t[768+data[j+4]]^t[512+data[j+5]]^t[256+data[j+6]]^t[data[j+7]];
  }
  for(;j<data.length;j++)c=t[(c^data[j])&255]^(c>>>8);
  return c;
 };
}
async function candidates(bin){
 const t=performance.now(),module=await WebAssembly.instantiate(new Uint8Array(bin));
 const {memory,input,update}=module.instance.exports,buf=new Uint8Array(memory.buffer,input(),131072);
 const rust=data=>{
  let c=-1;
  for(let i=0;i<data.length;i+=buf.length){
   const bytes=data.subarray(i,i+buf.length);buf.set(bytes);c=update(c,bytes.length);
  }
  return c;
 };
 window.variantStartup=performance.now()-t;window.memoryBytes=memory.buffer.byteLength;
 const fast=unrolledCRC(),reference=data=>{
  let c=-1;
  for(const byte of data){c^=byte;for(let i=0;i<8;i++)c=(c&1?0xedb88320:0)^(c>>>1)}
  return c;
 };
 for(const length of [0,1,2,7,8,9,16,1023,32768,131071,131072,131073,262161]){
  const b=Uint8Array.from({length},(_,i)=>i*131+i%47);
  if(rust(b)!==reference(b)||fast(b)!==reference(b))throw Error('CRC mismatch '+length);
 }
 const table=new Int32Array(256);
 for(let i=0;i<256;i++){
  let v=i;
  for(let j=0;j<8;j++)v=v&1?0xedb88320^(v>>>1):v>>>1;table[i]=v;
 }
 const simple=data=>{let c=-1;for(let i=0;i<data.length;i++)c=table[(c^data[i])&255]^(c>>>8);return c};
 window.benchMethods={simple,fast,rust};
 window.tryPack=async(data,compress,mode)=>{
  const size=data.length,native=mode==='gzip',calc=native?fast:window.benchMethods[mode];
  if(!compress)return {c:calc(data),method:0,size,packed:data};
  if(!native){
   const c=calc(data),stream=new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
   const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
   return {c,method:8,size,packed:bytes.subarray(2,bytes.length-4)};
  }
  const stream=new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'));
  const b=new Uint8Array(await new Response(stream).arrayBuffer()),view=new DataView(b.buffer);
  if(b.length<18||b[0]!==31||b[1]!==139||b[2]!==8||b[3]!==0||view.getUint32(b.length-4,true)!==size)throw Error('Unexpected gzip header/trailer');
  return {c:~view.getUint32(b.length-8,true),method:8,size,packed:b.subarray(10,b.length-8)};
 };
}
module.exports={candidates,unrolledCRC};
