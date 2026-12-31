// Paginate measured native text and table rows. Only rendered markup enters the view.
const projectPreview=(()=>{
 // Linux fontconfig can silently substitute different fonts for the same
 // Latin name. Use each paragraph's selected face for ASCII in that build.
 // Explicitly verified OFD faces still override the live preview below.
 const latinPrefix=globalThis.document?.documentElement?.dataset?.layoutFonts==='bundled'?'':'"Times New Roman",';
 function header(m){
  const g=m.geo,{effective,code,branding}=m.header;
  const h=`top:${g.header/20}pt;left:${g.l/20}pt;right:${g.r/20}pt`;
  if(m.header.groupReport)return '<div data-field="handoverTitle" class="groupPaperText groupPaperHead" style="'+h+'">'+esc(code)+'</div>';
  if(m.liftPaper)return '<img class="liftBackdrop" alt="北方物业电梯维保底图" src="'+vectorData('paper')+'">';
  if(m.header.notice)return m.header.marks.map(({side,source,w,h,y,url})=>{
   const src=source==='custom'?url:vectorData(source==='north'?'gold':'seal');
   const alt=source==='custom'?'自定义页眉标识':source==='north'?'北方物业':'金钥匙标识';
   return '<img class="noticeMark" draggable="false" alt="'+alt+'" src="'+src+'" style="position:absolute;pointer-events:none;'+side+':'+(side==='left'?g.l:g.r)/20+'pt;top:'+y+'pt;width:'+w+'pt;height:'+h+'pt">';
  }).join('');
  if(m.assessment){
   const mark=branding?'<img src="'+vectorData('color')+'" alt="北方物业">':'';
   return '<div class="workFormHead assessmentHead song" style="'+h+'">'+mark+
    '<span><span data-field="wfeffectiveOn">生效时间：'+esc(effective)+'</span><br>'+
    '<span data-field="wfformNumber">文件编号：'+esc(code)+'</span></span></div>';
  }
  if(m.interview){
   const mark=branding?'<img src="'+vectorData('color')+'" alt="北方物业">':'';
   return '<div class="workFormHead interviewHead song" style="'+h+'">'+mark+'<span data-field="wfeffectiveOn">'+
    (effective?'生效时间：'+esc(effective):'')+'</span><b data-field="wfheadline">'+esc(m.header.title)+'</b></div>';
  }
  if(m.formCode){
   const mark=branding?'<img src="'+vectorData('color')+'" alt="北方物业">':'';
   return '<div class="workFormHead song" style="'+h+'">'+mark+'<b style="font-size:'+m.header.pt+'pt">'+esc(m.header.title)+'</b><span>文件编号：'+esc(code)+'</span></div>';
  }
  if(m.contract){
   const annual=m.contract==='service';
   const background=m.header.watermark?'<img class="contractWater" alt="" style="top:'+((g.h+g.t-g.b)/40)+'pt" src="'+contractImages.watermark+'">':'';
   const mark=branding?'<img alt="北方物业" src="'+vectorData('color')+'">':'';
   return background+'<div class="contractHead song'+(annual?' annual':'')+'" style="'+h+'">'+mark+'<span>'+esc(code)+'</span></div>';
  }
  if(m.request){
   const mark=branding?'<img src="'+vectorData('color')+'" alt="北方物业">':'';
   return `<div class="requestHead${branding?'':' noBrand'}" style="${h};font-size:${m.header.pt}pt" data-field="number">${mark}<span>${esc(code)}</span></div>`;
  }
  const style=document.documentElement.style;
  if(branding&&!style.getPropertyValue('--record-mark')){
   style.setProperty('--record-mark','url("'+vectorData('gold')+'")');
   style.setProperty('--record-key','url("'+vectorData('seal')+'")');
  }
  return `<div class="recordHead song" style="${h}"><div class="recordDate" data-field="effective">${effective?'生效时间：'+esc(effective):''}</div>
   <div class="recordLine">${branding?'<i class="recordMark"></i>':''}<b>会议内容记录</b>
    <span data-field="recordCode">${code?'文件编号：'+esc(code):''}</span>${branding?'<i class="recordKey"></i>':''}</div></div>`;
 }
 function footer(m,index,total){
  if(m.pageStyle==='none')return '';
  const label=m.pageStyle==='single'?String(index):m.pageStyle==='dash'?'— '+index+' —':'第 '+index+' 页 共 '+total+' 页';
  if(m.groupReport){
   const dept=m.groupReport.department;
   return `<div data-field="pageStyle" class="pagenum groupPaperText groupPaperHead" style="bottom:${m.geo.footer/20}pt;left:${m.geo.l/20}pt;right:${m.geo.r/20}pt">${dept?esc(dept)+'  |  ':''}${label}</div>`;
  }
  if(m.gov){
   const side=index%2?'right':'left',offset=(side==='right'?m.geo.r:m.geo.l)+m.geo.pageInset;
   return '<div class="pagenum" data-field="pageStyle" style="bottom:'+m.geo.footer/20+'pt;font-size:14pt;line-height:15pt;text-align:'+side+';'+side+':'+offset/20+'pt">'+label+'</div>';
  }
  return `<div data-field="pageStyle" class="pagenum" style="bottom:${m.geo.footer/20}pt">${label}</div>`;
 }
 function paragraph(b,s=b.text,offset=b.offset,continued=false,last=true){
  const anchor=' data-block="'+b.previewIndex+'" data-shift="'+((offset||0)-(b.offset||0))+'"';
  const tag=b.field==='body'&&offset!=null?' data-offset="'+offset+'"':'';
  let adjust=b.underline?';text-decoration:underline':b.tracking?';letter-spacing:'+b.tracking/20+'pt':b.reportSpacing?(originalFace?';letter-spacing:-.025em':";font-feature-settings:'palt'"):'';
  if(b.gov){
   const face={'方正小标宋简体':'var(--face-fzSmall,"Letter Song")','黑体':'"黑体",SimHei,"Noto Sans CJK SC",sans-serif',
    '楷体_GB2312':'var(--face-kai,"Letter Fang")','仿宋_GB2312':'var(--face-fang,"Letter Fang")'}[b.font];
   adjust+=';font-family:'+latinPrefix+(face||'"Letter Fang"')+',"Letter Song",serif';
   if(b.rule)adjust+=';border-bottom-color:#f00;padding-bottom:'+b.ruleGap/20+'pt';
   if(b.issue)adjust+=';display:flex;align-items:baseline;justify-content:space-between;padding-inline:'+b.issue.inset/20+'pt';
   if(b.fixedFamily)adjust+=';font-family:'+b.fixedFamily+';font-kerning:none;font-variant-ligatures:none';
  }
  if(b.shade)adjust+=';background-color:#'+b.shade+';background-clip:content-box';
  if(b.titleRule)adjust+=';border-bottom:1pt solid #4f81bd;padding-bottom:4pt;margin-bottom:5pt';
  const style=`font-size:${b.size}pt;line-height:${b.line/20}pt;color:#${b.color||'111111'};text-align:${b.align==='both'?'justify':b.align};text-indent:${continued?0:b.indent}em;padding-top:${continued?0:b.before/20}pt;padding-bottom:${last?b.after/20:0}pt;margin-left:${(b.left||0)/20}pt${adjust}`;
  const label=b.strong&&!continued&&/^[^：；。\n]{1,48}[：；]/.exec(s);
  const part=(v,at=0)=>textMarks.html(v,b.marks,esc,(offset||0)-(b.offset||0)+at);
  let value=label?(b.labelColor?'<b style="color:#'+b.labelColor+'">':'<b>')+part(label[0])+'</b>'+part(s.slice(label[0].length),label[0].length):part(s);
  if(b.issue){
   const {number,label,signer}=b.issue;
   const family=b.fixedSigner||latinPrefix+'var(--face-kai,"Letter Fang"),serif';
   value='<span data-number>'+part(number)+'</span><span>'+part(label,number.length)+
    '<span data-signer style="font-family:'+esc(family)+'">'+part(signer,number.length+label.length)+'</span></span>';
  }
  if(b.handLines)value=value.replace(/_{4,}/g,'<span class="song">$&</span>');
  const seq=b.list&&!continued?' data-seq="'+b.list.n+'."':'';
  return `<div class="docP${b.role==='title'?' docMainTitle':''}${b.bold?' docBold':''}${b.font==='宋体'?' song':b.font==='Noto Sans CJK SC'?' groupPaperText':''}${b.rule?' docRule':''}${b.role==='receipt'?' docReceipt':''}" data-field="${b.field}"${tag}${seq}${anchor} style="${b.gov?esc(style):style}">${value}</div>`;
 }
 function tableOpen(b){
  const sum=b.widths.reduce((a,x)=>a+x,0);
  const style=b.fixedFamily?' style="font-family:'+esc(b.fixedFamily)+';font-kerning:none;font-variant-ligatures:none"':'';
  return '<table class="docGrid '+b.type+(b.rateGrid?' rateGrid':b.groupGrid?' groupPaperTable groupPaperText':'')+(b.contract?' song':'')+'"'+style+' data-field="'+b.field+'"><colgroup>'+b.widths.map(w=>'<col style="width:'+100*w/sum+'%">').join('')+'</colgroup>';
 }
 function row(b,i){
  const form=b.type==='form';
  const cells=b.rows[i].map((s,j)=>{
   const name=form?[['','title','','venue'],['','date'],['','host','','recorder']][i][j]:b.field;
   const cls=form&&j%2===0?'spread':form&&i===1||!form&&i&&j===1?'left':'';
   const span=form&&i===1&&j===1?3:1;
   const path=b.rateGrid||b.groupGrid?b.origins[i]?.[j]||'':form||!j||b.contract?'':i?'rows.'+b.indices[i-1]+'.'+(j-1):'headers.'+(j-1);
   return `<td data-field="${name}" data-origin="${path}" data-start="" class="${cls}" colspan="${span}">${textMarks.html(s,b.marks?.[i]?.[j],esc)}</td>`;
  });
  return `<tr class="${form||!b.groupGrid&&i===0&&!b.fixedFamily?'song':b.rateGrid&&i>=b.subtotal?'docBold':''}" style="height:${b.heights[i]/20}pt">${cells.join('')}</tr>`;
 }
 function workTable(b){
  const total=b.widths.reduce((a,n)=>a+n,0);
  const cols=b.widths.map(w=>'<col style="width:'+100*w/total+'%">').join('');
  const rows=b.rows.map(r=>{
   const cells=r.cells.map(c=>{
    if(c.merge==='continue')return '';
    const ps=c.paras.map(p=>{
     const v=p.pics?p.pics.map(({photo,w,h})=>'<img alt="现场照片" src="'+photoURL(photo)+'" style="width:'+w/20+'pt;height:'+h/20+'pt">').join(' '):textMarks.html(p.text,p.marks,esc)||'&#8203;';
     return `<div data-field="wf${p.key}" data-origin="${esc(p.path||'')}" data-start="${p.offset??''}" data-prefix="${p.prefix||0}" style="${p.color?'color:#'+p.color+';':''}${p.bold?'font-weight:bold;':''}font-size:${p.size}pt;line-height:${p.line/20}pt;text-align:${p.align};margin-left:${(p.left||0)/20}pt;padding:${p.before/20}pt 0 ${p.after/20}pt">${v}</div>`;
    }).join('');
    return '<td colspan="'+c.span+'"'+(c.down?' rowspan="'+c.down+'"':'')+' style="'+(c.fill?'background:#'+c.fill+';':'')+(b.lift?'padding:1.5pt 1.8pt;':'')+'vertical-align:'+(c.top?'top':'middle')+'">'+ps+'</td>';
   }).join('');
   return '<tr class="'+(r.plain?'plain':'')+'" style="height:'+r.height/20+'pt">'+cells+'</tr>';
  });
  return '<table class="workTable song"><colgroup>'+cols+'</colgroup>'+rows.join('')+'</table>'+(b.note?'<div class="workNote song">'+esc(b.note)+'</div>':'');
 }
 function single(b){
  if(b.type==='photoLine')return '<div data-field="'+esc(b.field||'wfphotos')+'" style="text-align:center;line-height:0;height:'+b.line/20+'pt">'+b.pics.map(({photo,w,h})=>'<img alt="'+esc(b.label||'现场照片')+'" src="'+photoURL(photo)+'" style="vertical-align:middle;width:'+w/20+'pt;height:'+h/20+'pt">').join(' ')+'</div>';
  if(b.type==='sheetPage')return workTable(b);
  if(b.type==='form')return tableOpen(b)+b.rows.map((_,i)=>row(b,i)).join('')+'</table>';
  if(b.type==='contractSign')return '<div class="contractSign song" data-field="ctsign">'+b.signature.map(side=>'<div>'+side.map(s=>'<div>'+esc(s)+'</div>').join('')+'</div>').join('')+'</div>';
  if(b.type==='signBox')return `<div class="docSignBox song" data-field="box">${b.label}<div style="height:${b.height/20}pt"></div></div>`;
  return paragraph(b);
 }
 // One generation per live measurement table. Never chain snapshots.
 const plans=new WeakMap();
 function reuseParagraph(row,b){
  const saved=row?.snapshot;
  if(!saved||saved.text!==b.text)return null;
  for(const k in b)if(k!=='offset'&&saved[k]!==b[k])return null;
  for(const k in saved)if(!(k in b))return null;
  if(saved.offset===b.offset)return row;
  // Only the absolute cursor position changed. The original HTML key
  // excludes this attribute. Do not modify the prior snapshot in place.
  if(b.field!=='body'||!Number.isSafeInteger(saved.offset)||!Number.isSafeInteger(b.offset))return null;
  const anchor=' data-field="body" data-offset="';
  const from=anchor+saved.offset+'"';
  if(!row.html.includes(from))return null;
  return {html:row.html.replace(from,anchor+b.offset+'"'),key:row.key,snapshot:{...b}};
 }
 function render(m,target,onPages){
  if(!onPages)personalFonts.apply(m);
  syncMetrics();
  const desk=$('desk'),oldY=desk.scrollTop,oldX=desk.scrollLeft,g=m.geo,px=layout.units.px(1);
  const room=(g.h-g.printTop-g.safeBottom)*px-(m.gov?0.4:2),measure=$('measure');
  measure.style.width=g.width*px+'px';
  if(measuredWidth!==g.width){resetMetrics();measuredWidth=g.width}
  let pp=[[]];
  const nextHeights=new Map(),issues=[];
  let used=0;
  function geometryKey(s){
   if(s.startsWith('<div class="docP')){
    s=s.replace(/^(<div class="docP[^>]*? data-field="[^"]*")(?: data-offset="\d+")?( data-seq="[^"]*")? data-block="\d+" data-shift="\d+"/,'$1$2')
     .replace(/^(<div class="docP[^>]*?;line-height:[\d.]+pt;color:)#[\da-fA-F]{6};/,'$1;');
   }
   return northLayout.metricKey(s);
  }
  function size(s,key=geometryKey(s)){
   let h=nextHeights.get(key)??heights.get(key);
   if(h===undefined){measure.innerHTML=s;h=measure.getBoundingClientRect().height}
   nextHeights.set(key,h);return h;
  }
  function next(){if(used){pp.push([]);used=0}}
  function put(s,h=size(s)){
   if(used+h>room)next();
   if(h>room)issues.push('第 '+pp.length+' 页的表格或整段过高，请缩短或拆分');
   pp[pp.length-1].push(s);used+=h;
  }
  // Fixed-layout tables repeat the same header. Only measure changed rows
  // when column widths, header and font context are still identical.
  function gridModel(b,before){
   const head=tableOpen(b)+row(b,0),end='</table>';
   const same=before?.head===head,base=same?before.base:size(head+end);
   const rows=[],heights=[],changed=[];
   for(let i=1;i<b.rows.length;i++){
    const s=row(b,i);
    rows.push(s);
    if(same&&before.rows[i-1]===s)heights.push(before.heights[i-1]);
    else{
     changed.push(i-1);
     heights.push(0);
    }
   }
   if(!changed.length&&same&&before.rows.length===rows.length)return before;
   const sample=i=>head+rows[i]+end;
   if(changed.length>=4)measureParagraphs(measure,nextHeights,add=>{
    for(const i of changed){
     const html=sample(i);
     add(geometryKey(html),html);
    }
   });
   for(const i of changed)heights[i]=size(sample(i))-base;
   return {head,base,rows,heights,boxes:new Map()};
  }
  function grid(table,before){
   // Individual row advances give a cheap estimate. Confirm the combined
   // table including collapsed borders and fractional row heights before
   // placing it. Back off by complete rows only, repeating the header.
   let start=0;
   while(start<table.rows.length){
    let count=0,h=table.base;
    const free=room-used;
    while(start+count<table.rows.length&&h+table.heights[start+count]<=free){
     h+=table.heights[start+count++];
    }
    if(!count&&used){next();continue}
    const probe=northLayout.prefixProbe(n=>n,n=>{
     if(n===1)return table.base+table.heights[start];
     const html=table.head+table.rows.slice(start,start+n).join('')+'</table>';
     const value=before?.boxes.get(html)??size(html);
     table.boxes.set(html,value);
     return value;
    });
    if(count>1&&probe.at(count).height>free)count=probe.fit(count-1,free);
    else if(count){
     // A sum can also overestimate collapsed rows. Admit the next row
     // only when the complete table fits, with no rounding tolerance.
     while(start+count<table.rows.length&&probe.at(count).height<free&&
           probe.at(count+1).height<=free)count++;
    }
    if(!count&&used){next();continue}
    count=Math.max(count,1);
    const html=table.head+table.rows.slice(start,start+count).join('')+'</table>';
    put(html,probe.at(count).height);
    start+=count;
    if(start<table.rows.length)next();
   }
  }
  function split(b){
   const positions=northLayout.cursor(b.text),count=positions.count,line=b.line*px;
   let index=0,offset=b.offset||0;
   while(index<count){
    if(used&&room-used<line*2)next();
    const max=Math.min(count-index,2000);
    const at=n=>paragraph(b,b.text.slice(positions.at(index),positions.at(index+n)),offset,index!==0,index+n===count);
    const probe=northLayout.prefixProbe(at,size);
    const emit=n=>{const row=probe.at(n);put(row.html,row.height)};
    if(index+max===count&&probe.at(max).height<=room-used){emit(max);return}
    let lo=probe.fit(max,room-used);
    if(!lo&&used){next();continue}
    if(!lo)lo=1;
    lo=northLayout.pageCut(b.text,positions,index,lo,probe,line,
     (at,shift)=>size(paragraph(b,b.text.slice(at),offset+shift,true,false)),false,
     index+max===count?probe.at(max).height-(b.after||0)*px:0,
     used>0&&index+max===count&&probe.at(max).height<=room);
    if(!lo&&used){next();continue}
    emit(lo);offset+=positions.at(index+lo)-positions.at(index);index+=lo;
    if(index<count)next();
   }
  }
  const paragraphs=[];
  m.items.forEach((b,i)=>{b.previewIndex=i});
  const previous=plans.get(heights);
  const prior=!onPages&&previous&&previous.kind===m.kind&&previous.room===room?previous:null;
  const blocks=[],tables=[];
  function tableAt(i){
   return tables[i]??=gridModel(m.items[i],prior?.blocks[i]?.table);
  }
  // One local proof per render. A paste across many paragraphs still uses
  // the existing batch reader. Split blocks require full pagination.
  let triedLine=false;
  function reuseLines(i,b,row){
   const old=prior?.paragraphs[i],block=prior?.blocks[i],before=old?.snapshot;
   if(triedLine||!before||!block||block.fragments||!row.snapshot||!document.createRange||
      before.field!=='body'||typeof before.text!=='string'||before.marks||
      b.field!=='body'||!Number.isSafeInteger(b.offset)||before.offset!==b.offset||
      b.text.length<96||b.strong||b.marks||heights.has(row.key)||nextHeights.has(row.key)||
      before.text===b.text||old.html!==paragraph(b,before.text))return;
   triedLine=true;
   const frame=$('sheets').children[block.page];
   const node=frame&&plainParagraphNode(frame,String(b.offset),before.text);
   if(node&&block.h>0&&verifyLineEdit(node,before.text,b.text,measure))nextHeights.set(row.key,block.h);
  }
  const collect=add=>m.items.forEach((b,i)=>{
   if(b.type==='grid')return;
   let row=b.type==='p'?reuseParagraph(prior?.paragraphs[i],b):null;
   if(!row){
    const html=single(b);
    // Mutable objects (marks, images, lists) must be formatted again.
    const save=b.type==='p'&&!b.reportSpacing&&
     Object.values(b).every(v=>v===null||typeof v!=='object');
    row={html,key:geometryKey(html),snapshot:save?{...b}:null};
    if(save&&prior)reuseLines(i,b,row);
   }
   paragraphs[i]=row;
   if(add&&b.type==='p'&&b.text.length<=2000)add(row.key,row.html);
  });
  if(m.items.length>=24)measureParagraphs(measure,nextHeights,collect);
  else collect(null);
  function measured(i){
   const part=paragraphs[i];
   if(part)return size(part.html,part.key);
   const table=tableAt(i);
   return table.base+(table.heights[0]||0);
  }
  // Reuse a block once its incoming height, keep chain and placement
  // policy converge. Multi-page blocks need exact output, not just height.
  m.items.forEach((b,i)=>{
   if(b.pageBefore)next();
   const page=pp.length-1,slot=pp[page].length,entry=used;
   const part=paragraphs[i];
   let table=part?null:tableAt(i);
   const h=part?measured(i):0;
   let reserve=0;
   for(let j=i+1;part&&j<m.items.length&&m.items[j-1].keep&&reserve<room&&j<=i+8;j++){
    const after=m.items[j],height=measured(j);
    reserve+=after.type==='p'&&!after.together?Math.min(height,after.line*px*2):height;
   }
   const flags=(b.keep?1:0)|(b.together?2:0)|(b.flow?4:0);
   const old=prior?.blocks[i];
   const same=old&&old.type===b.type&&old.entry===entry&&old.h===h&&
    old.flags===flags&&old.line===b.line&&old.reserve===reserve;
   if(same&&!old.fragments){
    if(old.advance)next();
    pp[pp.length-1].push(part.html);used=old.exit;
    blocks.push(old.page===pp.length-1?old:{...old,page:pp.length-1});return;
   }
   if(same&&old.fragments&&(table?table===old.table:
      part.snapshot&&prior.paragraphs[i]===part)){
    for(let j=0;j<old.fragments.length;j++){
     if(j)pp.push([]);
     for(const html of old.fragments[j])pp[pp.length-1].push(html);
    }
    used=old.exit;blocks.push(old);return;
   }
   const warnings=issues.length;
   let multi=!!table;
   if(table){
    if(table===old?.table)table={...table,boxes:new Map()};
    grid(table,old?.table);
   }
   else{
    if(used&&h+reserve<=room&&used+h+reserve>room&&(!b.flow||b.keep||b.together||h<=b.line*px*2.25))next();
    if(b.type==='p'&&!b.together&&h>b.line*px*2.25&&used+h>room){multi=true;split(b)}
    else put(part.html,h);
   }
   // Replay relative to the current page, never restore an old page number
   // or suppress a warning for an oversize block.
   const fragments=multi?pp.slice(page).map((items,j)=>items.slice(j?0:slot)):null;
   blocks.push(issues.length===warnings?{type:b.type,flags,line:b.line,entry,h,reserve,table,
    advance:pp.length-1>page,page:pp.length-1,exit:used,fragments}:null);
  });
  if(prior)pp.forEach((parts,i)=>{
   const saved=prior.pages[i];
   if(saved&&parts.length===saved.length&&parts.every((s,j)=>s===saved[j]))pp[i]=saved;
  });
  if(!m.items.length)put('<div class="dim">请在左侧填写标题和正文。</div>');
  measure.replaceChildren();
  if(onPages)return onPages(pp,issues);
  heights=nextHeights;
  updateSheets(pp,m,px,0,prior?.pages);
  plans.set(nextHeights,{kind:m.kind,paragraphs,pages:pp,room,blocks});
  zoom(false);desk.scrollTop=oldY;desk.scrollLeft=oldX;followInput(target);countPages();
  return issues;
 }
 function review(m,issues){
  const root=$('sheets'),result=issues.slice();
  const visible=Array.from(root.querySelectorAll('.docP')).map(p=>p.textContent).join('');
  if(visible!==m.items.filter(i=>i.type==='p').map(i=>i.text).join(''))result.push('正文不完整，请核对预览');
  const pages=Array.from(root.querySelectorAll('.paper'));
  pages.forEach((page,i)=>{
   const header=page.querySelector('.recordHead,.requestHead,.contractHead,.workFormHead'),foot=page.querySelector('.pagenum'),bottom=foot?.previousElementSibling||page.lastElementChild;
   const top=header?.nextElementSibling;
   if(m.request&&m.header.wide)result.push('页眉文号过长，请缩短项目简称或自定文号');
   if(page.scrollWidth>page.clientWidth+1||page.scrollHeight>page.clientHeight+1||header&&header.scrollWidth>header.clientWidth+1)result.push('第 '+(i+1)+' 页超出版面');
   if(top&&top.getBoundingClientRect().top<header.getBoundingClientRect().bottom-1)result.push('请缩短页眉编号或日期');
   if(foot&&bottom&&foot.getBoundingClientRect().top+1<bottom.getBoundingClientRect().bottom)result.push('请检查第 '+(i+1)+' 页页脚');
   if(page.querySelector('.grid tr:only-child'))result.push('明细表缺少数据行');
  });
  const report=$('report'),fmt=v=>layout.units.mm(v).toFixed(1);
  report.textContent=result.length?[...new Set(result)].join('。'):'检查通过 · '+pages.length+' 页 · 版心宽 '+fmt(m.geo.width)+' mm。当前为模拟排版预览。可点“精准校验”核对实际分页。';
  report.hidden=false;return result;
 }
 return {render,review,header,footer};
})();
