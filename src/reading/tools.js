// Transient actions only. Read the current text once, then re-check the
// document, selection owner and revision on each action that can change it.
;(()=>{
 'use strict';
 const by=id=>document.getElementById(id);
 const el=(tag,parent,label,cls)=>{
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(label!==undefined)n.textContent=label;
  if(parent)parent.append(n);
  return n;
 };
 const button=(parent,text,run,cls)=>{
  const b=el('button',parent,text,cls);b.type='button';b.onclick=run;return b;
 };
 const dialog=(name,title)=>{
  const box=el('dialog',document.body,undefined,'la-paper-tools');
  box.id=name;box.setAttribute('aria-labelledby',name+'Label');
  const head=el('header',box);
  el('h2',head,title).id=name+'Label';
  const close=button(head,'×',()=>box.close(),'lt-close');
  close.setAttribute('aria-label','关闭');
  box.addEventListener('keydown',e=>e.stopPropagation());
  box.addEventListener('close',()=>box.remove(),{once:true});
  return box;
 };
 const info=s=>typeof notify==='function'?notify(s):null;
 const translate=(key,raw)=>globalThis.letterAppLocale?.text?.('menu.'+key,raw)||raw;
 globalThis.letterFormatHome=()=>{
  const root=by('documentRoot'),box=by('formatDialog');
  if(!root||!box||box.open||!document.body.classList.contains('laHome'))return;
  // Initialisation attaches the compatibility dialog to body. Do it before
  // transferring ownership to Home, otherwise the first opening is hidden.
  const formatter=globalThis.letterFormatDialog;
  const parent=box.parentElement,before=box.nextSibling;
  const suspended=box.hasAttribute('data-la-suspended');
  if(box.inert&&!suspended)return;
  root.append(box);box.inert=false;
  const restore=()=>{
   if(before?.parentNode===parent)parent.insertBefore(box,before);else parent.append(box);
   if(suspended&&document.body.classList.contains('laHome'))box.inert=true;
  };
  box.addEventListener('close',restore,{once:true});
  try{formatter.open()}finally{
   if(!box.open){box.removeEventListener('close',restore);restore()}
  }
 };
 const modes=[
  ['proof','文字校验与净化','按原文逐项对照，需要时再修正',()=>review()],
  ['outline','大纲导航','定位章节，联动预览页',()=>{if(!letterOutline.open())info('请先打开可编辑的正文。')}],
  ['format','智能套版','识别无格式的文字或 Word 文档',()=>letterFormatDialog.open()],
  ['styles','页面与样式','设定版心、字号、间距和标题层级',()=>letterStyles.open()],
  ['profiles','学校与机构','核对适用范围和来源，管理专用规则',()=>letterProfiles.open()],
  ['wordBatch','批量套版','预演改动，为每份 Word 另存副本',()=>letterWordBatch.open()],
  ['batch','批量出文','由 Excel 每行生成独立 Word 和草稿',()=>letterBatchUI.open()]
 ];
 function tools(){
  const box=dialog('laToolbox',translate('documentTools','文书工具'));
  const labels={proof:'textCleanup',outline:'outline',format:'smartFormat',styles:'pageStyles',profiles:'schoolsInstitutions',wordBatch:'batchFormat',batch:'batchGenerate'};
  const area=el('div',box,undefined,'lt-cards');
  for(const [id,title,help,open] of modes){
   const b=button(area,'',()=>{
    box.close();
    try{open()}catch{info('当前稿件暂时无法使用该工具。')}
   });
   b.dataset.tool=id;
   el('b',b,translate(labels[id],title));
   el('small',b,help);
  }
  box.showModal();
  globalThis.letterWorkbenchRefresh?.(box);
  area.firstElementChild.focus();
 }
 const composing=field=>typeof previewSync!=='undefined'&&(previewSync.imePending||previewSync.composing?.(field));
 const current=()=>by(projectUI.active?'docBody':'body');
 const kind=()=>projectUI.active?projectUI.kind:'工作联系函';
 const stamp=()=>projectUI.active?projectUI.stamp:revision;
 const visible=field=>field?.isConnected&&!field.closest('[hidden],[inert]')&&field.getClientRects().length>0&&
  !document.body.matches('.reading,.pdfCapture,.preparingPrint,.laHome')&&!document.documentElement.matches('.macPaperOnly,.nativeBodySide');
 const final=/^(?:【|\[)?\s*(?:(?:文件|文稿|签发)?状态[：:]\s*)?(?:已签发|已归档|正式定稿|已盖章|已签署|签发稿|定稿)(?:[\]】。]|$)/mu;
 const changesAllowed=(field,k)=>!field.readOnly&&!field.disabled&&!field.richSource&&!globalThis.letterFormFields?.owns?.(field)&&
  !formatUI.bodyStyled(projectUI.active)&&typeof document.execCommand==='function'&&!/合同|协议|法律|章程|契约/.test(k)&&
  !final.test(field.value)&&!/(?:公章|已签署|签章|签发人|签字人|印鉴|电子签名)(?:[：:）)\s_]|$)/mu.test(field.value);
 function context(field){
  const page=projectUI.active?projectDocs.style(projectUI.get()):letterModel(getDraft());
  return {field,key:letterIdentity,stamp:stamp(),kind:kind(),text:field.value,layout:page?.geo?{geo:page.geo}:undefined,
   region:globalThis.letterAppLocale?.get()?.region||'CN'};
 }
 function valid(s){
  return s.field===current()&&visible(s.field)&&!composing(s.field)&&s.key===letterIdentity&&s.stamp===stamp()&&
   s.kind===kind()&&s.text===s.field.value&&s.region===(globalThis.letterAppLocale?.get()?.region||'CN');
 }
 function mark(field,a,b){
  field.focus({preventScroll:true});
  if(field!==document.activeElement)return false;
  field.setSelectionRange(a,b);
  field.scrollIntoView({block:'nearest',inline:'nearest'});
  return true;
 }
 const plain=v=>v===''?'删除':v===null?'请人工核对':String(v).replace(/ /g,'·').replace(/　/g,'□')
  .replace(/\n/g,'↵').replace(/[\u200b\ufeff]/g,'⟨零宽⟩').replace(/\u00a0/g,'⟨不换行空格⟩');
 // Review and reformatting must agree on protected ranges. Use offsets in
 // the original UTF-16 text. Keep only disjoint ranges, not a second draft.
 function locks(text){
  const ranges=[];
  let start=0;
  for(const b of letterFormatSource.fromText(text).blocks){
   const end=start+b.text.length+b.eol.length;
   if(b.locked&&end>start){
    if(ranges.at(-1)?.[1]===start)ranges.at(-1)[1]=end;
    else ranges.push([start,end]);
   }
   start=end;
  }
  return (a,b)=>ranges.some(([from,to])=>b>from&&a<to);
 }
 function review(){
  const field=current();
  if(!visible(field)||!field.value.trim())return info('请先在当前模板中填写正文。');
  if(composing(field))return info('请先完成当前输入法组词。');
  const box=dialog('laTextReview',translate('textCleanup','文字校验与净化'));
  const controls=el('div',box,undefined,'lt-choices'),pick=el('select',controls);
  pick.setAttribute('aria-label','检查范围');
  for(const [name,key] of [['文字校验','company'],['公文参考','official'],['原文净化','clean']])pick.add(new Option(name,key));
  const status=el('span',controls,'','lt-status');status.setAttribute('role','status');
  const list=el('div',box,undefined,'lt-findings');
  const foot=el('footer',box);
  const prev=button(foot,'上一页',()=>{offset-=limit;draw()});
  const count=el('span',foot);
  const next=button(foot,'下一页',()=>{offset+=limit;draw()});
  const choose=button(foot,'选择本页可修项',()=>{for(const r of page())if(!r.manual&&can(r))selected.add(r);draw()});
  const doIt=button(foot,'修改选中项',()=>apply([...selected]),'primary');
  const limit=12,selected=new Set(),skipped=new Set(),feedback=new Map();
  let s,findings=[],items=[],offset=0;
  function warn(t){status.textContent=t;status.setAttribute('data-warning','true')}
  function scan(){
   list.replaceChildren();items=[];findings=[];s=null;
   prev.disabled=next.disabled=choose.disabled=doIt.disabled=true;
   count.textContent='';doIt.textContent='修改选中项';
   offset=0;skipped.clear();selected.clear();feedback.clear();
   if(current()!==field||!visible(field)||composing(field))return warn('当前文稿已变化，请重新打开。');
   try{
    s=context(field);
    if(final.test(s.text))return warn('正文带有定稿标记，请先核实来源与修改权限。');
    s.locked=locks(s.text);
    findings=pick.value==='clean'?letterClean.scan(s.text,{kind:s.kind}):
     letterChecks.scan(s.text,{kind:s.kind,layout:s.layout,policy:{region:s.region,standard:pick.value}});
    if(pick.value==='clean'&&s.region==='CN'&&/["']/.test(s.text)&&globalThis.letterQuoteReview){
     const pairs=letterQuoteReview.scan(s.text);
     const proposals=[];
     for(let i=0;i+1<pairs.length;i+=2){
      const a=pairs[i],b=pairs[i+1],start=a.start,end=b.end;
      if(!a.group||a.group!==b.group||b.start<=a.end||s.locked(start,end)||
       s.text.slice(start,a.end)!==a.before||s.text.slice(b.start,end)!==b.before)continue;
      proposals.push({start,end,rule:'paired-quotes',level:'tip',manual:true,safe:true,reason:a.reason,
       original:s.text.slice(start,end),suggestion:a.after+s.text.slice(a.end,b.start)+b.after,
       source:'中文标点建议',scope:'成对核对后单独修改'});
     }
     findings=[...findings,...proposals].sort((a,b)=>a.start-b.start);
    }
    draw();
   }catch{list.replaceChildren();doIt.disabled=choose.disabled=true;warn('当前内容不支持逐项复核，请先检查长度及段落结构。')}
  }
  const can=r=>r.safe===true&&typeof r.suggestion==='string'&&r.original!==r.suggestion&&
    Number.isInteger(r.start)&&Number.isInteger(r.end)&&r.start>=0&&r.end>r.start&&r.end<=s.text.length&&
    r.original===s.text.slice(r.start,r.end)&&!s.locked(r.start,r.end)&&changesAllowed(field,s.kind);
  const page=()=>items.slice(offset,offset+limit);
  function refresh(){
   doIt.disabled=!selected.size;
   doIt.textContent=selected.size?'修改选中 '+selected.size+' 项':'修改选中项';
   choose.disabled=!page().some(r=>!r.manual&&can(r));
   globalThis.letterWorkbenchRefresh?.(doIt);
  }
  function draw(){
   list.replaceChildren();status.removeAttribute('data-warning');
   items=findings.filter(r=>!skipped.has(r));
   if(offset>=items.length)offset=Math.max(0,Math.floor((items.length-1)/limit)*limit);
   prev.disabled=!offset;next.disabled=offset+limit>=items.length;
   count.textContent=items.length?Math.floor(offset/limit)+1+' / '+Math.ceil(items.length/limit):'';
   const flags=[...feedback.values()].reduce((a,b)=>a+b,0);
   status.textContent=items.length+' 项待核对'+(skipped.size?' · 本次忽略 '+skipped.size:'')+(flags?' · 本次标记误报 '+flags:'')+
    (changesAllowed(field,s.kind)?'':' · 受保护或含手工格式，只读');
   if(!items.length)el('p',list,s.region!=='CN'&&pick.value!=='clean'?'当前地区未启用内地文书规则。':
     '当前范围没有待处理的提示。请另行核对文件状态、事实及签章。');
   for(const row of page()){
    const card=el('article',list),label=el('label',card),check=el('input',label);
    check.type='checkbox';check.disabled=!!row.manual||!can(row);check.checked=selected.has(row);
    check.onchange=()=>{if(check.checked)selected.add(row);else selected.delete(row);refresh()};
    el('span',label,({error:'错误',warning:'提醒',info:'提示',tip:'提示'})[row.level]||'提示','lt-'+row.level);
    el('strong',label,row.reason);
    if(row.end>row.start){
     const quote=el('div',card,undefined,'lt-sample');
     const before=s.text.slice(Math.max(0,row.start-20),row.start),after=s.text.slice(row.end,row.end+20);
     quote.append(document.createTextNode(before));el('mark',quote,plain(row.original));quote.append(document.createTextNode(after));
     if(row.suggestion!==null&&row.suggestion!==row.original){
      el('span',quote,' → ');el('b',quote,plain(row.suggestion));
     }
    }
    const bar=el('div',card,undefined,'lt-actions');
    el('small',bar,[row.source,row.scope].filter(Boolean).join(' · '));
    if(row.end>row.start)button(bar,'定位',()=>{
     if(!valid(s))return warn('原文已变化，请重新核对。');
     box.close();if(!mark(field,row.start,row.end))info('此时无法定位，请在原文中核对。');
    }).dataset.action='locate';
    for(const name of ['忽略','误报']){
     const b=button(bar,name,()=>{
      selected.delete(row);skipped.add(row);
      if(name==='误报')feedback.set(row.rule,(feedback.get(row.rule)||0)+1);
      draw();
     });
     b.title='仅本次检查有效，不上传原文';
    }
    if(can(row))button(bar,'修正',()=>apply([row])).dataset.action='fix';
   }
   refresh();
   globalThis.letterWorkbenchRefresh?.(box);
  }
  function apply(changes){
   const stale='正文、文种或输入位置已变化，未执行替换。请重新检查。';
   if(!s||!valid(s)||!changes.length||changes.some(r=>!can(r)))return warn(stale);
   changes.sort((a,b)=>a.start-b.start);
   const start=changes[0].start,end=changes.at(-1).end;
   if(s.locked(start,end))return warn('所选范围包含受保护段落，请分开核对。');
   let at=start,replacement='';
   for(const r of changes){
    if(r.start<at)return warn('选中的修改互相重叠，请分开处理。');
    replacement+=s.text.slice(at,r.start)+r.suggestion;
    at=r.end;
   }
   const expected=s.text.slice(0,start)+replacement+s.text.slice(end);
   if(field.maxLength>=0&&expected.length>field.maxLength)return warn('修改后会超过本栏字数限制。');
   box.close();
   if(!mark(field,start,end)||!valid(s)||!changesAllowed(field,s.kind)||
      field.selectionStart!==start||field.selectionEnd!==end)return info(stale);
   // Keep the original undo stack. Never fall back to assigning .value.
   try{
    if(replacement)document.execCommand('insertText',false,replacement);
    else document.execCommand('delete',false);
   }catch{}
   info(field.value===expected?'已修正 '+changes.length+' 处，可用撤销恢复原文。':
    field.value===s.text?'当前输入框未接受修改，已保留原文。':'与预期不符，请立即撤销并核对原文。');
  }
  pick.onchange=scan;
  button(controls,'重新检查',scan);
  box.showModal();scan();pick.focus();
 }
 for(const [anchor,name] of [['formatLaunch','laWriting'],['formatProject','laWritingProject']]){
  const owner=by(anchor);if(!owner)continue;
  const b=button(null,'文书工具',tools,'link lt-trigger');
  b.id=name;b.setAttribute('aria-haspopup','dialog');owner.after(b);
 }
 // Starting at Home must never force the hidden editor to measure its pages.
 function mount(){
  if(document.body.classList.contains('laHome'))return;
  observer.disconnect();
  letterSpread.mount();
 }
 const observer=new MutationObserver(mount);
 observer.observe(document.body,{attributes:true,attributeFilter:['class']});
 requestAnimationFrame(mount);
})();
