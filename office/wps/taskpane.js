'use strict';
(function(){
 const id=k=>document.getElementById(k);
 const api=globalThis.wpsSampler,host=()=>globalThis.Application||globalThis.wps;
 let report=null,working=false,stopped=false;
 const message=s=>{id('status').textContent=s};
 function list(node,lines){
  node.textContent='';
  for(const text of lines){
   const li=document.createElement('li');li.textContent=text;node.appendChild(li);
  }
 }
 function clear(){
  report=null;id('results').hidden=true;id('saved').textContent='';
 }
 function resetOptions(){
  id('official').checked=id('include').checked=id('sample').checked=false;
  id('bounds').hidden=true;
 }
 function refresh(){
  const app=host(),caps=api.capabilities(app);
  let version='';
  try{version=app.Version||''}catch(_){}
  id('host').textContent=caps.active?['WPS',version,caps.pageCount?caps.pageCount+' 页':'页数未取得'].filter(Boolean).join(' · '):
   '请在 WPS 文字中打开文档，再点击重新检测。';
  const show=(value,label)=>label+' · '+(value?'已检测到':'未检测到');
  list(id('capabilities'),[
   show(caps.read,'段落集合'),show(caps.pageNumber,'实际页码'),show(caps.pageRanges,'逐页范围接口'),
   show(caps.characters,'字符集合'),show(caps.positions,'首字符坐标'),show(caps.pageSetup,'页面设置'),
   show(caps.saveText,'本地文本另存'),show(caps.pdf,'本地 PDF 导出'),'WordOpenXML · 另存时检测'
  ]);
  id('read').disabled=working||!caps.read;
  id('sample').disabled=working||!caps.characters;
  id('official').disabled=id('include').disabled=id('refresh').disabled=id('start').disabled=id('count').disabled=working;
  id('stop').hidden=!working;
  id('json').disabled=working||!caps.saveText;
  id('pdf').disabled=working||!caps.pdf;
  id('xml').disabled=working||!caps.saveText||!caps.active;
 }
 function summarize(){
  const notes=report.warnings.slice(),rows=report.paragraphs.filter(p=>p.role!=='empty');
  for(let i=0;i<rows.length;i++){
   const p=rows[i],next=rows[i+1];
   if(p.pages.length>1&&['title','subject','signature','date'].includes(p.role))
    notes.push('请核对第 '+(p.index+1)+' 段跨页的位置。');
   if(!next?.pages.length||!p.pages.length||p.pages[p.pages.length-1]===next.pages[0])continue;
   if(/^(?:title|subject|heading[1-4])$/.test(p.role))notes.push('第 '+(p.index+1)+' 段标题与下段可能分离。');
   if(p.role==='signature'&&['signature','date'].includes(next.role))notes.push('第 '+(p.index+1)+' 段署名与下一行落款分离。');
  }
  id('stats').textContent=[report.pages.length?report.pageCount+' 页':'仅有段落数据',report.paragraphs.length+' 段',
   report.characters.length?report.characters.length+' 个字符样本':'',report.includesText?'含正文':'不含正文'].filter(Boolean).join(' · ');
  if(report.pages.length&&report.includesText)notes.push('可将此 JSON 载入文书助手逐页比较。');
  if(id('official').checked){
   const rules=globalThis.letterOfficialRules;
   if(rules)notes.unshift(...rules.forHost(report).map(rules.format));
   else notes.unshift('缺少公文检查规则。请核对离线加载项版本。');
  }
  list(id('warnings'),notes);
  id('json').textContent=report.includesText?'另存对照 JSON（含正文）':'另存结构 JSON（不含正文）';
  id('results').hidden=false;
 }
 id('read').onclick=async()=>{
  if(working)return;
  clear();stopped=false;working=true;refresh();
  message('正在核对物理页边界…');
  try{
   report=await api.read(host(),{text:id('include').checked,platform:navigator.platform||null,
    characters:id('sample').checked?{start:id('start').valueAsNumber,count:id('count').valueAsNumber}:null,
    progress:(n,total)=>message('正在核对段落 '+n+' / '+total),cancelled:()=>stopped});
   if(stopped){clear();message('已取消采集。');return}
   summarize();message('采集完成。编辑文档后请重新采集。');
  }catch(error){clear();message(error.message||'采集失败，请重新检测接口。')}
  finally{working=false;refresh()}
 };
 id('stop').onclick=()=>{stopped=true;message('正在取消…')};
 id('refresh').onclick=()=>{clear();resetOptions();refresh();message('接口检测完成。')};
 id('clear').onclick=()=>{clear();resetOptions();message('本次结果已从窗格清除，已保存的文件仍保留。')};
 for(const key of ['start','count','include','sample','official'])id(key).onchange=()=>{
  clear();id('bounds').hidden=!id('sample').checked;message('选项已变化，请重新采集。');
 };
 function save(ext){
  if(working||ext==='json'&&!report)return;
  try{
   const result=api.save(host(),ext,id('name').value.trim(),report);
   const text=!result?'已取消保存。':result.checked?'已另存并回读核对 '+ext.toUpperCase()+'。':
    '检测到新的 '+ext.toUpperCase()+' 文件，请打开核对内容。';
   if(ext==='json')message(text);
   id('saved').textContent=text;
  }catch(e){
   const text=e.message||'未能确认导出结果，请检查目录权限。';
   if(ext==='json')message(text);
   id('saved').textContent=text;
  }
 }
 for(const ext of ['pdf','xml','json'])id(ext).onclick=()=>save(ext);
 id('name').value='WPS排版-'+new Date().toISOString().replace(/[-:TZ]/g,'').slice(0,14);
 window.addEventListener('pagehide',()=>{stopped=true;clear();resetOptions()});
 resetOptions();refresh();
 if(window.letterFontCheck)
  letterFontCheck.mount('WPS',cancelled=>api.inspectFonts(host(),cancelled),events=>api.fontEvents(host(),events));
 else id('fontMessage').textContent='未加载字体检查组件，请使用完整加载项。';
})();
