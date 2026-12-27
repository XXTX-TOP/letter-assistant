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
  const style=b.fixedFamily?' style="font-family:'+b.fixedFamily+';font-kerning:none;font-variant-ligatures:none"':'';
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
 // The current measurement table owns exactly one notice snapshot. A
 // document switch or font/width reset invalidates both at the same time.
 const notices=new WeakMap();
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
 function render(m,target,collect){
  if(!collect)personalFonts.apply(m);
  const desk=$('desk'),oldY=desk.scrollTop,oldX=desk.scrollLeft,g=m.geo,px=layout.units.px(1);
  const room=(g.h-g.printTop-g.safeBottom)*px-(m.gov?0.4:2),measure=$('measure');
  measure.style.width=g.width*px+'px';
  if(measuredWidth!==g.width){resetMetrics();measuredWidth=g.width}
  const pp=[[]],nextHeights=new Map(),issues=[];
  let used=0;
  const geometryKey=s=>s.replace(/ data-offset="\d+"| data-block="\d+" data-shift="\d+"/g,'');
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
  function grid(b){
   const start=tableOpen(b),end='</table>',head=row(b,0),base=size(start+head+end);
   let html=start+head,h=base,rows=0;
   for(let i=1;i<b.rows.length;i++){
    const s=row(b,i),height=size(start+head+s+end)-base;
    if(used+h+height>room){
     if(rows)put(html+end,h);
     next();rows=0;html=start+head;h=base;
    }
    html+=s;h+=height;rows++;
   }
   if(rows)put(html+end,h);
  }
  function split(b){
   const positions=northLayout.cursor(b.text),count=positions.count,line=b.line*px;
   let index=0,offset=b.offset||0;
   while(index<count){
    if(used&&room-used<line*2)next();
    const max=Math.min(count-index,2000);
    const at=n=>paragraph(b,b.text.slice(positions.at(index),positions.at(index+n)),offset,index!==0,index+n===count);
    if(index+max===count&&size(at(max))<=room-used){put(at(max));return}
    let lo=0,hi=max;
    while(lo<hi){
     const n=Math.ceil((lo+hi)/2);
     if(size(at(n))<=room-used)lo=n;else hi=n-1;
    }
    if(!lo&&used){next();continue}
    if(!lo){put(at(max));return}
    if(count-index-lo<15&&lo>40)lo-=Math.min(28,Math.floor(lo/2));
    while(lo>1&&(/[，。！？、）”》；：]/.test(b.text[positions.at(index+lo)])||/[（“《]/.test(b.text[positions.at(index+lo-1)])))lo--;
    const s=at(lo);put(s);offset+=positions.at(index+lo)-positions.at(index);index+=lo;next();
   }
  }
  const paragraphs=[];
  m.items.forEach((b,i)=>{b.previewIndex=i});
  const notice=projectDocs.noticeBrand(m.kind)&&m.items.every(b=>b.type==='p');
  const previous=notice&&target==='docBody'?notices.get(heights):null;
  const prior=previous?.kind===m.kind?previous:null;
  if(m.items.length>=24||notice){
   const collect=add=>m.items.forEach((b,i)=>{
    if(b.type!=='p'||b.text.length>2000)return;
    let row=reuseParagraph(prior?.paragraphs[i],b);
    if(!row){
     const html=single(b);
     // Only primitive inputs. Rich runs, lists and font-dependent tracking
     // always use the formatter. Never cache the whole draft or a logo URL.
     const save=notice&&!b.reportSpacing&&Object.values(b).every(v=>typeof v!=='object');
     row={html,key:geometryKey(html),snapshot:save?{...b}:null};
    }
    paragraphs[i]=row;
    if(add)add(row.key,row.html);
   });
   if(m.items.length>=24)measureParagraphs(measure,nextHeights,collect);
   else collect(null);
  }
  const measured=(b,i)=>paragraphs[i]?size(paragraphs[i].html,paragraphs[i].key):size(single(b));
  m.items.forEach((b,i)=>{
   if(b.pageBefore)next();
   if(b.type==='grid'){grid(b);return}
   const html=paragraphs[i]?.html??single(b),h=size(html,paragraphs[i]?.key);
   let reserve=0;
   // Reserve the entire connected signature/receipt block, even after a closing or heading.
   for(let j=i+1;j<m.items.length&&m.items[j-1].keep&&reserve<room&&j<=i+8;j++){
    const after=m.items[j];
    reserve+=after.type==='grid'?size(tableOpen(after)+row(after,0)+row(after,1)+'</table>'):
     after.type==='p'&&!after.together?Math.min(measured(after,j),after.line*px*2):measured(after,j);
   }
   if(used&&h+reserve<=room&&used+h+reserve>room&&(!b.flow||b.keep||b.together||h<=b.line*px*2.25))next();
   if(b.type==='p'&&!b.together&&h>b.line*px*2.25&&used+h>room)split(b);
   else put(html,h);
  });
  if(!m.items.length)put('<div class="dim">请在左侧填写标题和正文。</div>');
  measure.replaceChildren();
  if(collect)return collect(pp,issues);
  heights=nextHeights;
  updateSheets(pp,m,px,0,prior?.pages);
  if(notice)notices.set(nextHeights,{kind:m.kind,paragraphs,pages:pp});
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
