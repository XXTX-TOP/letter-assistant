// Transfer one buffer at a time. A Blob assembled by the export worker can
// contain slices of other Blobs that WebKit cannot reopen in a second worker.
const correct=self.sha256('abc')==='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
let hash=null,offset=0,total=0;
self.onmessage=event=>{
 try{
  const {start,size,bytes}=event.data;
  if(!correct||!Number.isSafeInteger(size)||!Number.isSafeInteger(start)||size<1||start!==offset||
     !(bytes instanceof ArrayBuffer)||!bytes.byteLength||bytes.byteLength>1024*1024||
     start+bytes.byteLength>size)throw Error();
  if(!hash){hash=self.sha256.create();total=size}
  if(size!==total)throw Error();
  hash.update(new Uint8Array(bytes));offset+=bytes.byteLength;
  if(offset<total){self.postMessage(offset);return}
  const hex=hash.hex();
  hash=null;offset=total=0;
  self.postMessage(hex);
 }catch(_){hash=null;offset=total=0;self.postMessage('')}
};
