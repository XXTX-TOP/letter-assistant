// Only the signed-in user's explicitly selected Mac directory is used.
// The native side keeps the key, coordinates Drive and authenticates blocks.
// This adapter reconciles immutable archive revisions. It never opens a
// draft for editing and never publishes the browser's localStorage.
function attachVault(bridge){
 if(!bridge)return;
 const A=filing;
 let session={},status='自动同步关闭',running=false,connecting=false,attention=false,drop=false;
 // The status read starts on the second frame. A field attached on the
 // first frame would immediately lose its native editor when busy changes.
 // Only one pending handoff is needed, even across repeated navigation.
 let starting=true,onStarted=null;
 function deferStartup(fn){
  if(!starting)return false;
  onStarted=fn;
  return true;
 }
 function finishStartup(){
  if(!starting||running||connecting)return;
  starting=false;
  const fn=onStarted;onStarted=null;
  if(fn)queueMicrotask(fn);
 }
 let root,queued=0,latest=null,seen=new Map(),incoming=new Map(),dirty=new Set(),uploaded=new Set(),conflicts=[];
 const note=(label,error=false)=>{
  status=label;attention=error;
  if(root){
   $('vaultMessage').textContent=status;
   $('vaultMessage').classList.toggle('error',error);
  }
  const button=$('filingButton');
  if(button){
   if(error)button.dataset.sync='待核对';else delete button.dataset.sync;
  }
 };
 const request=async(op,args={})=>{
  if(drop&&!['cancel','disconnect'].includes(op))throw Error('正在断开…');
  const out=await bridge.postMessage({op,...args});
  if(out?.error)throw Object.assign(Error(out.error),{waiting:out.waiting});
  return out;
 };
 // Keep synchronization hints away from the text draft quota. Each newly
 // checked revision updates one non-authoritative receipt. No password,
 // project name, history text or payload enters this disposable database.
 const remote=new Set(),changes=new Map(),retryWrites=new Set();
 let cursor='',scan=false,retries=0,cache=null;
 const receiptRange=id=>IDBKeyRange.bound([id,''],[id,'\uffff']);
 function openReceipts(){
  if(cache)return cache;
  cache=new Promise((ok,fail)=>{
   const r=indexedDB.open('bfwy.vault.hints.1',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('checked');
   r.onerror=r.onblocked=()=>fail(Error());
   r.onsuccess=()=>{
    const db=r.result;
    db.onversionchange=()=>{db.close();cache=null};
    db.onclose=()=>{cache=null};
    ok(db);
   };
  }).catch(e=>{cache=null;throw e});
  return cache;
 }
 const receipts=(body,mode)=>A.transaction(['checked'],body,mode,openReceipts);
 function acknowledge(token,id,n){
  incoming.set(token,[id,n]);
  changes.set(token,{token,id,n});
 }
 function invalidate(token){
  const previous=incoming.get(token);
  if(!previous)return;
  if(seen.get(previous[0])?.[1]===token)seen.delete(previous[0]);
  incoming.delete(token);changes.set(token,null);
 }
 async function remember(){
  if(!changes.size)return;
  try{
   await receipts(s=>{
    for(const [token,r] of changes){
     const key=[session.id,token];
     if(r)s('checked').put(r,key);else s('checked').delete(key);
    }
   },'readwrite');
  }catch(_){}
  changes.clear();
 }
 async function connected(s){
  seen.clear();incoming.clear();dirty.clear();uploaded.clear();conflicts=[];
  session=s;latest=null;remote.clear();changes.clear();retryWrites.clear();cursor='';retries=0;
  if(!s.connected){note('自动同步关闭。留档保存在本机。');return}
  try{
   const rows=await receipts((stores,next)=>next(stores('checked').getAll(receiptRange(s.id))));
   for(const {id,n,token} of rows){
    if(!/^[a-f0-9]{32}$/.test(id)||!/^[a-f0-9]{64}$/.test(token)||!Number.isSafeInteger(n)||n<0)continue;
    incoming.set(token,[id,n]);
    if(n>(seen.get(id)?.[0]??-1))seen.set(id,[n,token]);
   }
  }catch(_){}
  note('正在核对同步目录…');schedule(50);
 }
 async function reconcile(manual){
  const force=scan||manual;scan=false;
  const delta=await request('list',{cursor,force});
  const reset=delta.reset||!cursor;
  if(reset)remote.clear();
  for(const token of delta.removed){
   const prior=incoming.get(token);
   if(prior&&seen.get(prior[0])?.[1]===token)dirty.add(prior[0]);
   remote.delete(token);invalidate(token);
  }
  for(const token of delta.added)remote.add(token);
  cursor=delta.cursor;
  return reset||manual||!latest||attention?null:delta.added;
 }
 const encoded=part=>new Promise((ok,fail)=>{
  const reader=new FileReader();
  reader.onload=()=>ok(reader.result.slice(reader.result.indexOf(',')+1));
  reader.onerror=()=>fail(reader.error);reader.readAsDataURL(part);
 });
 async function send(token,size,index,getBlob){
  const {id,name,chunk}=await request('write',{token,index,size});
  if(!id)return name.slice(0,-4);
  try{
   const blob=await getBlob();
   if(!blob||blob.size!==size)throw Error('本机文件不完整，已暂停传输。');
   for(let at=0,part=0;at<size;at+=chunk,part++){
    const end=Math.min(at+chunk,size);
    const data=await encoded(blob.slice(at,end));
    if(end!==await request('push',{id,part,data}))throw Error('分块传输未完成。');
   }
   await request('commit',{id});uploaded.add(name);
   return name.slice(0,-4);
  }catch(e){await request('cancel',{id}).catch(()=>{});throw e}
 }
 async function read(token,index=false){
  const {id,chunk,size}=await request('open',{token,index});
  const parts=[];
  try{
   for(let at=0,part=0;at<size;at+=chunk,part++){
    const last=at+chunk>=size;
    const bytes=from64('data:,'+await request('pull',{id,part,last}));
    if(bytes.length!==Math.min(size-at,chunk))throw Error('传回的分块长度不符。');
    parts.push(new Blob([bytes]));
   }
   return new Blob(parts);
  }catch(e){await request('cancel',{id}).catch(()=>{});throw e}
 }
 async function publish(id){
  const {file,data,files}=await archivePack.manifest(id);
  for(const [i,{sha,size}] of data.entries())await send(sha,size,false,()=>files[i]);
  return send(await A.digest(file),file.size,true,()=>file);
 }
 async function pull(token){
  const file=await read(token,true);
  // Disconnect can arrive during the last native reply or while the local
  // ledger is being checked. In either case no new restore may start.
  if(drop)return 0;
  const plan=await archivePack.parse(file,'',undefined,({sha})=>read(sha));
  if(drop)return 0;
  if(plan.keys.length!==1)throw Error('同步清单包含多个版本组，已拒绝导入。');
  if(plan.preview.conflicts.length){invalidate(token);conflicts.push(...plan.preview.conflicts);return 0}
  const [id,n]=plan.keys[0];
  const changed=plan.preview.added||plan.preview.extended||plan.preview.repair;
  if(changed)await plan.restore();
  if(latest)latest.set(id,Math.max(n,latest.get(id)??-1));
  acknowledge(token,id,n);
  if(!plan.preview.newer)seen.set(id,[n,token]);
  return changed?1:0;
 }
 function schedule(delay=1100){
  clearTimeout(queued);
  if(!session.connected||drop)return;
  queued=setTimeout(()=>sync(false),delay);
 }
 async function sync(manual=false){
  if(!session.connected||connecting||drop)return;
  if(running){schedule();return}
  clearTimeout(queued);running=true;paint();
  const log=globalThis.letterLog?.operation?.('VAULT_SYNC','mac','read');
  let writes=0,restored=0,delayed=0,problem='',failedStage='';
  const failed=(e,stage)=>{
   if(e.waiting)delayed++;
   else{problem=problem||e.message;failedStage=failedStage||stage}
  };
  try{
   await A.flush();
   log?.at('compare');
   const added=await reconcile(manual);
   if(manual)retries=0;
   // The ledger is read once on connect and on explicit verification.
   // Save notifications then advance a small revision map in memory.
   if(manual||!latest)latest=new Map((await A.summary()).map(r=>[r.id,r.events]));
   const current=latest;
   const tasks=new Set(dirty);dirty.clear();conflicts=[];
   // A matching manifest does not clear a previous payload write failure.
   // Retry on the next sync without scheduling an immediate error loop.
   for(const id of retryWrites)tasks.add(id);
   if(!added)for(const [id,n] of current){
    const prev=seen.get(id);
    if(manual||!prev||prev[0]!==n||!remote.has(prev[1]))tasks.add(id);
   }
   const newKeys=(added||[...remote]).filter(token=>{
    if(manual)return true;
    const prev=incoming.get(token);
    return !prev||!(current.get(prev[0])>=prev[1]);
   });
   log?.at('restore');
   for(const [i,token] of newKeys.entries()){
    if(drop)break;
    note('核对同步记录　'+(i+1)+' / '+newKeys.length);
    try{restored+=await pull(token)}catch(e){invalidate(token);failed(e,'restore')}
    if(changes.size>=256)await remember();
   }
   log?.at('write');
   for(const id of tasks){
    if(drop)break;
    // Read the event count before taking the snapshot. An overlapping
    // edit schedules another pass; never acknowledge data we didn't send.
    const row=await A.read('rows',id);
    if(!row){retryWrites.delete(id);continue}
    if(latest)latest.set(id,row.events);
    const prev=seen.get(id);
    if(!manual&&!retryWrites.has(id)&&prev?.[0]===row.events&&remote.has(prev[1]))continue;
    note('核对本机留档　'+(writes+1)+' / '+tasks.size);
    try{
     const token=await publish(id);
     retryWrites.delete(id);
     seen.set(id,[row.events,token]);acknowledge(token,id,row.events);
     if(changes.size>=256)await remember();
     if(!remote.has(token))writes++;
    }catch(e){retryWrites.add(id);failed(e,'write')}
   }
   if(drop)return;
   await remember();
   log?.at('verify');
   let state=session.cloud?'iCloud 上传状态待核':'系统未确认此目录使用 iCloud';
   if(session.cloud&&uploaded.size){
    const names=[...uploaded].slice(0,1024);
    const pending=await request('upload',{names});
    if(!pending){
     for(const name of names)uploaded.delete(name);
     if(!uploaded.size)state='系统报告本次文件已上传';
    }else if(pending>0)state=(pending+uploaded.size-names.length)+' 个文件等待 iCloud 上传';
   }
   const totals=['写入目录 '+writes+' 份','更新台账 '+restored+' 份',state];
   if(delayed)totals.push(delayed+' 份待下载');
   if(conflicts.length)totals.push('保留本机 '+conflicts.length+' 处冲突');
   if(problem)totals.push(problem);
   note(totals.join(' · '),!!(problem||delayed||conflicts.length));
   if(failedStage){log?.at(failedStage);log?.fail('partial')}
   else log?.ok(conflicts.length?'conflict':delayed||uploaded.size?'unconfirmed':'complete');
  }catch(e){log?.fail();note(e.message||'同步暂停，请稍后重试。',true)}
  finally{
   log?.cancel();
   running=false;
   if(drop)await disconnect();
   else if(dirty.size||scan)schedule();
   else if(delayed||uploaded.size&&session.cloud){
    if(retries<4)schedule([4000,15000,45000,120000][retries++]);
   }else retries=0;
   paint();
   finishStartup();
  }
 }
 async function disconnect(){
  clearTimeout(queued);
  if(running){drop=true;note('正在停止传输…');return}
  connecting=true;paint();
  try{
   const previous=session.id,result=await request('disconnect');
   try{await receipts(s=>s('checked').delete(receiptRange(previous)),'readwrite')}catch(_){}
   await connected(result);
   note(result.forgot?'已断开，原目录中的文件均保留。':'已断开。请在钥匙串访问中检查本机保存的密钥。',!result.forgot);
  }catch(e){note(e.message,true)}finally{drop=false;connecting=false;paint();finishStartup()}
 }
 async function connect(auto=false){
  if(running||connecting||session.connected)return;
  connecting=true;paint();
  try{await connected(await request(auto?'status':'connect'))}
  catch(e){note(e.message,true);if(auto)session.stale=true}
  // An attached vault schedules an initial reconciliation. Let that finish
  // too. The web field stays editable throughout, including on slow disks.
  finally{connecting=false;paint();if(!session.connected)finishStartup()}
 }
 function paint(){
  if(!root)return;
  const linked=!!session.connected;
  $('vaultState').textContent=linked?(session.cloud?'iCloud Drive':'文件夹同步')+(session.remembered?' · 自动连接':' · 本次使用'):'Mac 文件夹同步';
  $('vaultMessage').textContent=status;$('vaultMessage').classList.toggle('error',attention);
  $('vaultConnect').hidden=linked||!!session.stale;
  $('vaultConnect').disabled=connecting;
  $('vaultSync').hidden=!linked;$('vaultSync').disabled=connecting||running;
  $('vaultForget').hidden=!linked&&!session.stale;
  $('vaultForget').disabled=connecting||drop;
  const box=$('vaultDiff');box.replaceChildren();
  for(const issue of conflicts.slice(0,20)){
   const line=document.createElement('p');
   const label=entry=>entry.event?[entry.event.actor,entry.event.when,dispatchRules.actionLabels[entry.event.action],entry.event.note||entry.event.proof].filter(Boolean).join(' · '):entry.original.title;
   line.textContent=issue.title+'　保留本机「'+label(issue.local)+'」　目录「'+label(issue.incoming)+'」';
   box.append(line);
  }
 }
 function show(container){
  if(!root){
   root=container;root.hidden=false;
   root.innerHTML=`<h3 id="vaultState"></h3>
   <p>选择本人使用的 iCloud Drive 目录可在多台 Mac 间同步全部留档。内容加密，未留档的草稿留在本机。请妥善保管同步口令。</p>
   <div class="packLine">
    <button type="button" id="vaultConnect">选择同步目录…</button>
    <button type="button" id="vaultSync">立即核对</button>
    <button type="button" id="vaultForget" class="link">断开并忘记密钥</button>
   </div>
   <p id="vaultMessage" role="status"></p><div id="vaultDiff"></div>`;
   $('vaultConnect').onclick=()=>connect();
   $('vaultSync').onclick=()=>sync(true);
   $('vaultForget').onclick=()=>{
    if(confirm('断开本机并移除本机记住的解锁密钥？原目录和台账均保留。下次连接需要同步口令。'))disconnect();
   };
  }
  paint();
 }
 document.addEventListener('filingchange',e=>{
  if(!session.connected||!e.detail?.id)return;
  if(latest)latest.set(e.detail.id,e.detail.events);
  dirty.add(e.detail.id);schedule();
 });
 document.addEventListener('filingbatch',e=>{
  if(!session.connected)return;
  for(const id of e.detail)dirty.add(id);
  latest=null;schedule();
 });
 window.addEventListener('focus',()=>schedule());
 window.addEventListener('pageshow',e=>{if(e.persisted)schedule()});
 // A disabled installation does not open the ledger at startup.
 requestAnimationFrame(()=>requestAnimationFrame(()=>connect(true)));
 return {show,deferStartup,changed:()=>{scan=true;retries=0;schedule()},sync,get active(){return !!session.connected},
  get issue(){return attention},get busy(){return running||connecting}};
}
window.letterVault=attachVault(window.webkit?.messageHandlers?.letterVault);
