// Build only on demand. Secrets and pending files are scoped to this view.
const backupUI=(()=>{
 let panel,home,filtered=[],project='',pending=null,busy=false,scopeEpoch=null,scopeSnapshot=null;
 const progress=(what,n,count)=>say(what+'　'+n+' / '+count);
 const say=(message='',error=false)=>{
  const line=$('packInfo');line.textContent=message;line.classList.toggle('error',error);
 };
 const describe=r=>[
  '新增 '+r.added,'补充记录 '+r.extended,'重复 '+r.duplicate,'本机较新 '+r.newer,
  '文件修复 '+r.repair,'冲突 '+r.conflicts.length
 ].join('　');
 const action=item=>{
  const e=item.event;
  return e?[e.when,e.actor,dispatchRules.actionLabels[e.action],e.note||e.proof].filter(Boolean).join(' · '):
   [item.original.title,item.original.created,item.original.sha.slice(0,12)].filter(Boolean).join(' · ');
 };
 function reset(){
  pending=null;$('packRestore').hidden=true;$('packDiff').replaceChildren();
 }
 function clear(){$('packPass').value='';$('packAgain').value=''}
 async function run(code,fn){
  if(busy)return;
  busy=true;
  const fields=[...panel.querySelectorAll('button,select,input')].filter(t=>!t.disabled);
  for(const field of fields)field.disabled=true;
  const log=globalThis.letterLog?.operation?.(code);
  try{await fn(log)}
  catch(e){
   log?.fail(e?.name==='QuotaExceededError'?'quota':'error');
   reset();say(e?.name==='QuotaExceededError'?'存储空间不足，未写入本次恢复。请保留备份。':
    /[\u3400-\u9fff]/.test(e?.message)?e.message:'无法完成。请核对文件是否完整、空间是否足够。',true);
  }finally{
   log?.cancel('declined');
   clear();for(const field of fields)field.disabled=false;busy=false;
  }
 }
 async function save(log){
  reset();log?.at('verify');
  const password=$('packPass').value;
  if(password!==$('packAgain').value)throw Error('两次口令不一致，请重新输入。');
  const scoped=$('packScope').value==='filtered';
  const stale=()=>scoped&&scopeEpoch!==null&&scopeEpoch!==filing.metadataEpoch;
  const changed='台账已变动，请返回台账重新核对筛选范围后再备份。';
  if(stale()){log?.cancel('changed');return say(changed,true)}
  if(project&&!scoped&&!confirm('当前筛选项目为“'+project+'”。选择“全部留档”将同时备份其他项目的原稿、照片和跟进依据。确认备份全部项目？'))return say('已取消。');
  if(!password&&!confirm('备份含原件、照片和跟进依据。留空口令将保存未加密的文件，仅适合由你保管的位置。继续吗？'))return say('已取消。');
  say('正在读取台账…');
  log?.at('pack');
  const {file,data,count}=await archivePack.pack(scoped?filtered:null,password,progress,scoped?scopeSnapshot:null);
  if(stale()){log?.cancel('changed');return say(changed,true)}
  const name='发文台账-'+dispatchRules.local().replace(/[-:]/g,'')+(password?'-加密':'')+'.letterpack';
  say('正在准备保存…');
  log?.at('save');
  // Assembly and delivery are different outcomes. The file bridge records
  // the save/cancel/failure without conflating a failed write and a cancel.
  const task=download(file,name);
  log?.ok(task?'requested':'download');
  const saved=await task;
  if(saved===false)return say('未保存本次备份。');
  say((saved?'已保存并校验':'已生成，请在下载目录核对')+'　'+count+' 份登记，'+data.length+' 个独立文件，'+(file.size/1048576).toFixed(2)+' MB。');
 }
 async function preview(files,native,log){
  reset();if(!files.length)return;
  say('正在检查文件，请稍候…');
  log?.at('parse');
  pending=native?await archivePack.windows(files,progress):await archivePack.parse(files[0],$('packPass').value,progress);
  log?.at('paint');
  const r=pending.preview;
  say(describe(r)+(r.conflicts.length?'　冲突项将跳过。':''));
  for(const c of r.conflicts.slice(0,25)){
   const box=document.createElement('article');
   for(const [tag,line] of [['strong',c.title+' · '+(c.step?'第 '+c.step+' 次登记':'原始成品')],['p','本机　'+action(c.local)],['p','导入　'+action(c.incoming)]]){
    const n=document.createElement(tag);n.textContent=line;box.append(n);
   }
   $('packDiff').append(box);
  }
  if(r.conflicts.length>25)$('packDiff').append('以上为前 25 条冲突，请分批导入或核对原始登记。');
  $('packRestore').hidden=!(r.added||r.extended||r.repair);
  if($('packRestore').hidden)pending=null;
  log?.ok(r.conflicts.length?'conflict':'complete');
 }
 async function restore(log){
  if(!pending)return;
  if(!confirm('仅恢复核对通过且没有冲突的记录。请确认备份来源可信，发出和销项等内容仍需原始凭据核实。继续吗？'))return;
  const job=pending;reset();
  log?.at('commit');
  const result=await job.restore();log?.ok();
  say('已恢复　'+describe(result)+'。当前编辑稿保持不变。');
 }
 function build(pane){
  home=pane.querySelector('.archivePane');
  panel=document.createElement('section');panel.className='archivePane packPane';panel.hidden=true;
  panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','packTitle');
  panel.innerHTML=`<div class="archiveTitle"><h2 id="packTitle">备份与同步</h2>
   <button type="button" class="link" id="packBack">返回台账</button></div>
   <div class="packContent">
    <section id="packCloud" hidden></section>
    <section>
     <h3>本机备份</h3>
     <p>包含留档的 Word、PDF、群消息、原图、可编辑稿和登记历史。不会打包尚未留档的草稿、系统字体库和协作密钥。</p>
     <div class="packLine"><select id="packScope" aria-label="备份范围"><option value="all">全部留档</option><option value="filtered">当前筛选</option></select>
      <button type="button" id="packSave">保存备份…</button></div>
     <div class="packLine">
      <label>备份口令<input type="password" autocomplete="new-password" maxlength="256" placeholder="留空不加密" id="packPass"></label>
      <label>保存时重复口令<input type="password" autocomplete="new-password" maxlength="256" placeholder="恢复时留空" id="packAgain"></label>
     </div>
     <p>口令至少 10 个字符，遗失后无法找回。加密备份每份上限 256 MB。较大台账可按项目或日期筛选后分批备份。</p>
    </section>
    <section>
     <h3>核对与恢复</h3>
     <p>加密文件请先填写上方口令。先核对文件和登记历史，再确认恢复。重复、较旧和冲突的登记会跳过。</p>
     <div class="packLine">
      <button type="button" id="packSelect">选择备份…</button>
      <button type="button" id="packWin">迁入 Windows 留档…</button>
      <button type="button" class="link" id="packWinFolder">选择 Records 目录…</button>
      <input type="file" hidden id="packFile" accept=".letterpack">
      <input type="file" hidden id="packWinFile" multiple accept=".json,.pdf,.docx">
      <input type="file" hidden id="packFolder" multiple webkitdirectory>
     </div>
     <p>从 Windows 原生版迁入时，请同时选择登记.json、文稿.json 和对应的输出文件。旧版时间按北京时间读取。</p>
    </section>
    <div id="packDiff"></div>
   </div>
   <div class="packResult"><span id="packInfo" role="status"></span><button type="button" class="primary" id="packRestore" hidden>确认恢复</button></div>`;
  pane.append(panel);
  $('packBack').onclick=close;
  $('packSave').onclick=()=>run('BACKUP_MAKE',save);
  $('packRestore').onclick=()=>run('BACKUP_LOAD',restore);
  $('packWinFolder').hidden=!('webkitdirectory' in $('packFolder'))||!!window.webkit?.messageHandlers?.fileStream;
  for(const [id,selector] of [['packSelect','packFile'],['packWin','packWinFile'],['packWinFolder','packFolder']]){
   const input=$(selector);
   $(id).onclick=()=>{input.value='';input.click()};
   input.onchange=()=>{const files=Array.from(input.files);input.value='';run('BACKUP_CHECK',log=>preview(files,id!=='packSelect',log))};
  }
 }
 function open(pane,ids,selectedProject='',queryEpoch=null,snapshot=null){
  if(!panel)build(pane);
  filtered=ids;project=selectedProject;home.hidden=true;panel.hidden=false;
  $('packScope').options[1].text='当前筛选 · '+ids.length+' 份'+(project?' · '+project:'');
  scopeEpoch=queryEpoch;scopeSnapshot=snapshot;
  $('packScope').value=project||scopeEpoch!==null?'filtered':'all';
  panel.querySelector('.packContent').scrollTop=0;
  say('打开文件不会立即改动台账。');$('packBack').focus();
  window.letterVault?.show($('packCloud'));
 }
 function close(){
  if(busy)return say('操作进行中，请稍候。');
  clear();reset();filtered=[];project='';scopeEpoch=null;scopeSnapshot=null;panel.hidden=true;home.hidden=false;
  $('archiveBackup').focus();
 }
 return {open,close,get busy(){return busy},get visible(){return !!panel&&!panel.hidden}};
})();
