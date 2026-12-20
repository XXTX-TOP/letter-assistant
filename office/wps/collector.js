// WPS desktop JavaScript API. All host reads use temporary Range objects.
// The caller chooses whether any text is retained after the snapshot.
(function(root,make){
 if(typeof module!=='undefined')module.exports=make;
 else root.wpsSampler=make(root.letterPrintRules,root.letterFontCheck);
})(globalThis,function makeSampler(rules,fontCheck){
 'use strict';
 const info={adjusted:1,page:3,count:4,x:5,y:6,line:10};
 const owners=new WeakMap();
 const roles=Object.entries(rules?.roles||{}).map(([role,source])=>[role,new RegExp(source)]);
 const attempt=f=>{try{return f()??null}catch(_){return null}};
 const number=v=>typeof v==='number'&&Number.isFinite(v)&&v!==9999999?v:null;
 const index=v=>Number.isSafeInteger(number(v))&&v>=0?v:null;
 const positive=v=>index(v)>0?v:null;
 const string=v=>typeof v==='string'?v:null;
 const get=(range,key)=>number(attempt(()=>range.Information(info[key])));
 const pos=(range,key)=>{const n=get(range,key);return n===-1?null:n};
 const point=(doc,at)=>at===null?null:attempt(()=>doc.Range(at,at));
 const content=doc=>attempt(()=>doc.Content)||attempt(()=>doc.Range());
 const countOf=doc=>index(attempt(()=>doc.Paragraphs.Count));
 const pageOf=range=>positive(get(range,'page'));
 const readable=(obj,key)=>typeof attempt(()=>obj[key])==='function';
 function classify(text){
  const value=text.trim().replace(/[\r\n\u0007]+$/g,'');
  if(!value)return 'empty';
  if(value.length>120)return 'body';
  for(const [role,re] of roles)if(re.test(value))return role;
  return 'body';
 }
 function metrics(object,keys){
  const out={};
  for(const key of keys)out[key[0].toLowerCase()+key.slice(1)]=number(attempt(()=>object[key]));
  return out;
 }
 function fontOf(range){
  const font=attempt(()=>range.Font);
  return {font:string(attempt(()=>font.NameFarEast))||string(attempt(()=>font.Name))||null,
   fontSize:number(attempt(()=>font.Size))};
 }
 function coordinates(range){
  return {page:pageOf(range),adjustedPage:positive(get(range,'adjusted')),line:positive(get(range,'line')),
   x:pos(range,'x'),y:pos(range,'y')};
 }
 function capabilities(app){
  const doc=attempt(()=>app.ActiveDocument),body=content(doc),file=attempt(()=>app.FileSystem);
  const sample=point(doc,index(attempt(()=>body.Start)))||body;
  const path=readable(app,'FileDialog')&&readable(file,'Exists');
  return {active:!!doc,read:!!doc&&countOf(doc)!==null,
   pageCount:positive(get(body,'count')),pageNumber:pageOf(sample)!==null,
   pageRanges:readable(doc,'Range')&&(readable(body,'GoTo')||readable(doc,'GoTo')),
   positions:pos(sample,'x')!==null&&pos(sample,'y')!==null,
   characters:index(attempt(()=>doc.Characters.Count))!==null,pageSetup:!!attempt(()=>doc.PageSetup),
   // Never touch the potentially large, sensitive WordOpenXML getter here.
   xml:doc?'on-demand':null,
   pdf:!!doc&&path&&readable(doc,'ExportAsFixedFormat'),
   saveText:path&&readable(file,'writeFileString')};
 }
 // Enumerate independent physical-page boundaries, never selection.GoTo.
 // Reject missing, repeated or reordered offsets, and verify the actual page
 // at both edges of every slice. A partial series is never advertised as pages.
 async function splitPages(doc,body,total,text,include,yieldIfNeeded){
  const start=index(attempt(()=>body.Start)),end=index(attempt(()=>body.End));
  if(!total||total>1500||start===null||end===null||end<start)return [];
  const pages=[];
  for(let n=1;n<=total;n++){
   const entry=n===1?start:index(attempt(()=>doc.Range().GoTo(1,1,n).Start)??attempt(()=>doc.GoTo(1,1,n).Start));
   if(entry===null||entry>=end||(n>1&&entry<=pages[n-2].start)||pageOf(point(doc,entry))!==n)return [];
   pages.push({number:n,start:entry});
   if(n%32===0)await yieldIfNeeded();
  }
  let cursor=0;
  for(const page of pages){
   page.end=pages[page.number]?.start??end;
   if(pageOf(point(doc,page.end-1))!==page.number)return [];
   const span=attempt(()=>doc.Range(page.start,page.end));
   if(!span||attempt(()=>span.Start)!==page.start||attempt(()=>span.End)!==page.end)return [];
   const value=string(attempt(()=>span.Text));
   if(value===null||!text.startsWith(value,cursor))return [];
   cursor+=value.length;page.length=value.length;
   if(include)page.text=value;
   if(page.number%32===0)await yieldIfNeeded();
  }
  return cursor===text.length?pages:[];
 }
 function spanPages(start,end,pages){
  if(!pages.length||start===null||end===null||end<start||start<pages[0].start||end>pages[pages.length-1].end)return [];
  let left=0,right=pages.length;
  while(left<right){
   const mid=(left+right)>>>1;
   if(pages[mid].end<=start)left=mid+1;
   else right=mid;
  }
  const result=[];
  for(let i=left;i<pages.length&&pages[i].start<Math.max(end,start+1);i++)result.push(pages[i].number);
  return result;
 }
 function paragraph(doc,range,i,pages,total,include){
  const start=index(attempt(()=>range.Start)),end=index(attempt(()=>range.End));
  const value=string(attempt(()=>range.Text));
  if(value===null)throw Error('第 '+(i+1)+' 段无法读取，未生成报告。请在 WPS 原稿中核对只读或受保护区域。');
  const first=point(doc,start)||attempt(()=>range.Characters.First);
  const position=coordinates(first);
  const list=spanPages(start,end,pages);
  const last=point(doc,end===null?null:Math.max(start??0,end-1));
  const endPage=pageOf(last)||pageOf(attempt(()=>range.Characters.Last))||pageOf(range);
  if(!pages.length&&position.page&&endPage>=position.page&&endPage<=(total||1500)&&endPage-position.page<1500){
   for(let n=position.page;n<=endPage;n++)list.push(n);
  }
  const format=attempt(()=>range.ParagraphFormat);
  return {index:i,start,end,role:classify(value),length:value.length,pages:list,...position,endPage,
   ...fontOf(range),...metrics(format,['Alignment','FirstLineIndent','LeftIndent','RightIndent','LineSpacing',
    'LineSpacingRule','SpaceBefore','SpaceAfter','KeepWithNext','KeepTogether','WidowControl']),
   ...(include?{text:value}:{})};
 }
 function active(app){
  const doc=attempt(()=>app.ActiveDocument);
  if(!doc)throw Error('请先在 WPS 文字桌面客户端打开要核对的文档。');
  return doc;
 }
 function sameDocument(app,doc){
  // WPS versions may expose a new proxy on each call. Never serialize its
  // identifying path, even in warnings or the default output filename.
  const other=active(app);
  if(other===doc)return;
  const name=attempt(()=>doc.FullName);
  if(!name||name!==attempt(()=>other.FullName))throw Error('当前文档已切换，请重新采集。');
 }
 // The automatic check deliberately does not request WordOpenXML, read the
 // source file or infer successful embedding from a save preference.
 async function inspectFonts(app,cancelled=()=>false){
  const doc=attempt(()=>app.ActiveDocument);
  if(!doc)return null;
  const refs=fontCheck.references(),count=countOf(doc);
  if(count===null)return fontCheck.compare(refs,null);
  const current=()=>{
   if(cancelled())throw Error('已取消字体检查。');
   sameDocument(app,doc);
  };
  const pause=async()=>{await new Promise(resolve=>setTimeout(resolve,0));current()};
  current();
  if(count>512)refs.limit();
  for(let i=1;i<=Math.min(count,512);i++){
   const range=attempt(()=>doc.Paragraphs.Item(i).Range),font=attempt(()=>range.Font);
   refs.use(attempt(()=>range.Text),slot=>{
    if(slot==='eastAsia')return attempt(()=>font.NameFarEast);
    if(slot==='cs')return attempt(()=>font.NameBi);
    if(slot==='hAnsi')return attempt(()=>font.NameOther);
    return attempt(()=>font.NameAscii)??attempt(()=>font.Name);
   });
   if(i%24===0)await pause();
  }
  const catalog=attempt(()=>app.FontNames),size=positive(attempt(()=>catalog.Count));
  if(!refs.found.size||!size||size>4096)return fontCheck.compare(refs,null);
  const names=[];
  for(let i=1;i<=size;i++){
   names.push(attempt(()=>catalog.Item(i)));
   if(i%128===0)await pause();
  }
  current();
  if(countOf(doc)!==count||attempt(()=>catalog.Count)!==size)throw Error('字体或正文有变化，请复查。');
  return fontCheck.compare(refs,names);
 }
 function fontEvents(app,{change,hide,show}){
  const events=attempt(()=>app.ApiEvent),registered=new Set();
  if(!readable(events,'AddApiEventListener')||!readable(events,'RemoveApiEventListener'))return null;
  function add(name,handler){
   if(registered.has(name))return true;
   try{
    if(events.AddApiEventListener(name,handler)===false)return false;
    registered.add(name);
    return true;
   }catch(_){return false}
  }
  function remove(name){
   if(registered.delete(name))attempt(()=>events.RemoveApiEventListener(name));
  }
  // Only register application document listeners if the host offers a way
  // to suspend them when the task pane itself is hidden.
  if(!add('AfterTaskPaneHidden',hide))return null;
  if(!add('AfterTaskPaneShow',show)){remove('AfterTaskPaneHidden');return null}
  return {
   resume(){add('DocumentOpen',change);add('WindowActivate',change)},
   pause(){remove('DocumentOpen');remove('WindowActivate')},
   close(){for(const name of registered)remove(name)}
  };
 }
 async function read(app,{text=false,characters=null,progress=()=>{},cancelled=()=>false,platform=null}={}){
  if(!roles.length)throw Error('未加载共享排版规则，请打开完整的 WPS 加载项。');
  text=text===true;
  const doc=active(app),available=capabilities(app),body=content(doc);
  const total=available.pageCount,count=countOf(doc),warnings=[];
  if(count===null)throw Error('未取得段落数量，无法检查正文。页眉、页脚和只读区域均未核对。');
  if(count>12000)throw Error('超过 12,000 段，请用较小的样稿采集。');
  const chars=characters?attempt(()=>doc.Characters):null;
  if(characters&&(!positive(characters.start)||!positive(characters.count)||characters.count>256||
    characters.start+characters.count-1>(index(attempt(()=>chars.Count))??0)))
   throw Error('字符样本从第 1 个字符起编号，一次最多 256 个，结束位置不能超过文档范围。');
  const snapshot=string(attempt(()=>body.Text));
  const start=index(attempt(()=>body.Start)),end=index(attempt(()=>body.End));
  const current=()=>{
   if(cancelled())throw Error('本次采集已取消。');
   sameDocument(app,doc);
  };
  const pause=async()=>{await new Promise(resolve=>setTimeout(resolve,0));current()};
  current();
  // PageSetup distances describe margins, not the text or images in a
  // header. Do not request WordOpenXML, story ranges or a different view.
  const mode=attempt(()=>doc.ReadOnly);
  const coverage={header:'not-read',footer:'not-read',protectedParts:'unverified',
   documentReadOnly:typeof mode==='boolean'?mode:null};
  warnings.push((coverage.documentReadOnly?'当前文档为只读。':'')+
   '本次排版检查仅覆盖正文，未读取页眉、页脚和浮动文本框。只读或受保护区域的完整性需在原稿中核对。');
  if(snapshot===null)warnings.push('未能读取完整正文，仅按可读段落采集，无法核对全文是否发生变动。');
  const pages=snapshot===null?[]:await splitPages(doc,body,total,snapshot,text,pause);
  if(!pages.length)warnings.push('仅有段落数据。无法核实完整的物理页边界，未生成逐页内容。');
  const paragraphs=[],samples=[];
  for(let i=0;i<count;i++){
   const range=attempt(()=>doc.Paragraphs.Item(i+1).Range);
   paragraphs.push(paragraph(doc,range,i,pages,total,text));
   if((i+1)%32===0){progress(i+1,count);await pause()}
  }
  if(paragraphs.some(p=>!p.pages.length))warnings.push('部分段落未取得完整页码，未推算未知位置。');
  if(characters)for(let i=0;i<characters.count;i++){
   const n=characters.start+i,range=attempt(()=>chars.Item(n));
   if(!range)throw Error('无法读取第 '+n+' 个字符，未保留不完整的样本。');
   // Information(3) is the active end. A character immediately before a
   // page break must be attributed to its start, not the following page.
   const first=point(doc,index(attempt(()=>range.Start)))||range;
   const sample={index:n-1,...coordinates(first),...fontOf(range)};
   if(text)sample.text=string(attempt(()=>range.Text));
   samples.push(sample);
   if((i+1)%32===0)await pause();
  }
  if(samples.some(p=>p.x===null||p.y===null))warnings.push('部分字符坐标不可用，可能在可视区域以外，已保留为空。');
  const setup=metrics(attempt(()=>doc.PageSetup),['PageWidth','PageHeight','TopMargin','BottomMargin',
   'LeftMargin','RightMargin','HeaderDistance','FooterDistance']);
  // A layout change can shift a page break without changing the page count.
  for(const page of pages){
   if(pageOf(point(doc,page.start))!==page.number||pageOf(point(doc,page.end-1))!==page.number)
    throw Error('采集期间页边界有变化，已舍弃本次结果，请暂停编辑后重试。');
   if(page.number%32===0)await pause();
  }
  current();
  const after=content(doc);
  if(countOf(doc)!==count||index(attempt(()=>after.Start))!==start||index(attempt(()=>after.End))!==end||
     positive(get(after,'count'))!==total||string(attempt(()=>after.Text))!==snapshot)
   throw Error('采集期间正文或页数发生变化，已舍弃本次结果，请暂停编辑后重试。');
  progress(count,count);
  const report={format:'letter-layout/v1',engine:'WPS',source:'WPS JS',version:string(attempt(()=>app.Version)),
   platform:string(platform),rules:rules.schema,scope:'body',includesText:text,capturedAt:new Date().toISOString(),
   available,warnings,coverage,pageCount:total,pagination:pages.length?'physical-pages':'paragraphs-only',pages,paragraphs,
   characters:samples,metadata:{unit:'pt',origin:'page',lengthUnit:'utf16',pageSetup:setup}};
  owners.set(report,doc);
  return report;
 }
 function xml(doc){
  const value=string(attempt(()=>doc.WordOpenXML));
  if(!value||!/^\s*</.test(value))throw Error('当前 WPS 未提供可读取的 WordOpenXML，未导出 XML。请在原稿中核对页眉、页脚及只读区域。');
  return value;
 }
 function choose(app,name,ext){
  if(!['json','xml','pdf'].includes(ext)||typeof name!=='string'||!name||name.length>100||
     /[\\/:*?"<>|\u0000-\u001f]/.test(name)||/^[. ]|[. ]$/.test(name)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name))
   throw Error('请填入不带目录的有效文件名，扩展名会自动添加。');
  const picker=attempt(()=>app.FileDialog(4));
  if(!picker)throw Error('本机 WPS 不提供文件夹选择器，请使用客户端的导出功能。');
  attempt(()=>picker.Title='选择保存 '+name+'.'+ext+' 的文件夹');
  const choice=attempt(()=>picker.Show());
  if(choice===0)return null;
  if(choice!==-1)throw Error('未能确认选择的文件夹，已停止保存。');
  const dir=string(attempt(()=>picker.SelectedItems.Item(1)));
  if(!dir||!(/^(?:[a-z]:[\\/]|\/(?!\/))/i.test(dir))||/(^|[\\/])\.\.([\\/]|$)|[\u0000-\u001f]/.test(dir))
   throw Error('请通过 WPS 选择本机文件夹。');
  const slash=dir[0]==='/'?'/':'\\';
  return dir.replace(/[\\/]+$/,'')+slash+name+'.'+ext;
 }
 // The only write target comes from a folder chosen for this one action.
 // Never use SaveAs, Selection or a path taken from the document.
 function save(app,ext,name,report){
  const doc=active(app),file=attempt(()=>app.FileSystem);
  if(ext==='json'){
   if(!owners.has(report))throw Error('请先采集当前文档。');
   sameDocument(app,owners.get(report));
  }
  if(!readable(file,'Exists'))throw Error('本机无法核对同名文件，已停止保存。');
  if(ext==='pdf'?!readable(doc,'ExportAsFixedFormat'):!readable(file,'writeFileString'))
   throw Error('本机 WPS 缺少该导出接口。');
  const path=choose(app,name,ext);
  if(path===null)return null;
  sameDocument(app,doc);
  const requireNewFile=()=>{
   const exists=attempt(()=>file.Exists(path));
   if(exists!==false&&exists!==0)throw Error('同名文件已存在或状态不明，请另取文件名。');
  };
  requireNewFile();
  const value=ext==='json'?JSON.stringify(report):ext==='xml'?xml(doc):null;
  if(value!==null){sameDocument(app,doc);requireNewFile()}
  const result=ext==='pdf'?doc.ExportAsFixedFormat(path,17,false):file.writeFileString(path,value);
  if(result===false)throw Error('WPS 未能写入所选文件，请检查保存位置。');
  const saved=attempt(()=>file.Exists(path));
  if(!(saved===true||saved===1||saved===-1))throw Error('未能确认输出文件，请检查所选目录和写入权限。');
  if(ext!=='pdf'&&readable(file,'readFileString')){
   const copy=string(attempt(()=>file.readFileString(path)));
   if(copy===null||copy.replace(/^\uFEFF/,'')!==value)throw Error('文件已经写入，但回读内容不一致，请核对后再使用。');
   return {checked:true};
  }
  return {checked:false};
 }
 return {capabilities,classify,read,save,inspectFonts,fontEvents};
});
