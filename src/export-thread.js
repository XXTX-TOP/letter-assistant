// Dedicated offline worker. Compiled into the editor with the same trusted
// serializer as the command-line build. No filesystem or network access.
let activeJob,writer,originalFang=false,systemSong=null,readSequence=0;
const resources=new Map();
function face(type,key,unpacked=false){
 const token=++readSequence;
 return new Promise((ok,fail)=>{
  resources.set(token,{ok,fail,type});
  postMessage({job:activeJob,token,type,key,unpacked});
 });
}
const stationery={};
function start(){
 return makeDocx(letterTools,{art:stationery,projectWriter:writeProject,extra:%%EXTRA%%,footerXml:%%FOOTER%%,
  hasOriginalFang:()=>originalFang,readFont:(i,raw)=>face('bundled',i,raw),readExtraFont:(row,raw)=>face('extra',row.id,raw),
  readPhoto:i=>face('photo',i),readSubsetProgram:()=>face('subset',0)});
}
self.onmessage=async({data})=>{
 if(data.token){
  const pending=resources.get(data.token);
  resources.delete(data.token);
  if(!pending)return;
  const photo=pending.type==='photo';
  function reject(fontMessage){
   const error=Error(photo?'无法读取导出原图。':fontMessage);
   if(photo)error.name='PhotoReadError';
   pending.fail(error);
  }
  if(data.error)return reject('无法读取选定字体，请重新核对。');
  try{pending.ok(typeof data.bytes==='string'?from64(data.bytes):data.bytes)}
  catch(_){reject('内嵌字体数据无效。')}
  return;
 }
 activeJob=data.job;
 try{
  Object.assign(stationery,data.art);
  if(!writer)writer=start();
  if('song' in data)systemSong=data.song;
  originalFang=data.originalFang;
  const file=await writer(data.model,systemSong);
  postMessage({job:activeJob,file});
 }catch(error){postMessage({job:activeJob,error:error.message||'无法生成 Word。',photoError:error.name==='PhotoReadError'})}
};
