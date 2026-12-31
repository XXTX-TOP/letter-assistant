// Closing a proof discards it. Collapsing its panel leaves a single job in
// memory. Only an explicit save can add the verified result to the ledger.
const proofCenter=(()=>{
 let panel,opener,pass=0,busy=false,current=null,imageURL='',drawing=false;
 let job=null,retained=false,watcher;
 const entry=$('layoutProofButton');
 const bridge=()=>window.webkit?.messageHandlers?.layoutProof;
 const open=()=>!!panel?.hasAttribute('open');
 const invalidated='文稿已修改或切换，旧结果已舍弃。请用当前稿件重新核对。';
 const cancelled='已取消，本次未生成校验结果。';
 const node=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el};
 function status(value,level=''){
  const el=$('proofState');
  if(el.dataset.level!==level)el.dataset.level=level;
  if(el.textContent!==value)el.textContent=value;
 }
 const draft=()=>projectUI.active?projectUI.get():getDraft();
 function readyForProof(){
  if(ready()&&projectUI.readyLogos())return true;
  if(open())status($('flash').textContent,'warn');
  return false;
 }
 function stamp(){
  // Never copy photo base64 into another serialization. Exact matches below
  // take the cheap string-identity path on ordinary edits.
  const images=[],data=JSON.stringify(draft(),(key,value)=>{
   if(typeof value==='string'&&value.length>512){images.push(value);return null}
   return value;
  });
  return {revision,stamp:projectUI.stamp,kind:projectUI.kind,data,images};
 }
 function sameVersion(s){
  return s.revision===revision&&s.stamp===projectUI.stamp&&s.kind===projectUI.kind&&!document.body.classList.contains('reading');
 }
 function unchanged(s){
  if(!sameVersion(s))return false;
  const now=stamp();
  return now.data===s.data&&now.images.length===s.images.length&&s.images.every((v,i)=>now.images[i]===v);
 }
 function check(s,id){
  if(pass!==id||!unchanged(s))throw Error(invalidated);
  if(job?.reason)throw Error(job.reason);
 }
 function badge(text='精准校验',level='',tip=''){
  if(entry.textContent!==text)entry.textContent=text;
  if(entry.dataset.state!==level)entry.dataset.state=level;
  if(entry.title!==tip)entry.title=tip;
 }
 function progress(text,detail){
  if(!job||job.reason)return;
  badge(text,'busy',detail);status(detail);
 }
 function stopNative(task){
  if(task.token&&!task.stop){
   const id=task.token;
   task.stop=(async()=>{try{await task.wire.postMessage({op:'cancel',id})}catch(_){}})();
  }
  return task.stop;
 }
 function cancel(reason=cancelled){
  if(!job||job.reason)return;
  job.reason=reason;
  clearInterval(job.poll);
  $('proofCancel').disabled=true;
  const detail=(reason===invalidated?'文稿已变动，旧结果已作废。':'')+'正在停止校验并清理临时副本。办公软件需要先完成当前步骤。';
  status(detail,'warn');badge('停止中…','busy',detail);
  if(job.building)exportThread.cancel();
  stopNative(job);
 }
 function reviewVersion(exact=false){
  const s=job?.s||current?.s;
  if(!s||job?.reason||(exact?unchanged(s):sameVersion(s)))return;
  if(job){cancel(invalidated);return}
  pass++;clear();status(invalidated,'warn');badge('稿件已改','warn',invalidated);
 }
 function watch(){
  clearInterval(watcher);
  // Programmatic switches also update the revision or document type. Do not
  // serialize a large draft on a timer. Recheck actual content at every use.
  watcher=setInterval(()=>reviewVersion(),400);
 }
 function release(viewID){
  if(viewID)bridge()?.postMessage({op:'release',id:viewID}).catch(()=>{});
 }
 function hideImage(){
  if(imageURL)URL.revokeObjectURL(imageURL);
  imageURL='';$('proofImage').removeAttribute('src');$('proofViewer').hidden=true;
 }
 function clear(){
  clearInterval(watcher);
  release(current?.viewID);
  hideImage();
  current=null;
  $('proofResult').replaceChildren();
  $('proofSaves').hidden=true;
  $('proofSavePdf').hidden=$('proofSaveDoc').hidden=$('proofSaveJson').hidden=true;
  $('proofTrial').hidden=true;
  $('proofHelp').textContent='';
  $('proofPageInfo').textContent=$('pages').textContent;
 }
 function lock(on){
  busy=on;
  for(const el of panel.querySelectorAll('.proofScroll button'))el.disabled=on;
  $('proofResult').setAttribute('aria-busy',String(on));
  $('proofMinimize').hidden=!retained;
  $('proofMinimize').disabled=on&&!job;
  $('proofClose').hidden=!!job;
  $('proofClose').disabled=on;
  $('proofCancel').hidden=!job;
  $('proofCancel').disabled=!!job?.reason;
 }
 function collapse(){
  if(!open())return;
  if(panel.close)panel.close();else panel.removeAttribute('open');
  opener?.focus();
 }
 function close(){
  if(!panel)return;
  if(job){collapse();return}
  if(busy)return;
  pass++;retained=false;clear();badge();collapse();
 }
 function init(){
  panel=document.createElement('dialog');
  panel.id='layoutLab';panel.setAttribute('aria-labelledby','proofHeading');panel.setAttribute('aria-modal','true');
  panel.innerHTML='<header><h2 id="proofHeading">精准排版校验</h2><span id="proofPageInfo"></span>'+
   '<button type="button" class="link" id="proofMinimize" hidden>收起，继续编辑</button>'+
   '<button type="button" id="proofCancel" hidden>取消校验</button>'+
   '<button type="button" class="link" id="proofClose">关闭</button></header>'+
   '<div class="proofScroll"><div role="status" aria-live="polite" id="proofState"></div>'+
   '<div class="proofControls" id="proofWordActions" hidden>'+
    '<button type="button" id="proofCount" class="primary" aria-describedby="proofNote">Word 后台核页</button>'+
    '<button type="button" id="proofWord" aria-describedby="proofNote">Word 逐页核对</button></div>'+
   '<div class="proofControls">'+
    '<button type="button" id="proofWps">用 WPS 校验</button>'+
    '<button type="button" id="proofPdf">核对 PDF</button>'+
    '<button type="button" id="proofJson">导入校验报告</button>'+
    '<input id="proofInput" type="file" hidden></div>'+
   '<p id="proofNote" class="hint"></p>'+
   '<section id="proofViewer" hidden aria-label="PDF 实际页面"><div class="proofControls">'+
    '<button id="proofPrevious" type="button">上一页</button><b id="proofPosition"></b>'+
    '<button id="proofNext" type="button">下一页</button><button type="button" class="link" id="proofBack">返回差异</button></div>'+
    '<div class="proofCanvas"><img id="proofImage" alt="实际成品页面"></div></section><div id="proofResult"></div>'+
   '<div id="proofSaves" class="proofBar" hidden>'+
    '<button id="proofTrial" type="button">试排一次</button>'+
    '<button id="proofSavePdf" type="button" class="primary">保存这份 PDF</button>'+
    '<button id="proofSaveDoc" type="button">保存这份 Word</button>'+
    '<button id="proofSaveJson" type="button">保存含正文报告</button></div>'+
   '<p id="proofHelp" class="hint proofHelp"></p></div>';
  document.body.append(panel);
  $('proofCount').onclick=()=>run('wordCount');
  $('proofWord').onclick=()=>run('word');
  $('proofWps').onclick=()=>run('wps');
  $('proofPdf').onclick=()=>choose('pdf');
  $('proofJson').onclick=()=>choose('json');
  $('proofTrial').onclick=()=>{if(current?.result?.trial&&!$('proofTrial').hidden)run(current.engine,null,current)};
  $('proofSavePdf').onclick=()=>save('PDF');
  $('proofSaveDoc').onclick=()=>save('Word');
  $('proofSaveJson').onclick=()=>save('JSON');
  $('proofClose').onclick=close;
  $('proofMinimize').onclick=collapse;
  $('proofCancel').onclick=()=>cancel();
  $('proofPrevious').onclick=()=>pageImage(current.number-1);
  $('proofNext').onclick=()=>pageImage(current.number+1);
  $('proofBack').onclick=()=>{
   const button=current?.opener;
   hideImage();button?.focus();
  };
  panel.addEventListener('cancel',e=>{e.preventDefault();close()});
  window.addEventListener('pagehide',()=>{cancel();close()});
  document.addEventListener('input',()=>{if(job||current)queueMicrotask(()=>reviewVersion())});
  window.addEventListener('keydown',event=>{
   if(!open()||event.isComposing)return;
   if(event.key==='Escape'||event.key==='F1'||((event.ctrlKey||event.metaKey)&&'spebukf'.includes(event.key.toLowerCase()))){
    event.stopImmediatePropagation();event.preventDefault();if(event.key==='Escape')close();
   }
   if(event.key==='Tab'){
    const buttons=Array.from(panel.querySelectorAll('button:not(:disabled),summary')).filter(el=>el.offsetWidth);
    const i=buttons.indexOf(document.activeElement);
    if(i<0||i===(event.shiftKey?0:buttons.length-1)){
     event.preventDefault();buttons[event.shiftKey?buttons.length-1:0]?.focus();
    }
   }
  },true);
 }
 function choose(engine){
  const input=$('proofInput'),id=pass;
  input.accept=engine==='pdf'?'.pdf,application/pdf':'.json,application/json';input.value='';
  input.onchange=()=>{const f=input.files[0];input.value='';if(f&&open()&&id===pass)run(engine,f)};
  input.click();
 }
 function show(){
  if(open()||document.body.classList.contains('reading')||(!retained&&!readyForProof()))return;
  if(!panel)init();
  opener=document.activeElement;
  if(retained){
   reviewVersion(true);
   if(panel.showModal)panel.showModal();else panel.setAttribute('open','');
   $('proofMinimize').focus();return;
  }
  pass++;
  clear();
  lock(false);
  const native=!!bridge();
  for(const id of ['proofWordActions','proofWps','proofPdf'])$(id).hidden=!native;
  $('proofJson').classList.toggle('primary',!native);
  $('proofPageInfo').textContent=$('pages').textContent;
  $('proofNote').textContent=native?
   'Word 只读核对副本，不另存 PDF，不需要为 Word 选择文件夹。首次控制 Word 时，macOS 可能询问自动化权限，文档窗口可能短暂出现。核对时可以继续编辑，改稿后原结果自动作废。WPS 需另选工作目录。':
   '可使用 Word 或 WPS 排版采集加载项，将当前稿件导出的含正文逐页 JSON 导入核对。此版本不直接启动办公软件。';
  status(native?'后台核页只核对总页数。逐页核对还会比对各页正文与落款。检查字体和打印效果请选择已有 PDF。':'当前为模拟排版预览。请选择实际成品进行核对。');
  if(panel.showModal)panel.showModal();else panel.setAttribute('open','');
  panel.querySelector('.proofScroll').scrollTop=0;
  $(native?'proofCount':'proofJson').focus();
 }
 async function pageImage(number,button){
  if(drawing||!current?.viewID||number<1||number>current.result.total)return;
  const v=current,id=pass;
  drawing=true;
  if(button)v.opener=button;
  try{
   check(v.s,id);
   const reply=await bridge().postMessage({op:'page',id:v.viewID,number});
   if(!/^[a-f0-9-]{36}$/i.test(reply?.token))throw Error();
   const response=await fetch('letterfile://local/preview/'+reply.token,{credentials:'omit'});
   if(!response.ok)throw Error();
   const png=await response.blob();
   check(v.s,id);
   if(v!==current||png.type!=='image/png'||!png.size)throw Error();
   hideImage();
   imageURL=URL.createObjectURL(png);v.number=number;
   $('proofImage').src=imageURL;$('proofImage').alt='实际成品第 '+number+' 页';
   $('proofPosition').textContent='PDF 第 '+number+' / '+v.result.total+' 页';
   $('proofPrevious').disabled=number===1;
   $('proofNext').disabled=number===v.result.total;
   $('proofViewer').hidden=false;
   if(open()){$('proofBack').focus();$('proofViewer').scrollIntoView({block:'start'})}
  }catch(e){
   if(open()&&id===pass){
    if(!unchanged(v.s)){clear();status(invalidated,'error')}
    else status('无法显示此页。成品预览在闲置五分钟后释放，请重新校验。','warn');
   }
  }finally{drawing=false}
 }
 function details(parent,r,name){
  const el=node('details',''),font=r.font;
  const words=r.empty?'文字不足':r.same?'文字一致':'文字或分页有差异';
  const faces=font?.unverified?'字体待核（有未验行）':font?.mixed||font?.alternate?'字体待核':
   font?.seen?'字体记录未见异常':'字体未检查';
  const flags=[words,faces];
  if(r.size===false)flags.push('纸型');
  if(r.footer==='unknown')flags.push('页码');
  if(r.breaks?.different)flags.push('换行');
  el.append(node('summary','第 '+r.page+' 页　'+flags.join(' · ')));
  const info=(label,text)=>{
   const row=node('div','');row.className='proofRow';
   row.append(node('span',label),node('span',text));el.append(row);
  };
  info('文字核对',words);
  info('字体核对',faces);
  if(font?.mixed){
   info('混用情况',font.mixed+' 行混用字体，本页另见 '+font.mixedNames.join('、')+'。');
   // This is a report row after filtering, not a Word line or a glyph offset.
   if(font.firstMixedRow)info('首次混用','本页第 '+font.firstMixedRow+' 条提取记录（不计空行和已识别的页码），无法定位到具体字符。');
  }
  if(font?.unverified)info('未验原因','部分正文缺少有效的字体记录，或提取行无法可靠对齐。');
  if(font?.alternate)info('未检出',font.alternate+' 行未检出指定字体，记录中另见 '+font.names.join('、')+'。');
  const edge=p=>p?('首「'+(p.first||'空')+'」　末「'+(p.last||'空')+'」'):'无此页';
  info('预览',edge(r.expected));info(name,edge(r.actual));
  const d=r.difference;
  if(d)info('首处差异','本页第 '+d.at+' 字起，预览「'+(d.expected||'页末')+'」，成品「'+(d.actual||'页末')+'」。');
  const line=r.breaks?.first;
  if(line)info('正文换行','第 '+line.line+' 行，预览「'+line.expected+'」，成品「'+line.actual+'」。');
  if(r.breaks&&!line)info('正文换行',r.breaks.expected+' 行相符');
  if(r.footer==='ok')info('页码','页底文字相符');
  if(current?.viewID&&r.actual){
   const b=node('button','查看成品第 '+r.page+' 页');
   b.className='link';b.type='button';b.onclick=()=>pageImage(r.page,b);el.append(b);
  }
  parent.append(el);return el;
 }
 // A page count is not a comparison of individual pages. Keep only the
 // revision to invalidate the result, never a document or a save handle.
 function paintCount(s,expected,actual){
  clear();current={s,engine:'wordCount'};
  const same=actual===expected;
  const summary='Word '+actual+' 页 · 预览 '+expected+' 页 · 总页数'+(same?'相同':'不同');
  $('proofPageInfo').textContent='仅核对总页数';
  status(summary+'。未核对每行的文字和字体，也未检查落款和图片。',same?'':'warn');
  $('proofHelp').textContent=(same?'页数相同仍可能有换行或分页差异。':'')+
   '本次未生成 PDF。如需逐页检查，请选择“Word 逐页核对”或核对已有 PDF。';
  badge(same?'页数相同':'页数不同',same?'':'warn',summary+'。仅比较总页数，点此查看详情。');
  panel.querySelector('.proofScroll').scrollTop=0;
 }
 function paint(value){
  clear();current=value;
  const {report,result:r,engine,trial,preview}=value,actual=engine==='word'||engine==='wps';
  $('proofPageInfo').textContent='预览 '+preview.pages.length+' 页';
  const title=actual?report.engine+(report.version?' '+report.version:''):engine==='pdf'?'所选 PDF':'导入报告（'+report.engine+'）';
  const label=r.pagesMatch?'逐页文字相符':r.sameText?'分页需复核':'文字需复核';
  const lead=trial?'已试排 1 次，落款段前距为 6 磅。':'';
  const fontHint=r.substituted||r.mixedFontLines||r.unverifiedFontPages?' · 字体待核':'';
  status(lead+title+' · '+r.total+' 页 · '+label+fontHint+(r.firstPage?' · 请看第 '+r.firstPage+' 页':''),
   r.warnings.length?'warn':'good');
  const root=$('proofResult'),list=node('ul','');
  if(r.warnings.length){
   for(const warning of r.warnings)list.append(node('li',warning));
   root.append(list);
  }
  const verified=[];
  if(r.sign?.page){
   verified.push('落款在第 '+r.sign.page+' 页');
   if(r.sign.drift!=null)verified.push('各行中心最大偏差 '+r.sign.drift.toFixed(2)+' 磅');
  }
  if(r.fontLines)verified.push('可比正文 '+r.fontLines+' 行');
  if(verified.length)root.append(node('small',verified.join(' · ')));
  const rows=node('div','');
  for(const row of r.results){
   const el=details(rows,row,engine==='json'?'报告':actual?(engine==='word'?'Word':'WPS'):'PDF');
   if(row.page===(r.firstPage||1))el.open=true;
  }
  root.append(rows);
  const retry=actual&&!trial&&r.trial;
  $('proofTrial').hidden=!retry;
  $('proofTrial').textContent='缩小落款间距并试排一次';
  const canSave=actual&&r.pagesMatch&&r.results.every(v=>v.size!==false&&v.footer!=='unknown')&&!r.sign?.split&&(!trial||!r.warnings.length);
  $('proofSaveDoc').hidden=!canSave;
  $('proofSavePdf').hidden=!canSave||!value.pdf;
  $('proofSaveJson').hidden=engine==='json';
  $('proofSaves').hidden=engine==='json';
  const help=[engine==='word'?'Word 只读核对了每页的非空白正文和落款位置。未检查字体、页眉页脚或行坐标。检查打印效果请另选已有 PDF。':r.physical?'按页核对非空白文字、纸型与可识别页码。':'外部数据只比对非空白正文和页边界，未验证文件来源、页眉、页脚和字体。'];
  if(r.physical&&!r.fontLines)help.push('未取得可比正文的字体证据。');
  if(preview.images)help.push('请另行核对图片、表格与印章位置。');
  if(actual&&!canSave)help.push('本次结果供检查，未写入发文台账。');
  if(retry)help.push('仅最后一页多出整组落款，可将段前距从 26 磅调整为 6 磅并重新核对。');
  if(trial)help.push('原稿和草稿的间距保持不变。校正只体现在另存的成品。');
  if(engine!=='json')help.push('报告含全文，请只在本地妥善保存。');
  $('proofHelp').textContent=help.join('');
  panel.querySelector('.proofScroll').scrollTop=0;
 }
 async function readFile(file){
  if(!file.size||file.size>24*1024*1024)throw Error('请使用 24 MiB 以内的 JSON 报告。');
  try{return JSON.parse(await file.text())}catch(_){throw Error('无法读取排版报告，请选择加载项导出的 JSON 文件。')}
 }
 function followNative(task,label){
  const count=task.engine==='wordCount';
  let asking=false;
  task.poll=setInterval(async()=>{
   if(asking||!task.token||task.reason)return;
   asking=true;
   try{
    const reply=await task.wire.postMessage({op:'progress',id:task.token});
    if(job!==task||!task.token||task.reason)return;
    const {phase,done,total}=reply;
    if(phase==='office'&&count)progress('Word 核页中','正在等待本机 Word 统计总页数…');
    else if(phase==='office')progress(label+' 排版中','正在等待本机 '+label+' 完成排版…');
    else if(phase==='preparing')progress('校验中…','正在核实临时副本…');
    else if(phase==='verifying')progress('复核中…',count?'正在核实 Word 返回的页数…':'正在核对 PDF 和页数…');
    else if(Number.isInteger(done)&&Number.isInteger(total)&&total>0&&done>=0&&done<=total){
     if(phase==='reading'&&!count)progress('第 '+done+'/'+total+' 页','正在读取 PDF 第 '+done+' 页，共 '+total+' 页。');
     if(phase==='upload')progress('传送 '+Math.floor(done*100/total)+'%','正在把本次副本传给本机校验程序…');
    }
   }catch(_){}finally{asking=false}
  },450);
 }
 // Use the same binary stream as a regular save. Only this job can stop
 // its upload or the subsequent Office task. No timers launch either app.
 async function transfer(task,input,engine){
  const count=engine==='wordCount',label=engine==='word'||count?'Word':engine==='wps'?'WPS':'PDF';
  const {s,id,wire}=task;
  const channel={async postMessage(message){
   if(message.op==='cancel')return stopNative(task);
   if(task.reason||!sameVersion(s))throw Error(task.reason||invalidated);
   if(message.op==='commit'){
    check(s,id);
    if(count)progress('Word 核页中','正在等待本机 Word 统计总页数…');
    else progress(label+' 校验中','正在等待本机 '+label+' 完成校验…');
   }
   const reply=await wire.postMessage(message);
   if(message.op==='begin'&&reply?.id){
    task.token=reply.id;
    if(task.reason||!sameVersion(s)){
     await stopNative(task);throw Error(task.reason||invalidated);
    }
    if(reply.progress)followNative(task,label);
    progress('传送中…','正在把本次副本传给本机校验程序…');
   }
   return reply;
  }};
  try{return await streamNative(channel,input,{engine})}
  finally{clearInterval(task.poll);task.token=''}
 }
 async function nativeResult(engine,input,id,s){
  if(!job.wire)throw Error('本版本请导入加载项采集的 JSON 报告。');
  if(input.size>128*1024*1024)throw Error('本次文件超过 128 MiB，请分段核对。');
  const response=await transfer(job,input,engine);
  if(response?.cancelled)throw Error(cancelled);
  const viewID=response?.viewID;
  try{
   check(s,id);
   if(engine==='word'||engine==='wordCount'){
    progress('复核中…','正在核实 Word 返回的分页…');
    let r;
    try{if(typeof response?.report==='string')r=JSON.parse(response.report)}catch(_){}
    if(engine==='word'&&r?.format==='letter-layout/v1'){
     if(r.engine!=='Microsoft Word'||r.source!=='local-ranges'||r.inputSHA256!==await filing.digest(input)||
        response.token!==undefined||viewID!==undefined||r.pdfSHA256!==undefined)
      throw Error('未收到与本次文稿对应的只读分页结果，请重新核对。');
     return {report:r};
    }
    if(r?.format!=='letter-word-count/v1'||r.engine!=='Microsoft Word'||r.source!=='local-statistics'||
       (r.version!==undefined&&typeof r.version!=='string')||!Number.isInteger(r.pageCount)||r.pageCount<1||r.pageCount>250||
       response.token!==undefined||viewID!==undefined)
     throw Error('未取得有效的 Word 总页数，请重新核页。');
    if(typeof r.inputSHA256!=='string'||!/^[a-f0-9]{64}$/i.test(r.inputSHA256)||r.inputSHA256.toLowerCase()!==await filing.digest(input))
     throw Error('页数与本次 Word 副本不对应，请重新核页。');
    return {pageCount:r.pageCount};
   }
  progress('复核中…','正在核对成品和校验报告…');
  const report=JSON.parse(response.report);
  if(report.engine!==({wps:'WPS',pdf:'PDF'})[engine]||
     report.source!==(engine==='pdf'?'PDFKit':'local-pdf')||report.inputSHA256!==await filing.digest(input))
   throw Error('本次输入和实际排版的文件不一致，无法确认结果。');
  if(engine==='pdf'){
   if(report.inputSHA256!==report.pdfSHA256)throw Error('PDF 已发生变化。');
   return {report,viewID};
  }
  if(!/^[a-f0-9-]{36}$/i.test(response.token))throw Error('未获得可核验的成品。');
  check(s,id);
  const out=await fetch('letterfile://local/proof/'+response.token,{credentials:'omit'});
  if(!out.ok)throw Error('成品已过期，请重新核对。');
  const pdf=await out.blob();
  if(!pdf.size||await filing.digest(pdf)!==report.pdfSHA256)throw Error('PDF 与排版报告不一致，本次校验已作废。');
  check(s,id);
  return {report,pdf,viewID};
  }catch(e){release(viewID);throw e}
 }
 async function run(engine,file=null,prior=null){
  if(busy||!open()||!readyForProof())return;
  const id=++pass,trial=!!prior,count=engine==='wordCount';
  const log=globalThis.letterLog?.operation?.(engine==='wps'?'PROOF_WPS':count||engine==='word'?'PROOF_WORD':'PROOF_PDF');
  job={id,wire:bridge(),engine};retained=true;
  lock(true);clear();progress('准备中…','正在读取当前稿件的预览…');
  try{
   const s=job.s=prior?.s||stamp();
   check(s,id);watch();
   const native=count||engine==='word'||engine==='wps';
   if(trial&&(count||!prior.result?.trial||prior.trial||!native))throw Error('本次校验不能继续试排。');
   await songReady;check(s,id);
   if(native&&!await personalFonts.ready(false,draft()))throw Error(cancelled);
   await document.fonts.ready;check(s,id);
   let m;
   log?.at('verify');
   if(projectUI.active){
    m=projectUI.check(false);
    if(!m)throw Error($('report').textContent||'请先检查左侧填写内容。');
   }else{
    m=letterTools.prepare(getDraft()).m;
    previewSync.cancel();render('',m);
    const problems=reviewLayout(m);
    if(problems.length)throw Error(problems[0]);
   }
   // Counting does not need ranges, line coordinates, or font evidence.
   const preview=count?null:proofSnapshot(m);
   const expected=count?$('sheets').querySelectorAll('.paper').length:preview.pages.length;
   if(expected<1||expected>250)throw Error('一次请核对 1 到 250 页。');
   $('proofPageInfo').textContent='预览 '+expected+' 页';
   if(trial)m={...m,proofCompact:true};
   if(native&&m.embed&&!nativeSong&&!fontProof.fallbackAccepted()){
    if(!confirm('没有加载可嵌入的 SimSun 宋体，使用内置备用宋体 Letter Song 生成本次副本吗？'))throw Error(cancelled);
   }
   check(s,id);
   let doc=null;
   if(native){
    collapse();
    progress('生成副本…','正在生成临时 Word 副本…');
    log?.at('copy');job.building=true;
    try{doc=await docx(m)}finally{job.building=false}
   }else progress('校验中…','正在核对所选文件…');
   check(s,id);
   if(!readyForProof())throw Error($('flash').textContent);
   if(engine==='wps')progress('选择目录','请为 WPS 选择可读写的临时目录。');
   log?.at(native?'paginate':'read');
   const value=engine==='json'?{report:await readFile(file)}:await nativeResult(engine,doc||file,id,s);
   try{
    check(s,id);
    log?.at('compare');
    if(count||value.pageCount){
     paintCount(s,expected,value.pageCount);
     if(!count)$('proofHelp').textContent='Word 只返回了总页数，没有完整的逐页文字。请使用已有 PDF 核对细节。';
     watch();log?.ok(expected===value.pageCount?'complete':'review');return;
    }
    const result=layoutCheck.compare(preview,value.report);
    log?.at('paint');
    paint({...value,s,engine,m,doc,preview,result,trial});
    watch();
    badge(result.warnings.length?'查看差异':'查看结果',result.warnings.length?'warn':'done','查看本次精准排版校验');
    log?.ok(result.warnings.length?'review':'complete');
   }catch(error){release(value.viewID);throw error}
  }catch(e){
   if(pass===id){
    clear();
    const error=typeof e==='string'?e:e?.message;
    const detail=error?.includes('未能完全清理')?error:job.reason||(e?.name==='AbortError'?cancelled:error);
    const stopped=detail===cancelled,stale=detail===invalidated;
    if(stale||stopped)log?.cancel(stale?'changed':'cancel');else log?.fail();
    status(detail||'本次无法取得实际版式，请使用同一稿件导出的 PDF 或 JSON 复核。',stale?'warn':stopped?'':'error');
    badge(stale?'稿件已改':stopped?'已取消':'查看提示',stopped?'':'warn','查看本次精准排版校验');
   }
  }finally{log?.cancel('changed');job=null;lock(false)}
 }
 async function save(output){
  if(busy||!current?.result||!open()||!readyForProof())return;
  const id=pass,{m,doc,pdf,s,result,trial,report}=current;
  lock(true);
  try{
   check(s,id);
   const base=Array.from(String(m.subject||m.title||projectUI.kind||'工作联系函')).slice(0,44).join('').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');
   const name=base+(trial?'-落款间距6磅':'')+'-'+(report.engine==='Microsoft Word'?'Word':report.engine);
   if(output==='JSON'){
    if(!confirm(result.physical?'排版报告含正文、字体和逐行坐标。确认保存到本机吗？':'排版报告含每页的正文。确认保存到本机吗？'))return;
    check(s,id);
    await download(new Blob([JSON.stringify(report)],{type:'application/json'}),name+'-排版报告.json');return;
   }
   if(!doc||!result.pagesMatch||$('proofSaveDoc').hidden||output==='PDF'&&(!pdf||$('proofSavePdf').hidden))return;
   if(result.warnings.length&&!confirm('仍有排版提示，请核实后再发出。是否另存本次核对的文件？'))return;
   const d=draft();
   if(!documentCheck.inspect(d,m,true))return;
   check(s,id);
   const filename=name+(output==='Word'?'.docx':'.pdf');
   const ok=await download(output==='Word'?doc:pdf,filename,'',filing.prepare(d,m,filename,output));
   if(open()&&id===pass)status(ok?'成品已保存。请在发文台账核对记录。':'已取消或未完成保存，校验结果仍保留。',ok?'good':'warn');
  }catch(e){if(open()&&id===pass){clear();status(e.message||'未完成保存，请重新校验。','error')}}
  finally{lock(false)}
 }
 entry.onclick=show;
 entry.setAttribute('aria-live','polite');
 return {show,close,cancel:()=>cancel(),get active(){return open()},get busy(){return busy}};
})();
