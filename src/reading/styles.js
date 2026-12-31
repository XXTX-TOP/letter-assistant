// Standalone rule editor. No document handle, editor fields or document content.
;(()=>{
 'use strict';
 const format='letter-styles/1',store='letter.style.rules.v1:',limit=65536;
 const bases={office:'单位常用',reference:'公文参考',paper:'论文通用'};
 const pages={A4:[11906,16838],A5:[8391,11906],Letter:[12240,15840]};
 const margins={t:'上',b:'下',l:'左',r:'右'};
 const slots=['font','size','rule','line','indent','chars','align','before','after','keepNext','keepLines','widow'];
 // Names only, never font URLs or an installation claim.
 const latinFaces=['Times New Roman','Arial','Calibri','Cambria','Georgia','Helvetica','Courier New','Aptos'];
 const footerPositions={center:'居中',inside:'内侧',outside:'外侧',left:'靠左',right:'靠右'};
 const footerStyles={number:'1',dash:'— 1 —',of:'第 1 页 共 8 页'};
 const footerFonts=['宋体','黑体','楷体','仿宋_GB2312'];
 const footerDefault={position:'center',font:'宋体',size:12,style:'number'};
 const clone=value=>JSON.parse(JSON.stringify(value));
 const check=(ok,message)=>{if(!ok)throw Error(message)};
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 function keys(x,allowed){
  check(x&&typeof x==='object'&&!Array.isArray(x)&&
   Reflect.ownKeys(x).every(k=>allowed.includes(k)&&own(Object.getOwnPropertyDescriptor(x,k),'value')),
   '含未知字段或格式不正确，未载入。');
 }
 const neutral=()=>({paper:'A4',w:11906,h:16838,t:1440,b:1440,l:1440,r:1440});
 function pageBox(layout){
  keys(layout,['paper','w','h',...Object.keys(margins)]);
  const {paper,w,h,t,b,l,r}=layout;
  check(typeof paper==='string'&&own(pages,paper)&&pages[paper][0]===w&&pages[paper][1]===h&&
   [t,b,l,r].every(v=>Number.isInteger(v)&&v>=0)&&w-l-r>=1440&&h-t-b>=1440,
   '请核对纸张和页边距，版心宽高至少各留 25.4 毫米。');
  return {paper,w,h,t,b,l,r};
 }
 // Target cells use the page box, not the measured lines of any document.
 function targetGrid(value,g){
  keys(value,['rows','columns']);
  const range=(n,max)=>Number.isInteger(n)&&n>=10&&n<=max;
  check(own(value,'rows')&&range(value.rows,80),'每页行数须为 10 至 80 的整数。');
  check(own(value,'columns')&&(value.columns===null||range(value.columns,100)),
   '每行字数须为 10 至 100 的整数，或留空仅设置行数。');
  const {rows,columns}=value;
  // Even the smallest supported font (5 pt) needs a 100-twip square.
  // A larger body face or fixed leading is a preview warning, not a page count.
  check(g.h-g.t-g.b>=rows*100,'行高不足 5 磅，请减少行数或缩小上下边距。');
  check(columns===null||g.w-g.l-g.r>=columns*100,'格宽不足 5 磅，请减少每行字数或缩小左右边距。');
  return {rows,columns};
 }
 function checkedFooter(value){
  const fields=Object.keys(footerDefault);
  keys(value,fields);
  check(fields.every(k=>own(value,k)),'请完整设置页码位置、字体、字号和格式。');
  const {position,font,size,style}=value;
  check(typeof position==='string'&&own(footerPositions,position)&&
   typeof style==='string'&&own(footerStyles,style),'请选择有效的页码位置和格式。');
  check(footerFonts.includes(font),'请选择列表中的页码字体。');
  check(Number.isFinite(size)&&size>=8&&size<=24&&Number.isInteger(size*2),
   '页码字号须为 8 至 24 磅，可按半磅调整。');
  return {position,font,size,style};
 }
 function checkedStyle(style){
  keys(style,slots);
  check(slots.slice(0,6).every(k=>own(style,k)),'规则需要完整的字体、字号、行距和首行缩进。');
  const sample=wordReview.styleSample(style);
  check(sample&&/^[\u3400-\u9fffA-Za-z0-9_ .（）-]{1,64}$/.test(style.font)&&
   /[\u3400-\u9fffA-Za-z0-9]/.test(style.font)&&style.font===style.font.trim(),
   '请检查字体、字号、缩进和行距。固定或最小行距不能小于字号。');
  return sample.style;
 }
 // profiles.output supplies derived styles, plus registration details that
 // must never be copied to a saved rule. Check the projection against rows
 // as exported JSON may have been edited outside the profile library.
 function fromLibrary(value,api){
  keys(value,['format','verification','origin','scope','source','rows','styles','review']);
  const {styles,rows,verification,origin}=value;
  const example=verification==='example',school=value.scope?.type==='school';
  check(example||verification==='pending'&&(school||value.scope?.type==='office'),'无法识别规范类型。');
  keys(styles,Object.keys(api.roles));
  const base=Object.keys(bases).find(k=>api.choices[k]===origin)||(school?'paper':'office');
  const name=example?bases[base]+'示例':school?'学校样式':'机构样式';
  const conflict='规范参数与登记值不一致，请从学校与机构规范面板重新导入。';
  for(const k of Object.keys(api.roles)){
   const row=rows?.[k];
   if(!own(styles,k)){
    check(!['font','size','rule','line','align','indentUnit','indent'].every(key=>
     typeof row?.[key]==='string'&&row[key].trim()),conflict);
    continue;
   }
   const s=checkedStyle(styles[k]);
   check(row&&typeof row==='object',conflict);
   const text=key=>typeof row[key]==='string'?row[key].trim():'';
   function same(key,n,scale){
    const raw=text(key);
    return !raw?n===undefined:/^\d+(?:\.\d{1,6})?$/.test(raw)&&Math.abs(Number(raw)*scale-n)<1e-7;
   }
   check(text('font')===s.font&&text('align')===s.align&&text('rule')===s.rule&&
    same('size',s.size,1)&&s.line>0&&same('line',s.line,s.rule==='auto'?240:20)&&
    same('before',s.before,20)&&same('after',s.after,20),conflict);
   const chars=s.chars!=='';
   check(text('indentUnit')===(chars?'char':'pt')&&same('indent',chars?+s.chars:s.indent,chars?100:20)&&
    (!chars||s.indent===Math.round(+s.chars*s.size/5)),conflict);
   for(const flag of ['keepNext','keepLines','widow'])
    check(text(flag)===(s[flag]===undefined?'':s[flag]?'yes':'no'),conflict);
  }
  return {name,base,profile:styles};
 }
 // Registration rows can contain arbitrary notes. Only carry named local
 // faces for executable roles. An explicit map (including {}) takes priority.
 function latinMap(value,roles,rows){
  const explicit=own(value,'latin'),out={};
  if(explicit)keys(value.latin,roles);
  for(const k of roles){
   if(explicit){
    if(!own(value.latin,k))continue;
    const face=value.latin[k];
    if(face==='')continue;
    check(latinFaces.includes(face),'请选择列表中的西文字体，或清除设置以沿用原稿。');
    if(own(value.profile,k))out[k]=face;
   }else if(rows&&own(value.profile,k)){
    const row=Object.getOwnPropertyDescriptor(rows,k)?.value;
    const name=row&&Object.getOwnPropertyDescriptor(row,'latin')?.value;
    if(typeof name!=='string')continue;
    const face=latinFaces.find(x=>x.toLowerCase()===name.trim().toLowerCase());
    if(face)out[k]=face;
   }
  }
  return out;
 }
 function normalize(value,rows){
  const api=globalThis.letterSmartFormat;
  check(api,'请先载入智能套版组件。');
  check(value&&typeof value==='object','请选择有效的样式规则。');
  if(Object.getOwnPropertyDescriptor(value,'format')?.value==='letter-reading-profile/1'){
   const source=value;
   value=fromLibrary(source,api);rows=source.rows;
  }
  keys(value,[...Object.keys(api.roles),...slots,'format','style','name','base','profile','layout','latin','grid','footer']);
  if(own(value,'format')&&value.format==='letter-body-style/1'){
   keys(value,['format','style']);value={profile:{body:value.style}};
  }else if(own(value,'font'))value={profile:{body:value}};
  else if(!own(value,'profile'))value={profile:value};
  keys(value,['format','name','base','profile','layout','latin','grid','footer']);
  const {name='建议方案',base='office',profile,layout=neutral()}=value;
  check((!own(value,'format')||value.format===format)&&typeof base==='string'&&own(bases,base),'规则版本或预设不受支持。');
  check(typeof name==='string'&&name.trim()&&name.length<=48&&!/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(name),'请填写不超过 48 字的规则名称。');
  keys(profile,Object.keys(api.roles));
  check(Object.keys(profile).length,'请至少选择一项段落样式。');
  const selected={};
  for(const role of Object.keys(api.roles))if(own(profile,role))selected[role]=checkedStyle(profile[role]);
  const rule={format,name:name.trim(),base,profile:selected,layout:pageBox(layout)};
  const latin=latinMap(value,Object.keys(api.roles),rows);
  if(Object.keys(latin).length)rule.latin=latin;
  if(own(value,'grid'))rule.grid=targetGrid(value.grid,rule.layout);
  if(own(value,'footer'))rule.footer=checkedFooter(value.footer);
  return rule;
 }
 function preset(base){
  return normalize({base,name:bases[base],profile:letterSmartFormat.profile(base)});
 }
 const mm=v=>+northLayout.units.mm(v).toFixed(3);
 const twips=v=>Math.round(v*1440/25.4);
 const node=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
 };
 function options(el,items){
  el.replaceChildren();
  for(const [value,text] of Object.entries(items)){
   const o=node('option',text);o.value=value;el.append(o);
  }
 }
 // Store only a pointer to an explicitly saved rule. Never cache an
 // imported payload, an in-progress edit, or a document in the pointer.
 const selectedKey='letter.style.selected.v1';
 function stored(id){
  check(id?.startsWith(store)&&id.length<=store.length+48,'规则名称无效。');
  const raw=localStorage.getItem(id);
  check(raw&&raw.length<=limit,'未找到已保存的规则。');
  const value=JSON.parse(raw);
  check(value?.format===format&&store+value.name===id,'本机规则不匹配。');
  return normalize(value);
 }
 function savedId(rule){
  const id=store+rule.name;
  try{
   if(localStorage.getItem(id)!==null&&JSON.stringify(stored(id))===JSON.stringify(rule))return id;
  }catch{}
  return '';
 }
 function remember(rule){
  try{
   const id=savedId(rule);
   if(id){
    localStorage.setItem(selectedKey,id);
    return;
   }
  }catch{} // Selection still works in a session with unavailable storage.
  try{localStorage.removeItem(selectedKey)}catch{}
 }
 function current(){
  if(selected===undefined){
   selected=null;
   try{
    const id=localStorage.getItem(selectedKey);
    if(id)selected=stored(id);
   }catch{} // Invalid or missing records never select a replacement.
  }
  return selected?clone(selected):null;
 }
 let selected,dialog=null;
 // profiles.panelRule may pass its original rows separately, before they
 // are discarded. They never enter a selected or persisted snapshot.
 function open(profile,rows=undefined){
  // Reject an invalid suggestion before touching a panel already in progress.
  const initial=profile===undefined?(current()||preset('office')):normalize(profile,rows);
  if(dialog?.open){dialog.focus();return false}
  const api=letterSmartFormat,roles=api.roles;
  const box=node('dialog');dialog=box;box.id='letterStylesPanel';
  box.setAttribute('aria-label','页面与样式');box.addEventListener('keydown',e=>{
   e.stopPropagation();
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
    e.preventDefault();if(!e.isComposing&&!e.repeat)save();
   }
  });
  const c={},status=node('div','','ls-note'),scope=node('div','','ls-note');
  status.setAttribute('role','status');
  function field(parent,k,label,kind,params={}){
   const wrap=node('label'),input=node(kind==='select'?'select':'input');
   if(kind==='select')options(input,params);
   else Object.assign(input,{type:kind},params);
   input.name=k;c[k]=input;
   if(kind==='checkbox'){wrap.className='ls-check';wrap.append(input,node('span',label))}
   else wrap.append(node('span',label),input);
   parent.append(wrap);return input;
  }
  function button(parent,key,text,handler){
   const el=node('button',text);el.type='button';el.name=key;el.onclick=handler;
   parent.append(el);c[key]=el;return el;
  }
  const row=(parent,cls='ls-row')=>{const x=node('div','',cls);parent.append(x);return x};
  const head=row(box);head.append(node('h2','页面与样式'));
  button(head,'close','取消',()=>box.close());
  const bar=row(box);
  field(bar,'source','产品预设与本机规则','select');
  field(bar,'name','规则名称','text',{maxLength:48});
  button(bar,'copy','复制为新规则',()=>{
   generation++;c.source.value='';c.name.value=c.name.value.slice(0,43)+' · 副本';c.name.focus();c.name.select();
   message('副本尚未保存，请确认名称。');
  });
  const file=node('input');file.type='file';file.accept='.json,application/json';file.hidden=true;bar.append(file);
  button(bar,'import','导入',()=>file.click());
  button(bar,'export','导出 JSON',async()=>{
   const rule=read();if(!rule)return;
   try{
    const blob=new Blob([JSON.stringify(rule,null,2)],{type:'application/json'});
    const sent=await (globalThis.saveWorkbenchCopy||download)(blob,'排版规则.json');
    if(sent===false)message('本次未完成导出，规则仍在面板中。',true);
    else message(sent===true?'已保存排版规则，未包含文稿。':'已请求导出，规则不包含文稿。');
   }catch(e){message(e?.name==='AbortError'?'已取消另存。':'无法导出规则，请检查文件名及可用空间。',e?.name!=='AbortError')}
  });
  const grid=row(box,'ls-grid'),left=row(grid,'ls-edit'),right=row(grid,'ls-show');
  left.append(scope);
  const details=node('details');left.append(details);
  details.append(node('summary','页面、版心、网格与页码'));
  const page=row(details,'ls-fields');
  field(page,'paper','纸张','select',{A4:'A4',A5:'A5',Letter:'Letter'});
  button(page,'resetMargins','恢复 25.4 mm',()=>{setPage({...neutral(),paper:c.paper.value});refresh()});
  for(const [k,text] of Object.entries(margins))field(page,k,text+'边距 (mm)','number',{min:0,step:'any'});
  details.append(node('div','纸张与边距随规则保存。智能套版默认保留原页面，另勾选后可在单节纯文字副本中应用。','ls-note'));
  field(details,'grid','启用目标网格','checkbox');
  const counts=row(details,'ls-fields');
  field(counts,'rows','每页行数','number',{min:10,max:80,step:1});
  field(counts,'columns','每行字数','number',{min:10,max:100,step:1,placeholder:'留空仅设行数'});
  const gridHint=node('div','目标行数/每行字数，受字号和实际排版影响，另存需单独确认。','ls-note');
  details.append(gridHint);
  field(details,'footer','设置页码','checkbox');
  const footerFields=row(details,'ls-fields');
  field(footerFields,'footerPosition','页码位置','select',footerPositions);
  field(footerFields,'footerStyle','页码格式','select',footerStyles);
  field(footerFields,'footerFont','页码字体','select',Object.fromEntries(footerFonts.map(x=>[x,x])));
  field(footerFields,'footerSize','页码字号（磅）','number',{min:8,max:24,step:0.5});
  details.append(node('div','页码设置随规则保存。仅当原稿为单节纯文本且没有页眉页脚时，另行勾选后才写入副本。原稿和已有页码保持原样。','ls-note'));
  const choose=row(left);
  field(choose,'role','段落类型','select',roles);
  field(choose,'use','参与套版','checkbox');
  button(choose,'only','只选此项',()=>{enabled=new Set([role]);syncRoles();refresh()});
  button(choose,'all','全选',()=>{enabled=new Set(Object.keys(roles));syncRoles();refresh()});
  const edit=node('fieldset');left.append(edit);
  const params=row(edit,'ls-fields');
  field(params,'font','中文字体','text',{maxLength:64}).setAttribute('list','lsFonts');
  const faces=node('datalist');faces.id='lsFonts';
  for(const name of ['仿宋_GB2312','宋体','黑体','楷体','方正小标宋简体','华文中宋']){
   const o=node('option');o.value=name;faces.append(o);
  }
  edit.append(faces);
  field(params,'size','字号 (磅)','number',{min:5,max:48,step:0.5});
  field(params,'latin','西文字体','select',{'':'沿用原稿',...Object.fromEntries(latinFaces.map(x=>[x,x]))});
  button(params,'clearLatin','清除西文字体',()=>{
   c.latin.value='';c.source.value='';c.latin.onchange();
  });
  field(params,'rule','行距方式','select',{exact:'固定值',atLeast:'最小值',auto:'多倍',inherit:'保留原行距'});
  const line=field(params,'line','行距 (磅)','number',{step:'any'});
  field(params,'unit','首行缩进单位','select',{chars:'字符',pt:'磅'});
  field(params,'indent','首行缩进','number',{min:0,step:'any'});
  for(const [k,label] of [['before','段前 (磅)'],['after','段后 (磅)']])
   field(params,k,label,'number',{min:0,max:300,step:'any',placeholder:'保留原值'});
  field(params,'align','对齐方式','select',{'':'保留原值',left:'左对齐',right:'右对齐',center:'居中',both:'两端对齐',distribute:'分散对齐'});
  for(const [k,label] of [['keepNext','与下段同页'],['keepLines','段中不分页'],['widow','孤行控制']])
   field(params,k,label,'select',{'':'保留原值',yes:'启用',no:'关闭'});
  left.append(node('div','只保存勾选类型的整组样式。列表缩进及自动或按行设置的段前后间距沿用原稿。图题、表题仅作用于标题文字。','ls-note'));
  const dimensions=node('strong'),caption=node('div','','ls-note');
  right.append(dimensions);
  const pitch=node('div','','ls-pitch');right.append(pitch);
  const footerPreview=row(right,'ls-footer-preview');
  const stage=row(right,'ls-stage'),sheet=row(stage,'ls-sheet');
  right.append(caption,node('div','西文字体仅按名称试排，未检测安装状态。缺字可能替换，不下载或嵌入字体。请在 Word 中复核。','ls-note'));
  left.append(node('div','请先命名并保存，再点“选用规则”，下次启动即可恢复。未保存的修改仅本次有效。','ls-note'));
  const foot=row(box);foot.append(status);
  button(foot,'save','保存到本机',save);
  button(foot,'select','选用规则',()=>{
   const rule=read();if(!rule)return;
   selected=rule;remember(rule);box.close('selected');
  }).className='ls-primary';
  let base,role,styles,latin,enabled,generation=0,lastRule;
  function message(text,bad=false){status.textContent=text;status.className=bad?'ls-error':'ls-note'}
  function sources(){
   const choices={'':'当前编辑',...bases};
   try{
    for(let i=0;i<localStorage.length;i++){
     const k=localStorage.key(i);
     if(k?.startsWith(store))choices[k]='本机 · '+k.slice(store.length);
    }
   }catch{message('本机存储不可用，仍可导入或导出规则。',true)}
   options(c.source,choices);
  }
  function save(){
   const rule=read();if(!rule)return;
   const k=store+rule.name;c.name.value=rule.name;
   try{
    if(localStorage.getItem(k)!==null)return message('本机已有同名规则。请更名后另存，原规则已保留。',true);
    localStorage.setItem(k,JSON.stringify(rule));
    sources();c.source.value=k;message('已保存到本机，可从上方列表重开。');
   }catch{message('本机保存失败。请导出 JSON 保留规则。',true)}
  }
  function parse(raw){
   const value=JSON.parse(raw);
   check(value?.format==='letter-reading-profile/1'||raw.length<=limit,'规则文件过大。');
   return {rule:normalize(value),library:value?.format==='letter-reading-profile/1'};
  }
  file.onchange=async()=>{
   const f=file.files?.[0];file.value='';if(!f)return;
   const token=++generation;
   try{
    check(f.size<=512*1024,'规则过大');
    const next=parse(await f.text());
    check(f.size<=limit||next.library,'规则过大');
    if(token===generation&&box.open)load(next.rule,'',next.library);
   }catch{if(token===generation)message('无法载入，已保留当前设置。样式 JSON 限 64 KB，学校与机构规范限 512 KB，请核对登记值。',true)}
  };
  c.source.onchange=()=>{
   const id=c.source.value;if(!id)return;
   try{load(own(bases,id)?preset(id):stored(id),id)}
   catch{c.source.value='';message('规则无法读取，当前设置已保留。',true)}
  };
  function setPage(p){
   c.paper.value=p.paper;
   for(const k of Object.keys(margins))c[k].value=mm(p[k]);
  }
  function gridMode(){
   counts.hidden=gridHint.hidden=c.rows.disabled=c.columns.disabled=!c.grid.checked;
  }
  function footerMode(){
   footerFields.hidden=!c.footer.checked;
   for(const el of [c.footerPosition,c.footerStyle,c.footerFont,c.footerSize])el.disabled=footerFields.hidden;
  }
  function gridInput(){
   const count=el=>{
    check(!el.validity.badInput&&/^\d+$/.test(el.value),'网格行数和字数请填写整数。');
    return Number(el.value);
   };
   return {rows:count(c.rows),columns:c.columns.value===''&&!c.columns.validity.badInput?null:count(c.columns)};
  }
  function load(rule,id,library=false){
   generation++;base=rule.base;styles={...clone(api.profile(base)),...rule.profile};
   latin={...rule.latin};
   enabled=new Set(Object.keys(rule.profile));role=enabled.has('body')?'body':enabled.values().next().value;
   c.name.value=rule.name;c.source.value=id;setPage(rule.layout);
   c.grid.checked=!!rule.grid;c.rows.value=rule.grid?.rows??22;c.columns.value=rule.grid?.columns??'';
   const footer=rule.footer||footerDefault;
   c.footer.checked=!!rule.footer;
   c.footerPosition.value=footer.position;c.footerStyle.value=footer.style;
   c.footerFont.value=footer.font;c.footerSize.value=footer.size;
   gridMode();footerMode();if(rule.grid||rule.footer)details.open=true;
   scope.textContent=library?'仅载入可套版样式，清单外的西文字体沿用原稿。规范待核，来源和适用范围不随规则保存。':'基于「'+bases[base]+'」 · '+({office:'产品设置，按单位要求复核。',reference:'公文版式示意，不作合规认定。',paper:'论文示意，按院校要求复核。'})[base];
   showRole();
  }
  function syncRoles(){
   options(c.role,Object.fromEntries(Object.entries(roles).map(([k,label])=>[k,(enabled.has(k)?'✓ ':'')+label])));
   c.role.value=role;c.use.checked=enabled.has(role);edit.disabled=!c.use.checked;
  }
  function syncLine(){
   const auto=c.rule.value==='auto';
   line.parentNode.firstChild.textContent=auto?'行距 (倍)':'行距 (磅)';
   line.disabled=c.rule.value==='inherit';
   line.min=auto?0.5:5;line.max=auto?2000/240:100;
  }
  function showRole(){
   syncRoles();
   const s=styles[role];
   c.latin.value=latin[role]||'';c.clearLatin.disabled=!c.latin.value;
   c.font.value=s.font;c.size.value=s.size;c.rule.value=s.line?s.rule:'inherit';
   line.value=s.line?+(s.line/(s.rule==='auto'?240:20)).toFixed(5):'';syncLine();
   c.unit.value=s.chars===''?'pt':'chars';c.indent.value=s.chars===''?s.indent/20:+s.chars/100;
   for(const k of ['before','after'])c[k].value=s[k]==null?'':s[k]/20;
   c.align.value=s.align||'';
   for(const k of ['keepNext','keepLines','widow'])c[k].value=s[k]==null?'':s[k]?'yes':'no';
   refresh();
  }
  function num(key,factor=1){
   const el=c[key];
   check(el.value!==''&&el.validity.valid&&Number.isFinite(+el.value)&&+el.value>=0,'请检查数值和单位。');
   return +el.value*factor;
  }
  function fromControls(){
   const unit=c.unit.value,rule=c.rule.value,indent=num('indent');
   check(indent<=(unit==='pt'?144:6),'首行缩进最多为 144 磅或 6 字符。');
   const raw={font:c.font.value.trim(),size:num('size'),rule:rule==='inherit'?styles[role].rule:rule,
    line:rule==='inherit'?0:Math.round(num('line',rule==='auto'?240:20)),
    indent:unit==='pt'?Math.round(indent*20):0,chars:unit==='pt'?'':String(Math.round(indent*100))};
   if(unit==='chars'){
    const old=styles[role];
    raw.indent=raw.chars===old.chars&&raw.size===old.size?old.indent:Math.round(+raw.chars*raw.size/5);
   }
   if(c.align.value)raw.align=c.align.value;
   for(const k of ['before','after']){
    check(!c[k].validity.badInput,'请检查段落间距。');
    if(c[k].value!=='')raw[k]=Math.round(num(k,20));
   }
   for(const k of ['keepNext','keepLines','widow'])if(c[k].value)raw[k]=c[k].value==='yes';
   return checkedStyle(raw);
  }
  function read(){
   try{
    if(enabled.has(role))styles[role]=fromControls();
    const paper=c.paper.value,[w,h]=pages[paper],layout={paper,w,h};
    for(const k of Object.keys(margins))layout[k]=twips(num(k));
    const profile=Object.fromEntries([...enabled].map(k=>[k,styles[k]]));
    const rule={name:c.name.value,base,profile,layout,latin};
    if(c.grid.checked)rule.grid=gridInput();
    if(c.footer.checked)rule.footer={position:c.footerPosition.value,font:c.footerFont.value,
     size:Number(c.footerSize.value),style:c.footerStyle.value};
    return normalize(rule);
   }catch(e){message(e.message,true);return null}
  }
  // Use the same twip conversions and line layout as the Word reader.
  function fit(){
   if(!lastRule||!stage.clientWidth)return;
   const {w,h}=lastRule.layout,px=northLayout.units.px;
   const scale=Math.min(1,stage.clientWidth/px(w));
   sheet.style.transform='scale('+scale+')';stage.style.height=px(h)*scale+'px';
  }
  function latinPreview(p,text,face){
   const fallback=face==='Courier New'?'monospace':['Times New Roman','Cambria','Georgia'].includes(face)?'serif':'sans-serif';
   // Style Latin runs and digits separately, without changing the Chinese family.
   p.textContent='';
   const sample=/[A-Za-z0-9]/.test(text)?text:text+'  Plan A-12';
   for(const part of sample.split(/([A-Za-z0-9]+(?:[-. ][A-Za-z0-9]+)*)/)){
    if(!part)continue;
    const run=node('span',part);
    if(/^[A-Za-z0-9]/.test(part)){
     run.lang='en';run.style.fontFamily='"'+face+'",'+fallback;
    }
    p.append(run);
   }
  }
  function drawGrid(area,rule){
   const {rows,columns}=rule.grid,g=rule.layout,body=rule.profile.body;
   const height=(g.h-g.t-g.b)/rows,width=columns===null?null:(g.w-g.l-g.r)/columns;
   const lines=(direction,n)=>'repeating-linear-gradient(to '+direction+', #226bb846 0 1px, transparent 1px '+100/n+'%)';
   const guides=node('div','','ls-guides');
   guides.setAttribute('aria-hidden','true');
   guides.style.backgroundImage=lines('bottom',rows)+(columns===null?'':', '+lines('right',columns));
   area.append(guides);
   const points=n=>northLayout.units.pt(n).toFixed(1)+' 磅';
   pitch.textContent='目标每页 '+rows+' 行 · 格高 '+points(height)+
    (columns===null?' · 不限每行字数':' · 每行 '+columns+' 字 · 格宽 '+points(width));
   if(body){
    const size=body.size*20,leading=body.rule==='auto'?size*body.line/240:body.line;
    if(height<Math.max(size,leading)||width!==null&&width<size)
     pitch.textContent+='。正文的字号或行距超出目标格，实际行数或字数可能较少。';
   }
   pitch.hidden=false;
  }
  // Schematic facing-page footers only. Never count pages or touch the sample body.
  function showFooter({position,font,size,style}){
   footerPreview.replaceChildren(node('strong','页码示意 · 左侧装订 · '+font+' '+size+' 磅'));
   for(const page of [1,2]){
    const odd=page===1;
    const side=position==='inside'?(odd?'left':'right'):position==='outside'?(odd?'right':'left'):position;
    const line=row(footerPreview,'ls-footer-line');
    const sample=node('span',footerStyles[style].replace('1',String(page)));
    Object.assign(sample.style,{textAlign:side,fontFamily:'"'+font+'",serif',fontSize:size+'pt'});
    line.append(node('span',(odd?'奇数页':'偶数页')+' · '+footerPositions[side]),sample);
   }
   footerPreview.hidden=false;
  }
  function preview(rule){
   const {layout:g,profile}=rule,{px,pt}=northLayout.units;
   dimensions.textContent=g.paper+' · 版心 '+mm(g.w-g.l-g.r).toFixed(1)+' × '+mm(g.h-g.t-g.b).toFixed(1)+' mm';
   Object.assign(sheet.style,{width:px(g.w)+'px',height:px(g.h)+'px',
    padding:[g.t,g.r,g.b,g.l].map(x=>px(x)+'px').join(' ')});
   const area=node('div','','ls-area');
   const sample={title:'关于调整设备巡检时段的通知',body:'为减少对日常通行的影响，巡检工作将分区进行。请各组核对设备清单，及时记录现场情况，并在交接时说明未完成事项。',
    heading1:'一、巡检安排',heading2:'（一）设备检查',heading3:'1. 核对清单',heading4:'（1）记录设备状态',heading5:'① 补充现场说明',
    tableCaption:'表 1　巡检任务清单',figureCaption:'图 1　设备位置示意图',recipient:'各工作组：',signer:'综合管理组',
    date:'2030年6月12日',attachment:'附件：巡检清单',abstract:'摘要：本次巡检分区域开展。',keywords:'关键词：巡检　设备',references:'参考文献'};
   const order=['title','recipient','abstract','keywords','heading1','heading2','heading3','heading4','heading5','body',
    'tableCaption','figureCaption','attachment','signer','date','references'];
   const visible=new Set(['title','heading1','body',role,Object.keys(profile)[0]]);
   for(const k of order){
    if(!profile[k]||!visible.has(k))continue;
    const s=profile[k],p=node('p',sample[k]);
    if(k===role)p.className='ls-active';
    wordView.styleParagraph({el:p,style:s});
    p.style.fontFamily='"'+s.font+'",serif';
    const face=rule.latin?.[k];
    if(face)latinPreview(p,sample[k],face);
    if(s.align==='distribute')p.style.textAlignLast='justify';
    for(const x of ['before','after'])if(s[x]>1600)p.style[x==='before'?'paddingTop':'paddingBottom']=pt(s[x])+'pt';
    area.append(p);
   }
   if(rule.grid)drawGrid(area,rule);
   if(rule.footer)showFooter(rule.footer);
   sheet.replaceChildren(area);
   caption.textContent=profile[role]?roles[role]+' · '+wordStyle.description(profile[role]):roles[role]+' 未勾选，不改变该类段落。';
   if(rule.latin?.[role])caption.textContent+=' · 西文 '+rule.latin[role];
   if(area.scrollHeight>area.clientHeight+1)caption.textContent+=' 示例超出版心，请检查间距。';
   fit();
  }
  function refresh(){
   generation++;pitch.hidden=footerPreview.hidden=true;
   if(!enabled.size){
    lastRule=null;sheet.replaceChildren();stage.style.height='0px';
    dimensions.textContent='尚未选择段落';caption.textContent='勾选“参与套版”即可预览。';
    message('请至少选择一项段落样式。',true);return;
   }
   const rule=read();
   if(!rule){
    if(!c.grid.checked&&!lastRule?.grid){caption.textContent='当前设置无效，预览尚未更新。';return}
    lastRule=null;sheet.replaceChildren();stage.style.height='0px';
    dimensions.textContent='预览已暂停';caption.textContent='请检查设置后继续。';return;
   }
   lastRule=rule;preview(rule);
   message('已选 '+enabled.size+' 类段落。选用后仍需在智能套版中确认段落并另存副本。');
  }
  c.grid.onchange=()=>{gridMode();refresh()};
  c.footer.onchange=()=>{footerMode();refresh()};
  c.role.onchange=()=>{
   if(enabled.has(role))try{styles[role]=fromControls()}catch(e){c.role.value=role;message(e.message,true);return}
   role=c.role.value;showRole();
  };
  c.use.onchange=()=>{
   if(c.use.checked)enabled.add(role);else enabled.delete(role);
   showRole();
  };
  c.latin.onchange=()=>{
   if(!enabled.has(role))return;
   if(c.latin.value)latin[role]=c.latin.value;else delete latin[role];
   c.clearLatin.disabled=!c.latin.value;
   refresh();
  };
  c.unit.onchange=()=>{
   const chars=c.unit.value==='chars',size=+c.size.value;
   if(size&&c.indent.value!=='')c.indent.value=chars?+(+c.indent.value/size).toFixed(2):+(+c.indent.value*size).toFixed(2);
   refresh();
  };
  c.rule.onchange=()=>{
   const rule=c.rule.value;
   if(rule==='inherit')line.value='';
   else if(rule==='auto')line.value=1.5;
   else if(rule!=='inherit'&&(!line.value||styles[role].rule==='auto'))line.value=Math.max(26,+c.size.value);
   syncLine();refresh();
  };
  for(const [k,el] of Object.entries(c)){
   if(['source','role','use','unit','rule','latin','grid','footer'].includes(k))continue;
   if(el.tagName==='INPUT')el.oninput=refresh;
   if(el.tagName==='SELECT')el.onchange=refresh;
  }
  box.addEventListener('input',e=>{if(e.target!==c.source&&e.target!==c.role&&e.target!==file)c.source.value=''});
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(fit):null;
  box.onclose=()=>{generation++;observer?.disconnect();box.remove();if(dialog===box)dialog=null};
  sources();document.body.append(box);
  try{
   box.showModal();
   const source=profile!==undefined?'':selected?savedId(initial):'office';
   load(initial,source,!!rows||profile?.format==='letter-reading-profile/1');
   observer?.observe(stage);return true;
  }catch(e){box.remove();dialog=null;throw e}
 }
 globalThis.letterStyles=Object.freeze({open,current});
})();
