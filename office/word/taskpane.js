'use strict';
(function(){
 const id=k=>document.getElementById(k);
 const urls=[];
 let stopped=false;
 function clear(){
  id('results').hidden=true;
  id('stats').textContent='';
  id('alerts').replaceChildren();id('signatures').replaceChildren();
  id('downloads').replaceChildren();
  for(const u of urls)URL.revokeObjectURL(u);
  urls.length=0;
 }
 function resetOptions(){id('include').checked=id('pdf').checked=id('xml').checked=false}
 function save(label,file,name){
  const el=document.createElement('a');
  const href=URL.createObjectURL(file);
  urls.push(href);el.href=href;el.textContent=label;el.download=name;
  id('downloads').appendChild(el);
 }
 function status(message){id('status').textContent=message}
 function show({report,file,xml}){
  const findings=[...report.warnings],visible=report.paragraphs.filter(p=>p.role!=='empty');
  const spans=visible.filter(p=>p.pages.length>1);
  id('stats').textContent=(report.pageCount===null?'页数未取得':report.pageCount+' 页')+' · '+report.paragraphs.length+' 段'+(report.pageCount===null?'':' · '+spans.length+' 段跨页');
  if(report.pageCount!==null){
   const checked=new Set();
   const notes=[];
   for(const {first,last,pages,state} of report.signatures||[]){
    for(let i=first;i<=last;i++)checked.add(i-1);
    const where=first===last?'第 '+first+' 段':'第 '+first+'–'+last+' 段';
    const line=document.createElement('div');
    line.dataset.signState=state;
    if(state==='together')line.textContent='落款同页 · 第 '+pages[0]+' 页（'+where+'）';
    else if(state==='split')line.textContent='落款跨第 '+pages[0]+'–'+pages.at(-1)+' 页，请核对'+where+'的署名和日期。';
    else if(state==='isolated')line.textContent='第 '+pages[0]+' 页疑似只有落款，请核对前页余量及本页附图。';
    else line.textContent=where+'的落款和页面文字不一致，请在 Word 中核对。';
    notes.push(line);
   }
   id('signatures').replaceChildren(...notes);
   if(!report.signatures?.length)findings.push('未识别到完整的署名和日期，落款位置待核对。');
   for(let i=0;i<visible.length-1;i++){
    const p=visible[i],next=visible[i+1];
    if(p.pages[p.pages.length-1]===next.pages[0])continue;
    if(/^(?:title|subject|heading[1-4])$/.test(p.role))findings.push('第 '+(p.index+1)+' 段疑似标题与下段分离。');
    if(!checked.has(p.index)&&p.role==='signature'&&['signature','date'].includes(next.role))findings.push('第 '+(p.index+1)+' 段署名与下一行落款分离。');
   }
   for(const p of spans)if(!checked.has(p.index)&&['date','signature','title','subject'].includes(p.role))findings.push('请核对第 '+(p.index+1)+' 段的跨页位置。');
  }
  if(report.pageCount===null&&!findings.length)findings.push('未取得可核对的分页信息。');
  id('alerts').replaceChildren(...findings.map(s=>{const li=document.createElement('li');li.textContent=s;return li}));
  const tag='Word-'+Date.now();
  save(report.includesText?'保存对照报告（含正文）':'保存结构报告（不含正文）',new Blob([JSON.stringify(report)],{type:'application/json'}),tag+'.json');
  if(file)save('保存 Word 原生 PDF',file,tag+'.pdf');
  if(xml)save('另存原始 XML（含文档数据）',new Blob([xml],{type:'application/xml'}),tag+'.xml');
  id('compare').hidden=!(report.includesText&&report.pages.length);
  id('results').hidden=false;
 }
 resetOptions();
 id('clear').onclick=()=>{clear();resetOptions();status('已清除，已下载的文件仍保留。')};
 id('stop').onclick=()=>{stopped=true;id('stop').disabled=true;status('正在取消…')};
 for(const key of ['include','pdf','xml'])id(key).onchange=()=>{clear();status('选项已变化，请重新采集。')};
 window.addEventListener('pagehide',()=>{stopped=true;clear();resetOptions()});
 if(!window.Office?.onReady){id('host').textContent='请在 Word 中打开加载项，并确认可加载 Office.js。';return}
 Office.onReady(info=>{
  if(info?.host!==Office.HostType.Word){id('host').textContent='请在 Microsoft Word 中打开此加载项。';return}
  if(!window.wordSampler||!window.letterPrintRules?.roles){status('加载项文件不完整，请检查排版规则和采集组件。');return}
  if(!wordSampler.desktop(Office)){
   id('host').textContent='此加载项仅支持 Mac 和 Windows 桌面版 Word。';
   status('暂不支持 Word 网页版和 iPad 版。请使用桌面版打开文档。');
   return;
  }
  if(!window.Word?.run){id('host').textContent='未能载入 Word 文档接口，请重新打开加载项。';return}
  const caps=wordSampler.capabilities(Office);
  id('host').textContent=['Word',Office.context.diagnostics?.version,info.platform,
   caps.pages?'支持物理页码':caps.read?'仅可读取文档结构':'无法读取文档',caps.pdf?'支持 PDF':'PDF 不可用'].filter(Boolean).join(' · ');
  if(!caps.read){status('未检测到 WordApi 1.3，请使用助手中的 PDF 校验。');return}
  function busy(value){
   id('read').disabled=id('include').disabled=id('xml').disabled=value;
   id('pdf').disabled=value||!caps.pdf;
   id('stop').hidden=!value;id('stop').disabled=false;
  }
  busy(false);
  function fontCheck(){
   if(window.letterFontCheck)
    letterFontCheck.mount('Word',cancelled=>wordSampler.inspectFonts(Office,Word,cancelled));
   else id('fontMessage').textContent='未加载字体检查组件，请使用完整加载项。';
  }
  if(window.letterWordPane){
   try{letterWordPane.mount(fontCheck,()=>{
    stopped=true;clear();resetOptions();status('回到排版检查后，请重新采集当前稿件。');
   })}catch(_){status('未能打开填写界面，可继续核对分页。')}
  }
  if(!window.letterWordPane){id('layoutPanel').hidden=false;id('fontPanel').hidden=false;fontCheck()}
  id('read').onclick=async()=>{
   clear();
   if(window.letterWordPane?.syncState?.().pending){
    status('正在识别或同步填写内容。请完成输入，待同步结束后再采集分页。');return;
   }
   stopped=false;busy(true);
   status(caps.pages?'正在读取文档结构和物理页…':'正在读取文档结构…');
   try{
    const result=await wordSampler.read(Office,Word,{text:id('include').checked,withPDF:id('pdf').checked,
     withXML:id('xml').checked,cancelled:()=>stopped,
     progress:(n,total)=>status('正在核对段落 '+n+' / '+total)});
    if(stopped){status('本次采集已取消。');return}
    const state=window.letterWordPane?.syncState?.();
    if(state?.pending){status('采集期间出现新输入。请待同步结束后重新采集。');return}
    show(result);
    status(state?.unsent?'仅采集 Word 现有正文，未包含窗格中尚未写入的内容。请处理后重新采集。':'本次采集已结束。文稿修改后请重新采集。');
   }catch(e){
    clear();
    status(e?.code?'Word 无法读取该文档，请切换到打印布局，或关闭 PDF 选项后重试。':e?.message||'未取得完整结果，请重新采集。');
   }finally{busy(false)}
  };
 });
})();
