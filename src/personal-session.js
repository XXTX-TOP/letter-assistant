// One local workspace per editor. LA-02's injected Store adapter alone owns
// the personalVault channel, connection credentials, prompts and OS release.
const personalSession=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const C=node?require('./personal-content.js'):personalContent;
 const Drive=node?require('./personal-drive.js'):personalDrive;
 const Sync=node?require('./personal-sync.js'):personalSync;
 const Journal=node?require('./personal-journal.js'):personalJournal;
 const {check,failure,digest}=C;
 const busy='请先结束当前连接操作。',ended='本次连接已结束，本机资料仍保留。';
 const stale='当前资料库已变化，请重新选择要打开的版本。';
 const offline='个人同步暂不可用，请保留本机改稿。';
 function open({host,factory,filing,from64,photoSource,templates,inspectWord,store,notify=()=>{},
                scheduler,controlTimeout=8000}){
  const journal=store||Journal.open(filing),pending=new Set(),recovery=new Set();
  // Revision digests include their library identity. A local open request
  // may survive reconnecting, but another library cannot claim that work.
  const make=scope=>Sync.open({scope,store:journal,filing,photoSource,templates,inspectWord,recovery});
  const available=typeof factory==='function'&&typeof host?.webkit?.messageHandlers?.personalVault?.postMessage==='function';
  let local=null,live=null,driver=null,phase='',unconfirmed=false,owner=new AbortController();
  let checking=null,closed=false,closing=null,accountReported=false;
  function advance(){
   const old=owner;owner=new AbortController();phase='';checking=null;
   old.abort();return owner.signal;
  }
  const valid=()=>check(!closed,'disconnected',ended);
  const idle=()=>check(!phase&&!live&&!unconfirmed,'busy',busy);
  function choose(scope){
   if(local?.scope===scope)return local;
   const api=make(scope),handle={scope};
   const current=()=>check(!closed&&local===handle,'stale',stale);
   for(const key of ['list','history','attachments','restore','save','copyRevision','resolve']){
    handle[key]=async(...args)=>{
     current();
     const action=api[key](...args);pending.add(action);
     try{
      const value=await action;
      current();
      if(['save','copyRevision','resolve'].includes(key))live?.changed();
      return value;
     }catch(e){
      if(!closed&&local===handle&&e?.code==='incomplete')live?.changed();
      throw e;
     }finally{pending.delete(action)}
    };
   }
   local=Object.freeze(handle);
   return local;
  }
  function select(scope){
   valid();idle();
   check(scope===null||digest(scope),'scope',stale);
   advance();
   if(scope===null){local=null;return null}
   return choose(scope);
  }
  // Captured by a user-facing prompt, not by local saves. A revoked
  // connection leaves the offline library available for a fresh request.
  function guard(){
   valid();
   const library=local,signal=owner.signal,connection=live;
   return ()=>!closed&&!signal.aborted&&library===local&&connection===live;
  }
  async function localLibraries(){
   valid();
   check(typeof journal.libraries==='function','unavailable',offline);
   const signal=owner.signal,work=journal.libraries();pending.add(work);
   try{
    const rows=await work;
    check(!signal.aborted,'stale',stale);
    // Index order groups adjacent prefixes. Short codes are for display
    // only; re-open exclusively with the full underlying scope.
    return rows.map(({scope,documents},i)=>{
     let length=8;
     for(const other of [rows[i-1],rows[i+1]]){
      while(other&&length<scope.length&&other.scope.startsWith(scope.slice(0,length)))length++;
     }
     return {scope,documents,code:scope.slice(0,length)};
    });
   }finally{pending.delete(work)}
  }
  function controllerFor(scope){
   const signal=owner.signal;
   const current=()=>check(!closed&&!signal.aborted&&phase==='connect'&&digest(scope)&&
    (!local||scope===local.scope),'scope',stale);
   current();
   // A fresh importer per connection. A suspended former connection must
   // not block a new one or abort independent local saves to the same scope.
   const control=Drive.controller(make(scope),info=>{
    if(live===control&&!closed)notify(info);
   },scheduler);
   return {
    connect(remote){
     current();check(remote.scope===scope,'scope',stale);
     choose(scope);live=control;control.connect(remote);
    },
    stop(reason){
     control.close();
     if(live!==control)return;
     live=null;
     if(reason==='account')reportAccount();
     else if(!closed&&phase!=='disconnect')notify({state:reason});
    }
   };
  }
  function adapter(){
   check(available,'unavailable',offline);
   if(!driver){
    driver=factory({host,drive:Drive,controllerFor,filing,from64,timeout:controlTimeout});
    // Let the adapter invalidate its private lease before retiring UI work.
    host.addEventListener('personalVaultAccountChanged',account);
   }
   return driver;
  }
  function retire(){
   advance();live?.close();live=null;
   const previous=driver;driver=null;
   host?.removeEventListener('personalVaultAccountChanged',account);
   return previous?.close();
  }
  // A data or status call may detect account loss before the host event,
  // or without it. Retire the UI once even if both arrive on this lease.
  function reportAccount(){
   if(closed||accountReported)return;
   accountReported=true;notify({state:'account'});
  }
  function account(){
   unconfirmed=false;void retire();reportAccount();
  }
  // Stop waiting for an old prompt without taking over its reply. LA-02
  // releases an eventual late grant against only its original scope/lease.
  async function reply(work,signal){
   let stop;
   const cancelled=new Promise((_,reject)=>{
    stop=()=>reject(failure('disconnected',ended));
    if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});
   });
   try{
    const value=await Promise.race([work,cancelled]);
    check(!signal.aborted,'disconnected',ended);
    if(value?.error)throw failure(value.error,offline);
    check(value&&typeof value==='object','unavailable',offline);
    return value;
   }finally{signal.removeEventListener('abort',stop)}
  }
  async function connect(mode){
   valid();idle();
   check(['create','existing','resume'].includes(mode)&&!(mode==='create'&&local),'scope',stale);
   const signal=advance();phase='connect';accountReported=false;
   try{
    const answer=await reply(adapter().connect(mode,local?.scope),signal);
    if(answer.cancelled)return {cancelled:true};
    check(live&&answer.connected===true&&answer.scope===local.scope,'scope',stale);
    return {connected:true,scope:local.scope};
   }finally{if(!signal.aborted)phase=''}
  }
  async function status(){
   valid();check(!phase,'busy',busy);
   if(!available)return {available:false,connected:false};
   // The Store adapter may stop its controller upon a negative status.
   // Do not allow two status callbacks to be processed out of order.
   if(checking)return checking;
   const signal=owner.signal;
   checking=reply(adapter().status(),signal).then(value=>{
    check(!signal.aborted,'stale',stale);
    if(!value.connected)unconfirmed=false;
    return {available:true,connected:value.connected,savedFolder:value.savedFolder};
   }).finally(()=>{if(!signal.aborted)checking=null});
   return checking;
  }
  async function forget(){
   valid();check(!phase,'busy',busy);
   const signal=advance();phase='forget';
   try{
    const value=await reply(adapter().forget(),signal);
    if(value.cancelled)return {cancelled:true};
    check(value.connected===false&&value.savedFolder===false,'unavailable',offline);
    unconfirmed=false;
    return {connected:false,savedFolder:false};
   }finally{if(!signal.aborted)phase=''}
  }
  async function disconnect(reason='disconnected'){
   valid();
   if(phase==='connect'||phase==='forget'){
    await retire();return false;
   }
   check(!phase,'busy',busy);
   if(!driver||(!live&&!unconfirmed))return true;
   const signal=advance();phase='disconnect';unconfirmed=true;
   try{
    // The adapter synchronously stops the controller before posting. A
    // missing reply leaves only its old handle for an explicit retry.
    const work=driver.disconnect();
    if(!closed)notify({state:reason==='authority'?'authority':'disconnected'});
    const result=await reply(work,signal);
    if(result.connected===false)unconfirmed=false;
   }catch(e){
    if(signal.aborted)return false;
    if(['account','authority','scope','disconnected'].includes(e.code))unconfirmed=false;
   }finally{if(!signal.aborted)phase=''}
   return !unconfirmed;
  }
  // A removed directory observer may have events in flight. Capture its
  // exact controller, never just the path or the library ID. Cancelling a
  // forget prompt keeps that controller alive, reconnecting always replaces it.
  function bindFolder(){
   const bound=live;
   const active=()=>!closed&&bound!==null&&live===bound;
   return Object.freeze({
    onFolderChange(){if(active())bound.changed()},
    async onAccessLost(){if(active())return disconnect('authority')}
   });
  }
  const wake=()=>live?.changed(true);
  const pagehide=()=>{void close()};
  host?.addEventListener('online',wake);host?.addEventListener('pagehide',pagehide);
  function close(){
   if(closing)return closing;
   closed=true;
   host?.removeEventListener('online',wake);host?.removeEventListener('pagehide',pagehide);
   const done=retire();local=null;
   closing=Promise.allSettled([...pending]).then(async()=>{
    if(!store)await journal.close();
    await done;
   });
   return closing;
  }
  return {status,select,localLibraries,guard,bindFolder,local:()=>local,connect,disconnect,forget,close,
   changed:()=>live?.changed(),wake,refresh:()=>live?.refresh()};
 }
 return {open};
})();
if(typeof module!=='undefined')module.exports=personalSession;
