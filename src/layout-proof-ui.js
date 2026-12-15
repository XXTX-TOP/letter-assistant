// A proof is private to this one dialog. An export becomes a filing only
// through the same native save/readback acknowledgement as a regular Word.
const proofCenter=(()=>{
 let panel,opener,pass=0,busy=false,current=null,imageURL='',drawing=false;
 const bridge=()=>window.webkit?.messageHandlers?.layoutProof;
 const open=()=>!!panel?.hasAttribute('open');
 const invalidated='校验期间文稿已修改或切换，旧结果已舍弃。请重新核对。';
 const node=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el};
 const status=(value,level='')=>{const el=$('proofState');el.dataset.level=level;el.textContent=value};
 const draft=()=>projectUI.active?projectUI.get():getDraft();
 function stamp(){
  // Never copy photo base64 into another serialization. Exact matches below
  // take the cheap string-identity path on ordinary edits.
  const images=[],data=JSON.stringify(draft(),(key,value)=>{
   if(typeof value==='string'&&value.length>512){images.push(value);return null}
   return value;
  });
  return {revision,stamp:projectUI.stamp,kind:projectUI.kind,data,images};
 }
 function unchanged(s){
  if(s.revision!==revision||s.stamp!==projectUI.stamp||s.kind!==projectUI.kind||document.body.classList.contains('reading'))return false;
  const now=stamp();
  return now.data===s.data&&now.images.length===s.images.length&&s.images.every((v,i)=>now.images[i]===v);
 }
 function check(s,id){
  if(!open()||pass!==id||!unchanged(s))throw Error(invalidated);
 }
 function release(viewID){
  if(viewID)bridge()?.postMessage({op:'release',id:viewID}).catch(()=>{});
 }
 function hideImage(){
  if(imageURL)URL.revokeObjectURL(imageURL);
  imageURL='';$('proofImage').removeAttribute('src');$('proofViewer').hidden=true;
 }
 function clear(){
  release(current?.viewID);
  hideImage();
  current=null;
  $('proofResult').replaceChildren();
  $('proofSaves').hidden=true;
  $('proofTrial').hidden=true;
  $('proofHelp').textContent='';
 }
 function lock(on){
  busy=on;
  for(const el of panel.querySelectorAll('button:not(#proofClose)'))el.disabled=on;
  panel.setAttribute('aria-busy',String(on));
 }
 function close(){
  if(!open())return;
  pass++;clear();
  if(panel.close)panel.close();else panel.removeAttribute('open');
  opener?.focus();
 }
 function init(){
  panel=document.createElement('dialog');
  panel.id='layoutLab';panel.setAttribute('aria-labelledby','proofHeading');panel.setAttribute('aria-modal','true');
  panel.innerHTML='<header><h2 id="proofHeading">精准排版校验</h2><span id="proofPageInfo"></span><button type="button" class="link" id="proofClose">关闭</button></header>'+
   '<div class="proofScroll"><div role="status" aria-live="polite" id="proofState"></div>'+
   '<div class="proofControls">'+
    '<button type="button" id="proofWord" class="primary">用 Word 校验</button>'+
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
  $('proofWord').onclick=()=>run('word');
  $('proofWps').onclick=()=>run('wps');
  $('proofPdf').onclick=()=>choose('pdf');
  $('proofJson').onclick=()=>choose('json');
  $('proofTrial').onclick=()=>run(current.engine,null,current);
  $('proofSavePdf').onclick=()=>save('PDF');
  $('proofSaveDoc').onclick=()=>save('Word');
  $('proofSaveJson').onclick=()=>save('JSON');
  $('proofClose').onclick=close;
  $('proofPrevious').onclick=()=>pageImage(current.number-1);
  $('proofNext').onclick=()=>pageImage(current.number+1);
  $('proofBack').onclick=()=>{
   const button=current?.opener;
   hideImage();button?.focus();
  };
  panel.addEventListener('cancel',e=>{e.preventDefault();close()});
  window.addEventListener('pagehide',close);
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
  if(open()||!ready()||document.body.classList.contains('reading'))return;
  if(!panel)init();
  if(busy){notify('上一次校验正在结束，完成后即可重新打开。');return}
  pass++;opener=document.activeElement;
  clear();
  const native=!!bridge();
  for(const id of ['proofWord','proofWps','proofPdf'])$(id).hidden=!native;
  $('proofJson').classList.toggle('primary',!native);
  $('proofPageInfo').textContent=$('pages').textContent;
  $('proofNote').textContent=native?
   '只处理本次生成的临时副本。Word 首次需要自动化授权，WPS 请选它能读写的本地文件夹。也可直接选取已有 PDF 或含正文的逐页 JSON。':
   '可使用 Word 或 WPS 排版采集加载项，将当前稿件导出的含正文逐页 JSON 导入核对。此版本不直接启动办公软件。';
  status('当前为模拟排版预览。请选择实际成品进行核对。');
  if(panel.showModal)panel.showModal();else panel.setAttribute('open','');
  panel.querySelector('.proofScroll').scrollTop=0;
  $(native?'proofWord':'proofJson').focus();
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
   $('proofBack').focus();$('proofViewer').scrollIntoView({block:'start'});
  }catch(e){
   if(open()&&id===pass){
    if(!unchanged(v.s)){clear();status(invalidated,'error')}
    else status('无法显示此页。成品预览在闲置五分钟后释放，请重新校验。','warn');
   }
  }finally{drawing=false}
 }
 function details(parent,r,name){
  const el=node('details',''),flags=[];
  if(!r.same)flags.push('文字或分页有差异');else if(r.empty)flags.push('文字不足');
  if(r.size===false)flags.push('纸型');
  if(r.footer==='unknown')flags.push('页码');
  if(r.breaks?.different)flags.push('换行');
  if(r.font?.alternate)flags.push('字体');
  el.append(node('summary','第 '+r.page+' 页　'+(flags.join('、')||'逐页文字相符')));
  const info=(label,text)=>{
   const row=node('div','');row.className='proofRow';
   row.append(node('span',label),node('span',text));el.append(row);
  };
  const edge=p=>p?('首「'+(p.first||'空')+'」　末「'+(p.last||'空')+'」'):'无此页';
  info('预览',edge(r.expected));info(name,edge(r.actual));
  const d=r.difference;
  if(d)info('首处差异','本页第 '+d.at+' 字起，预览「'+(d.expected||'页末')+'」，成品「'+(d.actual||'页末')+'」。');
  const line=r.breaks?.first;
  if(line)info('正文换行','第 '+line.line+' 行，预览「'+line.expected+'」，成品「'+line.actual+'」。');
  if(r.font?.alternate)info('成品字体',r.font.names.join('、'));
  if(r.breaks&&!line)info('正文换行',r.breaks.expected+' 行相符');
  if(r.footer==='ok')info('页码','页底文字相符');
  if(current?.viewID&&r.actual){
   const b=node('button','查看成品第 '+r.page+' 页');
   b.className='link';b.type='button';b.onclick=()=>pageImage(r.page,b);el.append(b);
  }
  parent.append(el);return el;
 }
 function paint(value){
  clear();current=value;
  const {report,result:r,engine,trial,preview}=value,actual=engine==='word'||engine==='wps';
  const title=actual?report.engine+(report.version?' '+report.version:''):engine==='pdf'?'所选 PDF':'导入报告（'+report.engine+'）';
  const label=r.pagesMatch?'逐页文字相符':r.sameText?'分页需复核':'文字需复核';
  const lead=trial?'已试排 1 次，落款段前距为 6 磅。':'';
  status(lead+title+' · '+r.total+' 页 · '+label+(r.firstPage?' · 请看第 '+r.firstPage+' 页':''),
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
  $('proofSavePdf').hidden=$('proofSaveDoc').hidden=!canSave;
  $('proofSaveJson').hidden=engine==='json';
  $('proofSaves').hidden=engine==='json';
  const help=[r.physical?'按页核对非空白文字、纸型与可识别页码。':'外部数据只比对非空白正文和页边界，未验证文件来源、页眉、页脚和字体。'];
  if(r.physical&&!r.fontLines)help.push('未取得可比正文的字体证据。');
  if(preview.images)help.push('请另行核对图片、表格与印章位置。');
  if(actual&&!canSave)help.push('本次结果供检查，未写入发文台账。');
  if(retry)help.push('仅最后一页多出整组落款，可将段前距从 26 磅调整为 6 磅并重新核对。');
  if(trial)help.push('原稿和草稿的间距保持不变。校正只体现在另存的成品。');
  if(engine!=='json')help.push('报告含全文和行坐标，请只在本地妥善保存。');
  $('proofHelp').textContent=help.join('');
  panel.querySelector('.proofScroll').scrollTop=0;
 }
 async function readFile(file){
  if(!file.size||file.size>24*1024*1024)throw Error('请使用 24 MiB 以内的 JSON 报告。');
  try{return JSON.parse(await file.text())}catch(_){throw Error('无法读取排版报告，请选择加载项导出的 JSON 文件。')}
 }
 async function nativeResult(engine,input,id,s){
  if(!bridge())throw Error('本版本请导入加载项采集的 JSON 报告。');
  if(input.size>128*1024*1024)throw Error('本次文件超过 128 MiB，请分段核对。');
  const response=await streamNative(bridge(),input,{engine});
  if(response?.cancelled)throw Error('已取消，本次未生成校验结果。');
  const viewID=response?.viewID;
  try{
   check(s,id);
  const report=JSON.parse(response.report);
  if(report.engine!==({word:'Microsoft Word',wps:'WPS',pdf:'PDF'})[engine]||
     report.source!==(engine==='pdf'?'PDFKit':'local-pdf')||report.inputSHA256!==await filing.digest(input))
   throw Error('本次输入和实际排版的文件不一致，无法确认结果。');
  if(engine==='pdf'){
   if(report.inputSHA256!==report.pdfSHA256)throw Error('PDF 已发生变化。');
   return {report,viewID};
  }
  if(!/^[a-f0-9-]{36}$/i.test(response.token))throw Error('未获得可核验的成品。');
  const out=await fetch('letterfile://local/proof/'+response.token,{credentials:'omit'});
  if(!out.ok)throw Error('成品已过期，请重新核对。');
  const pdf=await out.blob();
  if(!pdf.size||await filing.digest(pdf)!==report.pdfSHA256)throw Error('PDF 与排版报告不一致，本次校验已作废。');
  check(s,id);
  return {report,pdf,viewID};
  }catch(e){release(viewID);throw e}
 }
 async function run(engine,file=null,prior=null){
  if(busy||!open()||!ready())return;
  const id=++pass,trial=!!prior;
  lock(true);clear();status('正在读取当前稿件的预览…');
  try{
   const s=prior?.s||stamp();
   check(s,id);
   const native=engine==='word'||engine==='wps';
   if(trial&&(!prior.result.trial||prior.trial||!native))throw Error('本次校验不能继续试排。');
   await songReady;
   if(native&&!await personalFonts.ready(false,draft()))throw Error('已取消本次校验。');
   await document.fonts.ready;check(s,id);
   let m;
   if(projectUI.active){
    m=projectUI.check(false);
    if(!m)throw Error($('report').textContent||'请先检查左侧填写内容。');
   }else{
    m=letterTools.prepare(getDraft()).m;
    cancelAnimationFrame(renderTimer);render('',m);
    const problems=reviewLayout(m);
    if(problems.length)throw Error(problems[0]);
   }
   const preview=proofSnapshot(m);
   $('proofPageInfo').textContent='预览 '+preview.pages.length+' 页';
   if(trial)m={...m,proofCompact:true};
   if(native&&m.embed&&!nativeSong&&!allowFallback){
    if(!confirm('没有加载可嵌入的 SimSun 宋体，使用内置备用宋体 Letter Song 生成本次副本吗？'))throw Error('已取消本次校验。');
   }
   check(s,id);
   status(native?'正在生成临时 Word 副本…':'正在核对所选文件…');
   const doc=native?await docx(m):null;
   check(s,id);
   if(native)status('正在等待本机 '+(engine==='word'?'Word':'WPS')+' 完成排版…');
   const value=engine==='json'?{report:await readFile(file)}:await nativeResult(engine,doc||file,id,s);
   check(s,id);
   try{
    const result=layoutCheck.compare(preview,value.report);
    paint({...value,s,engine,m,doc,preview,result,trial});
   }catch(error){release(value.viewID);throw error}
  }catch(e){
   if(open()&&pass===id){
    clear();
    const detail=typeof e==='string'?e:e?.message;
    status(detail||'本次无法取得实际版式，请使用同一稿件导出的 PDF 或 JSON 复核。','error');
   }
  }finally{lock(false)}
 }
 async function save(output){
  if(busy||!current||!open())return;
  const id=pass,{m,doc,pdf,s,result,trial,report}=current;
  lock(true);
  try{
   check(s,id);
   const base=Array.from(String(m.subject||m.title||projectUI.kind||'工作联系函')).slice(0,44).join('').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');
   const name=base+(trial?'-落款间距6磅':'')+'-'+(report.engine==='Microsoft Word'?'Word':report.engine);
   if(output==='JSON'){
    if(!confirm('排版报告含正文、字体和逐行坐标。确认保存到本机吗？'))return;
    check(s,id);
    await download(new Blob([JSON.stringify(report)],{type:'application/json'}),name+'-排版报告.json');return;
   }
   if(!doc||!pdf||!result.pagesMatch||$('proofSavePdf').hidden)return;
   if(result.warnings.length&&!confirm('仍有排版提示，请核实后再发出。是否按本次实际版式另存？'))return;
   const d=draft();
   if(!documentCheck.inspect(d,m,true))return;
   check(s,id);
   const filename=name+(output==='Word'?'.docx':'.pdf');
   const ok=await download(output==='Word'?doc:pdf,filename,'',filing.prepare(d,m,filename,output));
   if(open()&&id===pass)status(ok?'成品已保存。请在发文台账核对记录。':'已取消或未完成保存，校验结果仍保留。',ok?'good':'warn');
  }catch(e){if(open()&&id===pass){clear();status(e.message||'未完成保存，请重新校验。','error')}}
  finally{lock(false)}
 }
 $('layoutProofButton').onclick=show;
 return {show,close,get active(){return open()},get busy(){return busy}};
})();
