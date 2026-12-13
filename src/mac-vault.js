// Only the signed-in user's explicitly selected Mac directory is used.
// The native side keeps the key, coordinates Drive and authenticates blocks.
// This adapter reconciles immutable archive revisions. It never opens a
// draft for editing and never publishes the browser's localStorage.
function attachVault(bridge){
 if(!bridge)return;
 const A=filing;
 let session={},status='自动同步关闭',running=false,connecting=false,attention=false,drop=false;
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
 const cacheKey=()=> 'bfwy.vault.1.'+session.id;
 const remember=()=>{
  // An expendable, non-authoritative watermark. Losing it only causes
  // another checked pass over the directory. No passwords or titles.
  try{localStorage.setItem(cacheKey(),JSON.stringify([[...seen].slice(-6000),[...incoming].slice(-12000)]))}catch(_){}
 };
 function connected(s){
  seen.clear();incoming.clear();dirty.clear();uploaded.clear();conflicts=[];
  session=s;latest=null;
  if(!s.connected){note('自动同步关闭。留档保存在本机。');return}
  try{
   const [ours,theirs]=JSON.parse(localStorage.getItem(cacheKey())||'[[],[]]');
   seen=new Map(ours);incoming=new Map(theirs);
  }catch(_){}
  note('正在核对同步目录…');schedule(50);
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
  const {file,data}=await archivePack.manifest(id);
  for(const {sha,size} of data)await send(sha,size,false,()=>A.read('payload',sha));
  return send(await A.digest(file),file.size,true,()=>file);
 }
 async function pull(token){
  const file=await read(token,true);
  const plan=await archivePack.parse(file,'',undefined,async({sha})=>{
   const local=await A.read('payload',sha);
   return local||read(sha);
  });
  if(plan.keys.length!==1)throw Error('同步清单包含多个版本组，已拒绝导入。');
  if(plan.preview.conflicts.length){conflicts.push(...plan.preview.conflicts);return 0}
  const [id,n]=plan.keys[0];
  const changed=plan.preview.added||plan.preview.extended||plan.preview.repair;
  if(changed)await plan.restore();
  if(latest)latest.set(id,Math.max(n,latest.get(id)??-1));
  incoming.set(token,[id,n]);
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
  let writes=0,restored=0,delayed=0,problem='';
  const failed=e=>{
   if(e.waiting)delayed++;
   else problem=problem||e.message;
  };
  try{
   await A.flush();
   const remote=new Set(await request('list'));
   // The ledger is read once on connect and on explicit verification.
   // Save notifications then advance a small revision map in memory.
   if(manual||!latest)latest=new Map((await A.summary()).map(r=>[r.id,r.events]));
   const current=latest;
   const tasks=new Set(dirty);dirty.clear();conflicts=[];
   for(const [id,n] of current){
    const prev=seen.get(id);
    if(manual||!prev||prev[0]!==n||!remote.has(prev[1]))tasks.add(id);
   }
   const newKeys=[...remote].filter(token=>{
    const prev=incoming.get(token);
    return !prev||!(current.get(prev[0])>=prev[1]);
   });
   for(const [i,token] of newKeys.entries()){
    if(drop)break;
    note('核对同步记录　'+(i+1)+' / '+newKeys.length);
    try{restored+=await pull(token)}catch(e){failed(e)}
   }
   for(const id of tasks){
    if(drop)break;
    // Read the event count before taking the snapshot. An overlapping
    // edit schedules another pass; never acknowledge data we didn't send.
    const row=await A.read('rows',id);
    if(!row)continue;
    if(latest)latest.set(id,row.events);
    const prev=seen.get(id);
    if(!manual&&prev?.[0]===row.events&&remote.has(prev[1]))continue;
    note('核对本机留档　'+(writes+1)+' / '+tasks.size);
    try{
     const token=await publish(id);
     seen.set(id,[row.events,token]);incoming.set(token,[id,row.events]);
     if(!remote.has(token))writes++;
    }catch(e){failed(e)}
   }
   if(drop)return;
   remember();
   let state=session.cloud?'iCloud 上传状态待核':'系统未确认此目录使用 iCloud';
   if(session.cloud&&uploaded.size){
    const names=[...uploaded].slice(0,1024);
    const pending=await request('upload',{names});
    if(!pending){
     for(const name of names)uploaded.delete(name);
     if(!uploaded.size)state='系统报告本次文件已上传';
    }else if(pending>0)state=pending+' 个文件等待 iCloud 上传';
   }
   const totals=['写入目录 '+writes+' 份','更新台账 '+restored+' 份',state];
   if(delayed)totals.push(delayed+' 份待下载');
   if(conflicts.length)totals.push('保留本机 '+conflicts.length+' 处冲突');
   if(problem)totals.push(problem);
   note(totals.join(' · '),!!(problem||delayed||conflicts.length));
  }catch(e){note(e.message||'同步暂停，请稍后重试。',true)}
  finally{
   running=false;
   if(drop)await disconnect();
   else if(dirty.size)schedule();
   paint();
  }
 }
 async function disconnect(){
  clearTimeout(queued);
  if(running){drop=true;note('正在停止传输…');return}
  connecting=true;paint();
  try{
   const previous=cacheKey(),result=await request('disconnect');
   try{localStorage.removeItem(previous)}catch(_){}
   connected(result);
   note(result.forgot?'已断开，原目录中的文件均保留。':'已断开。请在钥匙串访问中检查本机保存的密钥。',!result.forgot);
  }catch(e){note(e.message,true)}finally{drop=false;connecting=false;paint()}
 }
 async function connect(auto=false){
  if(running||connecting||session.connected)return;
  connecting=true;paint();
  try{connected(await request(auto?'status':'connect'))}
  catch(e){note(e.message,true);if(auto)session.stale=true}
  finally{connecting=false;paint()}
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
 return {show,changed:()=>schedule(),sync,get active(){return !!session.connected},
  get issue(){return attention},get busy(){return running||connecting}};
}
window.letterVault=attachVault(window.webkit?.messageHandlers?.letterVault);
