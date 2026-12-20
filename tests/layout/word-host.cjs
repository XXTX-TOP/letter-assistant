'use strict';
require('../hosted-only.cjs');
// node tests/layout/word-host.cjs chrome
// Chromium executes the actual task pane and collector. No Word installation,
// network request, CDN download, private document, font file or desktop UI.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const tools=require('../../src/letter.js'),makeDocx=require('../../src/docx.js');
const rules=require('../../src/print-rules.json');
const read=name=>fs.readFileSync(path.resolve(__dirname,'../..',name),'utf8');
const source=name=>read('office/word/'+name);
async function fixture(){
 // Use the production DOCX writer immediately before ZIP assembly. Flat OPC
 // below contains the exact main, style and settings elements it would package.
 const {m}=tools.prepare({embed:false,template:'november',subject:'合成分页核对',to:'模拟签收处',
  org:'模拟测试公司',branch:'模拟办公室',stem:'SAMPLE',seq:'1',numberYear:'2026',numberMonth:'1',
  date:'2026-01-02',signDate:'2026-01-03',
  body:['一、合成标题','跨页样段🔍正文不可外带',...Array.from({length:72},(_,i)=>'模拟内容 '+i)].join('\n')});
 const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
 const writer=makeDocx(tools,{art:{logo:{type:'image/png',bytes:pixel}},
  footerXml:read('src/footer.xml'),packageWriter:entries=>new Map(entries)});
 const entries=await writer(m);
 const get=name=>entries.get('word/'+name+'.xml').replace(/^<\?xml[^>]*>\s*/,'');
 const part=(name,xml)=>'<pkg:part pkg:name="/'+name+'"><pkg:xmlData>'+xml+'</pkg:xmlData></pkg:part>';
 const body=get('document');
 const xml='<pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+
  part('customXml/item1.xml','<w:document><w:body><w:p/></w:body><w:style w:styleId="隐私样式"/></w:document>')+
  part('word/document.xml',body)+part('word/styles.xml',get('styles'))+
  part('word/settings.xml',get('settings'))+part('word/footer1.xml',get('footer1'))+'</pkg:package>';
 return {xml,body,rules};
}
// Install in the browser realm, with deferred property loads. Missing sync()
// calls must not pass simply because a mock assigned a property eagerly.
function install({xml,body,rules,platform}){
 const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const dom=new DOMParser().parseFromString(body,'application/xml');
 const strings=Array.from(dom.getElementsByTagNameNS(W,'p'),p=>
  Array.from(p.getElementsByTagNameNS(W,'t'),t=>t.textContent).join(''));
 const crossing=strings.findIndex(t=>t.includes('跨页样段'));
 if(strings.length<70||crossing<0||crossing>=64)throw Error('Invalid synthetic paragraphs');
 const pageCount=66,pages=Array(pageCount).fill(''),span=strings.map(()=>[]);
 let position=0;
 for(const [index,text] of strings.entries()){
  for(const piece of index===crossing?[text.slice(0,4),text.slice(4)]:[text]){
   const page=Math.min(++position,pageCount);
   pages[page-1]+=piece;
   span[index].push(page);
  }
 }
 const ensure=(value,msg)=>{if(!value)throw Error(msg)};
 function host(options={}){
  const stats={runs:0,sync:0,xml:0,pages:0,pageBatches:[],paraBatches:[],opened:0,closed:0,slices:[],fontIds:[]};
  const pending=[];
  const content=options.raw||xml;
  const load=(type,key,expected,fn)=>{
   ensure(key===expected,'Unexpected load '+key);
   pending.push({type,fn});
  };
  const paragraphs={load(key){load('paragraphs',key,'items/text',()=>{
   const rows=options.mismatch?strings.slice(1):strings;
   this.items=rows.map((text,i)=>({text,getRange(where){
    ensure(where==='Content'&&options.pages!==false,'Unexpected paragraph Range');
    return {pages:{load(k){load('para',k,'items/index',()=>{
     const indices=i===crossing&&options.badSpan?[1,3]:
      i===crossing&&options.afterEnd?[pageCount+1]:span[i+(options.mismatch?1:0)];
     this.items=indices.map(index=>({index}));
    })}}};
   }}));
  })}};
  const wordBody={paragraphs,getOoxml(){
   const result={};
   pending.push({type:'xml',fn(){
    ++stats.xml;
    if(stats.xml===options.denySnapshot)throw Error('DO_NOT_EXPORT_HOST_DETAILS');
    result.value=stats.xml>1&&options.changed?content.replace('跨页样段','改文样段'):content;
   }});
   return result;
  },getRange(where){
   ensure(where==='Whole'&&options.pages!==false,'Unexpected body Range');
   return {pages:{load(key){load('pages',key,'items/index',()=>{
    ++stats.pages;
    this.items=pages.map((text,i)=>({index:options.badIndex&&i===1?1:i+1,getRange(loc){
     ensure(loc==='Whole','Unexpected page Range');
     return {load(k){load('page',k,'text',()=>{
      const shifted=options.shifted&&stats.pages>1;
      this.text=shifted&&i===crossing?text+pages[i+1][0]:shifted&&i===crossing+1?text.slice(1):text;
     })}};
    }}));
    if(options.reflow&&stats.pages>1)this.items.pop();
   })}}};
  }};
  const names=options.names||['SimSun'];
  const application={fontNames:{
   getCount(){
    const count={};
    pending.push({type:'fonts',fn(){count.value=names.length}});
    return count;
   },
   getItemAt(i){
    const entry={};
    stats.fontIds.push(i);
    pending.push({type:'fonts',fn(){entry.value=names[i]}});
    return entry;
   }
  }};
  const word={run:async fn=>{
   ++stats.runs;
   const answer=await fn({application,document:{body:wordBody},async sync(){
    ++stats.sync;
    const batch=pending.splice(0);
    for(const key of ['page','para']){
     const n=batch.filter(op=>op.type===key).length;
     if(n)stats[key+'Batches'].push(n);
    }
    for(const op of batch)op.fn();
   }});
   ensure(pending.length===0,'Unflushed Office proxy');
   return answer;
  }};
  const platform=options.platform||'Mac',failure=options.failure;
  const sets={WordApi:'1.3',WordApiDesktop:'1.2',File:'1.1',PdfFile:'1.1'};
  const enabled={WordApi:options.read!==false,WordApiDesktop:options.pages!==false,
   File:options.file!==false,PdfFile:options.pdf!==false};
  const respond=(fn,value,fail)=>queueMicrotask(()=>fn({status:fail?'failed':'ok',value}));
  const payload=new TextEncoder().encode((failure==='magic'?'wrong':'%PDF-')+'1.7\nmock\n%%EOF\n');
  const file={size:failure==='oversize'?128*1024*1024+1:payload.length,sliceCount:2,
   getSliceAsync(i,fn){
    stats.slices.push(i);
    if(failure==='throw')throw Error('synthetic host error');
    const data=i?payload.slice(3):Array.from(payload.slice(0,3));
    if(!i&&failure==='byte')data[1]=256;
    respond(fn,{index:failure==='index'?i+1:i,data,size:data.length+(failure==='size'?1:0)},
     i===1&&['slice','both'].includes(failure));
   },
   closeAsync(fn){stats.closed++;respond(fn,undefined,['close','both'].includes(failure))}
  };
  const office={HostType:{Word:'Word'},onReady(fn){fn({host:'Word',platform})},
   PlatformType:{Mac:'Mac',PC:'PC',OfficeOnline:'Web',iOS:'iOS'},FileType:{Pdf:'pdf'},AsyncResultStatus:{Succeeded:'ok'},
   context:{platform,diagnostics:{version:'synthetic'},requirements:{isSetSupported:(key,version)=>
    enabled[key]&&(sets[key]===version||key==='WordApiDesktop'&&version==='1.4'&&options.fonts!==false)},
    document:{getFileAsync(type,args,fn){
     ensure(type==='pdf'&&args.sliceSize===256*1024,'Wrong PDF options');
     stats.opened++;respond(fn,file,failure==='open');
    }}}};
  if(options.noMethod)delete office.context.document.getFileAsync;
  if(options.noType)delete office.FileType.Pdf;
  return {word,office,stats};
 }
 const initial=host({platform});
 const blobs=new Map(),create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
 URL.createObjectURL=blob=>{const url=create(blob);blobs.set(url,blob);return url};
 URL.revokeObjectURL=url=>{blobs.delete(url);revoke(url)};
 Object.assign(window,{letterPrintRules:rules,Office:initial.office,Word:initial.word,
  mock:{host,xml,body,strings,pages,span,crossing,blobs,initial}});
}
async function exercise(page){
 const result=await page.evaluate(async()=>{
  const {host,pages,strings,crossing,span,xml,body}=mock;
  const env=host(),progress=[];
  const {report,file,xml:raw}=await wordSampler.read(env.office,env.word,{progress:(n,total)=>progress.push([n,total])});
  const details=host(),full=await wordSampler.read(details.office,details.word,{text:true,withPDF:true});
  const onlyXML=host(),copy=await wordSampler.read(onlyXML.office,onlyXML.word,{withXML:true});
  const basic=host({pages:false}),basicResult=await wordSampler.read(basic.office,basic.word,{text:true});
  const mismatch=host({mismatch:true}),mixed=await wordSampler.read(mismatch.office,mismatch.word);
  const m=report.metadata;
  const trimmed=wordSampler.analyze(body);
  const defaults='<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault>'+
   '<w:pPrDefault><w:pPr><w:keepNext/><w:keepLines w:val="0"/></w:pPr></w:pPrDefault></w:docDefaults>';
  const enriched=wordSampler.analyze(xml.replace(/<w:styles [^>]*>/,'$&'+defaults));
  const boxed=wordSampler.analyze(body.replace('<w:body>','<w:body><w:p><w:r><w:drawing><w:txbxContent>'+
   '<w:p><w:r><w:t>机密文本框</w:t></w:r></w:p></w:txbxContent></w:drawing></w:r></w:p>'));
  return {
   stats:env.stats,progress,source:report.source,engine:report.engine,format:report.format,count:strings.length,
   redacted:!report.includesText&&!file&&!raw&&!/跨页样段|隐私样式|模拟内容|"text":|<w:/.test(JSON.stringify(report)),
   pageCount:report.pageCount,paragraph:report.paragraphs[crossing],expected:span[crossing],
   roles:report.paragraphs.map(p=>p.role),pageBatches:details.stats.pageBatches,
   exactPages:full.report.pages.every((p,i)=>p.number===i+1&&p.text===pages[i]&&p.length===p.text.length),
   exactParagraphs:full.report.paragraphs.length===strings.length&&full.report.paragraphs.every((p,i)=>
    p.index===i&&p.text===strings[i]&&p.pages.join()===span[i].join()),
   separated:full.xml===null&&copy.xml===xml&&!copy.report.includesText&&!JSON.stringify(copy.report).includes('跨页样段'),
   pdf:[full.file.type,await full.file.text(),details.stats.slices,details.stats.closed],
   fallback:[basicResult.report.pageCount,basicResult.report.pages,basicResult.report.paragraphs.every(p=>!p.pages.length),
    basicResult.report.warnings,basic.stats.pages,basicResult.report.pagination],
   mismatch:mixed.report.warnings.join('，'),
   meta:{section:m.sections[0],styles:m.styles,defaults:enriched.defaults,mode:m.compatibilityMode,spacing:m.spacing,
    heading:m.paragraphs[report.paragraphs.findIndex(p=>p.role==='heading1')],body:m.paragraphs[crossing],
    counts:[m.paragraphs.length,trimmed.paragraphs.length,boxed.paragraphs.length,boxed.paragraphs[0].runs[0].length]}
  };
 });
 assert.deepEqual([result.format,result.engine,result.source],['letter-layout/v1','Microsoft Word','Office.js']);
 assert(result.redacted&&result.separated);
 assert.equal(result.pageCount,66);
 assert.equal(result.expected.length,2);
 assert.deepEqual(result.paragraph.pages,result.expected);
 assert(result.roles.includes('title')&&result.roles.includes('subject')&&result.roles.includes('heading1'));
 assert(result.exactPages&&result.exactParagraphs);
 assert.deepEqual(result.pageBatches,[64,2,64,2]);
 assert.deepEqual(result.stats.paraBatches,[64,result.count-64]);
 assert.deepEqual(result.progress,[[64,result.count],[result.count,result.count]]);
 assert.equal(result.stats.xml,2);assert.equal(result.stats.pages,2);assert.equal(result.stats.opened,0);
 assert.deepEqual(result.pdf,['application/pdf','%PDF-1.7\nmock\n%%EOF\n',[0,1],1]);
 const notes=result.fallback[3];
 assert.deepEqual(result.fallback,[null,[],true,notes,0,'paragraphs-only']);
 assert.equal(notes.length,2);
 assert.match(notes.join(' '),/未采集实际分页/);
 assert.match(notes.join(' '),/未读取页眉、页脚.*只读/);
 assert.match(result.mismatch,/段落数不同/);
 const m=result.meta;
 assert.deepEqual(m.counts,[result.count,result.count,result.count+1,0]);
 assert.equal(m.mode,String(rules.section.compatibilityMode));
 assert.equal(m.spacing.characterSpacingControl.val,rules.section.characterSpacingControl);
 assert.equal(m.section.docGrid.type,rules.section.docGrid);
 assert.equal(m.section.pgMar.left,String(rules.page.november.l));
 assert.equal(m.styles.find(s=>s.id==='Footer').basedOn,'Normal');
 assert.equal(m.styles.find(s=>s.id==='Normal').default,'1');
 assert.equal(m.defaults.r.sz.val,'22');assert.equal(m.defaults.p.keepNext.val,'1');assert.equal(m.defaults.p.keepLines.val,'0');
 assert.equal(m.heading.p.keepNext.val,'1');assert.equal(m.heading.p.keepLines.val,'1');
 assert.equal(m.body.p.spacing.line,String(rules.letter.body.line));
 assert.equal(m.body.p.ind.firstLine,String(rules.letter.body.firstLine));
 assert.equal(m.body.runs[0].r.sz.val,String(rules.letter.body.halfPoints));
 assert.equal(m.body.mark.sz.val,String(rules.letter.body.halfPoints));
 assert.equal(m.body.runs.reduce((n,r)=>n+r.length,0),'跨页样段🔍正文不可外带'.length);
}
async function anonymousStyles(page){
 const checks=await page.evaluate(async()=>{
  const part=(name,contents)=>'<pkg:part pkg:name="/word/'+name+'.xml"><pkg:xmlData>'+contents+'</pkg:xmlData></pkg:part>';
  const raw='<pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage" '+
   'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+
   part('document','<w:document><w:body><w:p><w:pPr><w:pStyle w:val="私密项目"/>'+
    '<w:rPr><w:rStyle w:val="私密签名"/></w:rPr></w:pPr><w:r><w:rPr><w:rStyle w:val="私密签名"/>'+
    '<w:rFonts w:eastAsia="私密字体" w:ascii="Calibri" w:cs="私密字体" w:eastAsiaTheme="minorEastAsia"/>'+
    '<w:lang w:val="zh-CN" w:bidi="en-x-secret"/></w:rPr><w:t>私密正文</w:t></w:r></w:p>'+
    '<w:sectPr><w:headerReference xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" w:type="default" r:id="rHiddenHeader"/>'+
    '<w:pgMar w:left="720" w:top="私密异常"/></w:sectPr></w:body></w:document>')+
   part('settings','<w:settings><w:documentProtection w:edit="readOnly" w:enforcement="1"/></w:settings>')+
   part('footer1','<w:ftr xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'+
    '<w:p><w:r><w:t>私密页脚</w:t><w:drawing r:embed="rHiddenImage"/></w:r></w:p></w:ftr>')+
   '<pkg:part pkg:name="/word/_rels/footer1.xml.rels"><pkg:xmlData>'+
   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
   '<Relationship Id="rHiddenImage" Target="media/hidden.png" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"/>'+
   '</Relationships></pkg:xmlData></pkg:part>'+
   part('styles','<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:rStyle w:val="私密签名"/></w:rPr></w:rPrDefault></w:docDefaults>'+
    '<w:style w:type="paragraph" w:styleId="私密项目"><w:basedOn w:val="私密基类"/></w:style>'+
    '<w:style w:type="paragraph" w:styleId="私密基类"><w:basedOn w:val="Normal"/></w:style>'+
    '<w:style w:type="character" w:styleId="私密签名"><w:rPr><w:rFonts w:hAnsi="私密字体"/></w:rPr></w:style>'+
    '<w:style w:type="paragraph" w:styleId="私密未使用"/></w:styles>')+'</pkg:package>';
  async function read(text){
   const {office,word}=mock.host({raw,pages:false});
   return wordSampler.read(office,word,{text,withXML:true});
  }
  const basic=await read(false),full=await read(true),m=basic.report.metadata;
  const disabled=raw.replace('w:enforcement="1"','w:enforcement="off"')
   .replace(/<w:headerReference [^>]+\/>/,'<w:sectPrChange><w:sectPr><w:headerReference/></w:sectPr></w:sectPrChange>');
  const clean=wordSampler.analyze(disabled).scopeInfo;
  const locked=wordSampler.analyze(disabled.replace('<w:p>','<w:sdt><w:sdtPr><w:lock w:val="contentLocked"/></w:sdtPr><w:sdtContent><w:p>')
   .replace('</w:p>','</w:p></w:sdtContent></w:sdt>')).scopeInfo;
  const [child,base,character]=m.styles,p=m.paragraphs[0],run=p.runs[0].r;
  return {
   private:!/(私密|en-x-secret|rHidden|hidden\.png)/.test(JSON.stringify(basic.report)),
   inactive:!clean.coverage.protectionMarker&&clean.coverage.header==='not-read'&&
    !/检测到权限|页眉引用/.test(clean.notice)&&locked.coverage.protectionMarker,
   scope:basic.report.scope==='body'&&basic.report.coverage.header==='reference-only'&&
    basic.report.coverage.footer==='not-read'&&basic.report.coverage.protectionMarker&&
    basic.report.coverage.protectedParts==='unverified'&&m.paragraphs.length===1&&
    basic.report.warnings.some(s=>s.includes('页眉引用')&&s.includes('权限或锁定标记'))&&
    !/私密页脚|rHidden|hidden\.png/.test(JSON.stringify(full.report)),
   aliases:m.styles.every(s=>s.id)&&new Set(m.styles.map(s=>s.id)).size===4&&child.basedOn===base.id&&
    base.basedOn==='Normal'&&p.p.pStyle.val===child.id&&p.mark.rStyle.val===character.id&&
    run.rStyle.val===character.id&&m.defaults.r.rStyle.val===character.id,
   fonts:!!run.rFonts.eastAsia&&run.rFonts.eastAsia===run.rFonts.cs&&run.rFonts.eastAsia===character.r.rFonts.hAnsi&&
    run.rFonts.ascii==='Calibri'&&run.rFonts.eastAsiaTheme==='minorEastAsia',
   properties:run.lang.val==='zh-CN'&&m.sections[0].pgMar.left==='720',
   explicit:full.report.metadata.styles[0].id==='私密项目'&&full.report.metadata.paragraphs[0].runs[0].r.rFonts.eastAsia==='私密字体',
   separate:basic.xml===raw&&full.xml===raw
  };
 });
 for(const [key,passed] of Object.entries(checks))assert(passed,'Anonymous metadata: '+key);
}
async function guards(page){
 const checks=await page.evaluate(async()=>{
  const {host,xml}=mock;
  const expectError=async task=>{
   try{await task()}catch(error){return error.message}
   throw Error('Unexpected success');
  };
  const capabilities=options=>wordSampler.capabilities(host(options).office);
  const warnings={};
  for(const key of ['badIndex','badSpan','afterEnd','changed','reflow','shifted','cancel']){
   const {office,word,stats}=host({[key]:true});
   let cancelled=false;
   warnings[key]=await expectError(()=>wordSampler.read(office,word,{
    withPDF:key==='changed',progress:()=>{cancelled=key==='cancel'},cancelled:()=>cancelled
   }));
   if(key==='changed'&&stats.closed!==1)throw Error('Changed document leaked PDF');
  }
  for(const denySnapshot of [1,2]){
   const restricted=host({denySnapshot});
   const msg=await expectError(()=>wordSampler.read(restricted.office,restricted.word));
   if(!/未生成报告.*页眉、页脚和只读/.test(msg)||msg.includes('DO_NOT_EXPORT')||restricted.stats.opened)
    throw Error('Unsafe report on a denied body snapshot');
  }
  const disabled=host({read:false});
  const blocked=await expectError(()=>wordSampler.read(disabled.office,disabled.word));
  const xmlErrors=[];
  for(const value of ['<bad>','<root/>','<!DOCTYPE test><test/>',
   xml.replace('</pkg:package>','<pkg:part pkg:name="/word/document.xml"/></pkg:package>')]){
   xmlErrors.push(await expectError(()=>wordSampler.analyze(value)));
  }
  const failures={};
  for(const failure of ['open','slice','throw','size','index','byte','magic','oversize','close','both','cancel']){
   const {office,stats}=host({failure});
   const msg=await expectError(()=>wordSampler.pdf(office,()=>failure==='cancel'&&stats.slices.length>0));
   failures[failure]={msg,opened:stats.opened,closed:stats.closed,slices:stats.slices.length};
  }
  return {blocked,runs:disabled.stats.runs,warnings,failures,xmlErrors,
   caps:[capabilities({platform:'PC'}),capabilities({platform:'Web'}),capabilities({platform:'iOS'}),
    capabilities({pdf:false}),capabilities({file:false}),capabilities({noMethod:true}),capabilities({noType:true}),
    capabilities({read:false}),wordSampler.capabilities(null)]};
 });
 const off={read:false,pages:false,pdf:false};
 const noPDF={read:true,pages:true,pdf:false};
 assert.deepEqual(checks.caps,[{read:true,pages:true,pdf:true},off,off,noPDF,noPDF,noPDF,noPDF,off,off]);
 assert.equal(checks.runs,0);assert.match(checks.blocked,/WordApi 1.3/);
 const w=checks.warnings;
 assert.match(w.badIndex,/不连续/);assert.match(w.badSpan,/不连续/);
 assert.match(w.afterEnd,/变化/);assert.match(w.changed,/舍弃/);assert.match(w.reflow,/舍弃/);
 assert.match(w.shifted,/舍弃/);assert.match(w.cancel,/取消/);
 assert.match(checks.xmlErrors[0],/解析/);assert.match(checks.xmlErrors[1],/正文/);
 assert.match(checks.xmlErrors[2],/外部/);assert.match(checks.xmlErrors[3],/重复/);
 for(const [key,test] of Object.entries(checks.failures)){
  assert.equal(test.opened,1,key);
  assert.equal(test.closed,key==='open'?0:1,key);
  assert.match(test.msg,key==='cancel'?/取消/:/PDF/,key);
 }
 assert.equal(checks.failures.oversize.slices,0);assert.equal(checks.failures.cancel.slices,1);
 assert.match(checks.failures.close.msg,/未确认关闭/);assert.match(checks.failures.both.msg,/未确认关闭/);
}
async function fontChecks(page){
 await page.waitForFunction(()=>document.getElementById('fontMessage').dataset.level==='notice');
 assert(await page.isChecked('#fontAuto'));
 assert.match(await page.innerText('#fontMessage'),/未检出.*仿宋/);
 assert.equal(await page.evaluate(()=>mock.blobs.size),0);
 const evidence=await page.evaluate(async()=>{
  const part=(name,content)=>'<pkg:part pkg:name="/word/'+name+'.xml"><pkg:xmlData>'+content+'</pkg:xmlData></pkg:part>';
  const raw='<pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage" '+
   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '+
   'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+
   part('document','<w:document><w:body><w:p><w:pPr><w:pStyle w:val="child"/></w:pPr>'+
    '<w:r><w:t>内文勿输出</w:t></w:r>'+
    '<w:r><w:rPr><w:rFonts w:eastAsia="嵌字甲" w:ascii="未使用"/></w:rPr><w:t>示例</w:t></w:r>'+
    '<w:r><w:rPr><w:rFonts w:eastAsiaTheme="minorEastAsia" w:eastAsia="主题占位"/></w:rPr><w:t>示例</w:t></w:r>'+
    '<w:r><w:rPr><w:rFonts w:ascii="Sample Latin"/></w:rPr><w:t>AZ</w:t></w:r>'+
    '</w:p></w:body></w:document>')+
   part('styles','<w:styles><w:style w:styleId="child"><w:basedOn w:val="base"/></w:style>'+
    '<w:style w:styleId="base"><w:rPr><w:rFonts w:eastAsia="宋体"/></w:rPr></w:style></w:styles>')+
   part('fontTable','<w:fonts><w:font w:name="嵌字甲"><w:embedRegular r:id="embedded1"/></w:font>'+
    '<w:font w:name="未使用的字体"/></w:fonts>')+'</pkg:package>';
  async function inspect(options){
   const {office,word,stats}=mock.host({raw,...options});
   const result=await wordSampler.inspectFonts(office,word);
   return {result,ids:stats.fontIds};
  }
  return {
   checked:await inspect({names:['SimSun','Other']}),
   older:await inspect({fonts:false}),
   incomplete:await inspect({names:['SimSun',null]}),
   bounded:await inspect({names:Array(4097).fill('Other')})
  };
 });
 const checked=evidence.checked;
 assert.deepEqual(checked.ids,[0,1]);
 assert.equal(checked.result.checked,3);
 assert(checked.result.partial);
 assert.deepEqual(checked.result.unlisted,['Sample Latin']);
 assert.deepEqual(checked.result.embedded,['嵌字甲']);
 assert.doesNotMatch(JSON.stringify(evidence),/内文勿输出|未使用|主题占位/);
 for(const row of [evidence.older,evidence.incomplete,evidence.bounded]){
  assert(!row.result.complete);assert.deepEqual(row.result.unlisted,[]);
  assert(row.result.unknown.includes('Sample Latin'));
 }
 assert.deepEqual(evidence.older.ids,[]);assert.deepEqual(evidence.bounded.ids,[]);
 const duplicate=await page.evaluate(async()=>{
  const el=document.getElementById('fontMessage'),observer=new MutationObserver(()=>changes++);
  let changes=0;
  observer.observe(el,{childList:true,subtree:true,characterData:true});
  const before=mock.initial.stats.xml;
  document.getElementById('fontRetry').click();
  await new Promise(resolve=>setTimeout(resolve,0));
  observer.disconnect();
  return {changes,reads:mock.initial.stats.xml-before};
 });
 assert.deepEqual(duplicate,{changes:0,reads:1});
 await page.uncheck('#fontAuto');
 await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
 assert.match(await page.innerText('#fontMessage'),/已关闭/);
}
async function taskPane(page){
 const run=async()=>{
  await page.click('#read');
  await page.waitForSelector('#results');
  return page.evaluate(async()=>{
   const files=Array.from(document.querySelectorAll('#downloads a'));
   const serialized=await mock.blobs.get(files[0].href).text();
   const report=JSON.parse(serialized);
   return {types:files.map(a=>a.download.split('.').pop()),includesText:report.includesText,
    body:serialized.includes('跨页样段'),message:document.getElementById('alerts').textContent,
    compare:!document.getElementById('compare').hidden};
  });
 };
 const primary=await run();
 assert.deepEqual(primary.types,['json']);assert(!primary.body&&!primary.includesText&&!primary.compare);
 assert.match(primary.message,/标题与下段分离/);
 assert.match(primary.message,/未读取页眉、页脚.*只读/);
 await page.check('#include');
 assert.equal(await page.evaluate(()=>mock.blobs.size),0);
 const full=await run();
 assert.deepEqual(full.types,['json']);assert(full.body&&full.includesText&&full.compare);
 await page.uncheck('#include');
 await page.check('#pdf');
 await page.locator('#layoutPanel').getByText('原始 XML',{exact:true}).click();
 await page.check('#xml');
 const extra=await run();
 assert.deepEqual(extra.types,['json','pdf','xml']);
 assert(!extra.body&&!extra.includesText);
 await page.click('#clear');
 assert.equal(await page.evaluate(()=>mock.blobs.size),0);
 assert(!await page.isChecked('#xml')&&!await page.isChecked('#pdf')&&!await page.isChecked('#include'));
 // Cancel before the first simulated sync. A later completion must not
 // recreate downloads or expose the previous snapshot.
 await page.evaluate(()=>{
  document.getElementById('read').click();
  document.getElementById('stop').click();
 });
 await page.waitForFunction(()=>!document.getElementById('read').disabled);
 assert.match(await page.innerText('#status'),/取消/);
 assert.equal(await page.evaluate(()=>mock.blobs.size),0);
 assert(await page.isHidden('#results'));
}
(async()=>{
 const data=await fixture();
 const html=source('taskpane.html');
 assert.deepEqual(Array.from(html.matchAll(/<script\b[^>]*src="([^"]+)"/g),m=>m[1]),
  ['https://appsforoffice.microsoft.com/lib/1/hosted/office.js','rules.js','collector.js','inspect.js','editing.js','commands.js','taskpane.js']);
 // Strip external references before parsing. All scripts, CSS and the
 // synthetic host are injected from this checkout, even on a networked VM.
 const markup=html.replace(/<script\b[^>]*><\/script>/g,'').replace(/<link\b[^>]*>/g,'');
 const browser=await chromium.launch({headless:true,channel:process.argv[2]||'chrome'});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:360,height:830}});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(/^https?:/.test(request.url()))errors.push('Unexpected network request')});
  await page.setContent(markup);
  await page.addStyleTag({content:source('taskpane.css')});
  await page.evaluate(install,data);
  await page.addScriptTag({content:read('office/font-check.js')});
  await page.addScriptTag({content:source('collector.js')});
  await page.addScriptTag({content:source('taskpane.js')});
  await fontChecks(page);
  await exercise(page);
  await anonymousStyles(page);
  await guards(page);
  await taskPane(page);
  for(const platform of ['Web','iOS']){
   await page.goto('about:blank');
   await page.setContent(markup);
   await page.evaluate(install,{...data,platform});
   await page.addScriptTag({content:read('office/font-check.js')});
   await page.addScriptTag({content:source('collector.js')});
   await page.addScriptTag({content:source('taskpane.js')});
   assert(await page.isDisabled('#read')&&await page.isDisabled('#pdf'));
   assert.match(await page.innerText('#status'),/暂不支持/);
  }
  assert.deepEqual(errors,[]);
  console.log('Offline synthetic Word host passed. Actual Word pagination and PDF rendering were not exercised.');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
