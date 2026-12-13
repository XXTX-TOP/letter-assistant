// The incremental implementation is bundled with the offline editor. Keep
// only one slice per active digest. This is the same SHA-256 used on disk.
const chunkBytes=1024*1024;
const correct=self.sha256('abc')==='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
self.onmessage=async event=>{
 try{
  const blob=event.data;
  if(!correct||!(blob instanceof Blob))throw Error();
  const hash=self.sha256.create();
  for(let i=0;i<blob.size;i+=chunkBytes){
   const data=await blob.slice(i,i+chunkBytes).arrayBuffer();
   if(data.byteLength!==Math.min(chunkBytes,blob.size-i))throw Error();
   hash.update(new Uint8Array(data));
  }
  self.postMessage(hash.hex());
 }catch(_){self.postMessage('')}
};
