// Adapt only a dedicated PersonalSyncVault connection. Never reuse a ledger
// session or infer consent from a path, a file extension or a display name.
const personalDrive=(()=>{
 const C=typeof module!=='undefined'?require('./personal-content.js'):personalContent;
 const {check,digest,failure}=C;
 const messages={
  scope:'同步目录与当前资料不符，请重新选择。',authority:'文件夹权限已失效，请重新授权。',
  account:'iCloud 已退出或账户已变化，请重新选择个人同步目录。',waiting:'等待 iCloud 下载完整文件。',
  offline:'暂时无法连接，本机版本已保留。',disconnected:'本次同步已结束。',
  checksum:'同步文件未通过完整性检查。',unavailable:'个人同步暂不可用，请保留本机草稿。'
 };
 function transport(grant,{post,filing,from64,timeout=45000}){
  const {scope,lease}=grant;
  check(grant.space==='personal/v1'&&grant.authorized===true&&digest(scope)&&typeof lease==='string'&&
   /^[a-z0-9-]{16,80}$/i.test(lease),'authority',messages.authority);
  let stopped=false,transfer='';
  const pending=new Set();
  const alive=()=>check(!stopped,'disconnected',messages.disconnected);
  // A suspended native callback must not keep a replacement grant queued
  // forever. A timed-out write is reconciled by its immutable digest.
  async function send(message,limit=timeout){
   let timer,cancel;
   const expiry=new Promise((resolve,reject)=>{
    cancel=()=>reject(failure('offline',messages.offline));
    pending.add(cancel);timer=setTimeout(cancel,limit);
   });
   try{return await Promise.race([post(message),expiry])}
   catch{alive();throw failure('offline',messages.offline)}
   finally{clearTimeout(timer);pending.delete(cancel)}
  }
  const request=async(op,fields={})=>{
   alive();
   const value=await send({...fields,op,space:'personal/v1',scope,lease});
   alive();
   if(value?.error){
    const code=Object.prototype.hasOwnProperty.call(messages,value.error)?value.error:'unavailable';
    throw failure(code,messages[code]);
   }
   return value;
  };
  async function abort(){
   const id=transfer;transfer='';
   if(id)try{await send({space:'personal/v1',scope,lease,op:'cancel',id},Math.min(3000,timeout))}catch{}
  }
  async function start(token,index,size,limit){
   check(digest(token)&&!transfer);
   const ticket=await request(size?'write':'open',{token,index,...(size?{size}:{})});
   transfer=ticket?.id;
   check(typeof transfer==='string'&&(size||transfer)&&typeof ticket.name==='string'&&
    ticket.name.endsWith(index?'.lar':'.lad')&&digest(ticket.name.slice(0,-4))&&
    (size||!index||ticket.name===token+'.lar')&&
    Number.isSafeInteger(ticket.size)&&ticket.size>0&&ticket.size<=limit&&
    (!size||ticket.size===size)&&Number.isInteger(ticket.chunk)&&ticket.chunk>0&&ticket.chunk<=384*1024);
   return ticket;
  }
  async function read(token,index,limit){
   try{
    const {id,size,chunk}=await start(token,index,0,limit),parts=[];
    for(let at=0,part=0;at<size;at+=chunk,part++){
     const last=at+chunk>=size,text=await request('pull',{id,part,last});
     check(typeof text==='string'&&text.length===4*Math.ceil(Math.min(size-at,chunk)/3));
     const bytes=from64('data:,'+text);
     check(bytes.byteLength===Math.min(size-at,chunk));parts.push(bytes);
    }
    transfer='';return new Blob(parts);
   }catch(e){await abort();throw e}
  }
  async function put(token,blob,index,{receipt=false}={}){
   try{
    const {id,name,chunk}=await start(token,index,blob.size,blob.size);
    if(id){
     for(let at=0,part=0;at<blob.size;at+=chunk,part++){
      const end=Math.min(at+chunk,blob.size),url=await filing.url(blob.slice(at,end));
      const data=url.slice(url.indexOf(',')+1);
      check(await request('push',{id,part,data})===end,'checksum',messages.checksum);
     }
     check(await request('commit',{id})===true,'checksum',messages.checksum);
    }
    // The native store returns an empty ticket for a verified existing
    // object. Preserve the plain token API for callers not asking for proof.
    transfer='';
    const key=name.slice(0,-4);
    return receipt?{token:key,reused:id===''}:key;
   }catch(e){await abort();throw e}
  }
  function cancel(){
   if(stopped)return;
   stopped=true;
   for(const interrupt of pending)interrupt();
   void abort();
  }
  return {scope,read,put,list:(cursor,force)=>request('list',{cursor,force}),cancel};
 }

 // Triggered by a local save, a coordinated directory change, a wake/network
 // notification or a manual refresh. Idle sessions have no poller.
 function controller(session,notify,{delay=650,schedule=setTimeout,unschedule=clearTimeout}={}){
  let live=null,timer=null,working=false,again=false,retries=0,force=false,closed=false;
  function clear(){if(timer!==null)unschedule(timer);timer=null}
  function stop(reason='disconnected'){
   const previous=live;live=null;clear();again=false;force=false;retries=0;
   if(session.disconnect()!==previous)previous?.cancel?.();
   if(!closed)notify({state:reason});
  }
  function plan(ms){
   if(!live||closed)return;
   if(working){again=true;return}
   clear();timer=schedule(()=>{timer=null;void run()},ms);
  }
  function changed(full=false){
   force=force||full;retries=0;plan(delay);
  }
  async function run(){
   if(!live||closed)return;
   if(working){again=true;return}
   working=true;clear();
   const current=live,scan=force;force=false;
   let retry=false;
   try{
    const result=await session.sync(current,{force:scan});
    if(current!==live)return;
    retry=!!result.waiting||result.issues.includes('unavailable');
    notify({...result,state:result.issues.length?'attention':result.conflicts?'conflict':
     result.waiting?'waiting':result.missing?'missing':result.pending?'queued':'local-write'});
   }catch(e){
    if(current!==live)return;
    if(['scope','account','authority','disconnected'].includes(e.code)){stop(e.code);return}
    retry=e.code==='offline'||!e.code;
    notify({state:retry?'offline':'attention'});
   }finally{
    working=false;
    if(again){again=false;plan(delay)}
    else if(current===live&&retry&&retries<6)plan(1500*2**retries++);
    else if(!retry)retries=0;
   }
  }
  function connect(remote){
   check(!closed&&remote.scope===session.scope,'scope',messages.scope);
   if(live)stop();
   live=remote;force=false;plan(0);
  }
  return {connect,changed,refresh(){force=true;retries=0;return run()},stop,close(){closed=true;stop()}};
 }
 return {transport,controller};
})();
if(typeof module!=='undefined')module.exports=personalDrive;
