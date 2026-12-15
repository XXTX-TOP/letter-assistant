'use strict';
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
// Only the Office host is synthetic. Keep the built HTML, versioned resources,
// lazy engine loading, CSS and ribbon registration in the same order as Word.
function fakeOffice(){
 const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const para=s=>'<w:p><w:pPr><w:spacing w:line="520" w:lineRule="exact"/><w:ind w:firstLine="560"/></w:pPr><w:r><w:rPr><w:rFonts w:eastAsia="仿宋_GB2312"/><w:sz w:val="28"/></w:rPr><w:t>'+s+'</w:t></w:r></w:p>';
 const doc=s=>'<w:document xmlns:w="'+ns+'"><w:body>'+s+'<w:sectPr/></w:body></w:document>';
 const sample=window.mock={ns,doc,para,handlers:new Map(),controls:[],targets:[],starts:0,stops:0,writes:0,selectionWrites:0,visible:0};
 const listeners=new Map();
 const actions=sample.handlers;
 const apis=sample.apis={WordApi:1.5,WordApiDesktop:1.2};
 window.Office={
  HostType:{Word:'Word'},PlatformType:{Mac:'Mac'},EventType:{DocumentSelectionChanged:'sel'},
  AsyncResultStatus:{Succeeded:'succeeded'},
  context:{platform:'Mac',requirements:{isSetSupported:(k,v)=>(apis[k]||0)>=+v},
   document:{url:'file:///synthetic.docx',
    addHandlerAsync(k,fn,cb){sample.starts++;listeners.set(k,fn);cb({status:'succeeded'})},
    removeHandlerAsync(k,{handler},cb){if(listeners.get(k)===handler)listeners.delete(k);sample.stops++;cb({status:'succeeded'})}}},
  actions:{associate:(name,run)=>actions.set(name,run)},addin:{showAsTaskpane:async()=>{sample.visible++}},
  onReady(fn){if(fn)fn({host:'Word',platform:'Mac'});return Promise.resolve()}
 };
 const selection=sample.selection={
  load(){},getRange(){return selection},track(){},untrack(){},text:'当前段',font:{load(){},bold:false,italic:false,underline:'None',name:'仿宋_GB2312',size:14,color:'#000000'},
  getOoxml:()=>({value:doc(para(selection.text))}),
  pages:{load(){},items:[{index:2,height:842,width:595},{index:3,height:842,width:595}]},
  paragraphs:{load(){},items:[{style:'正文',font:{size:14},alignment:'Justified',firstLineIndent:28,lineSpacing:26,spaceBefore:0,spaceAfter:0,leftIndent:0,rightIndent:0}]}
 };
 sample.move=()=>listeners.get('sel')?.();
 sample.set=(lines)=>{
  sample.controls=[];
  sample.targets=lines.map(text=>{
   const node={text,tracked:false,track(){this.tracked=true},untrack(){this.tracked=false},load(){},getRange(){return node},
    search(v){const start=node.text.indexOf(v);return {load(){},items:start<0?[]:[{text:v,insertText(s){node.text=node.text.replace(v,s);sample.writes++}}]}},
    getOoxml:()=>({value:doc(para(node.text))}),insertText(s){sample.writes++;node.text=s}};
   return node;
  });
 };
 sample.set(['关于召开项目例会的通知','各位同事：','会议地点：会议室','请准时到场。']);
 const body={paragraphs:{get items(){return sample.targets},getFirstOrNullObject(){return sample.targets[0]},load(){},track(){},untrack(){}},
  getOoxml(){return {value:doc(sample.targets.map(p=>para(p.text)).join(''))}},load(){},get text(){return sample.targets.map(p=>p.text).join('\r')}};
 sample.fields=()=>{
  const tag='la1-11223344-';
  sample.controls=['主题','收文单位','收文单位','正文','结语'].map((title,i)=>({
   id:i,tag:tag+[0,1,1,2,3][i]+'~工作联系函',cannotEdit:false,title,text:'〔'+title+'〕',
   insertText(s){sample.writes++;this.text=s},
   insertOoxml(s){sample.writes++;sample.placed=s;const xml=new DOMParser().parseFromString(s,'application/xml');
    this.text=Array.from(xml.getElementsByTagNameNS(ns,'p'),p=>p.textContent).join('\r')}
  }));
 };
 sample.body=body;
 const ctx={document:{body,getSelection(){return selection},contentControls:{load(){},get items(){return sample.controls},
  getByTag(tag){return {load(){},items:sample.controls.filter(c=>c.tag===tag)}}},
  insertFileFromBase64(){sample.inserted=true;sample.fields()}},sync:async()=>{
   if(sample.pauseNext){
    sample.pauseNext=false;
    await new Promise(resolve=>{sample.releaseRead=()=>{delete sample.releaseRead;resolve()}});
   }
  }};
 window.Word={run:async(...args)=>args.at(-1)(ctx)};
}

// Use the packaged manifest as the source of both launch addresses and
// button bindings. Never fetch the deployed site from a regression test.
const defaultRoot=path.resolve(__dirname,'../../dist/word-site/word');
async function manifest(page,root){
 const data=await page.evaluate(xml=>{
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  const all=(tag,root=doc)=>Array.from(root.getElementsByTagNameNS('*',tag));
  const one=tag=>{
   const rows=all(tag);
   if(rows.length!==1)throw Error('Expected one '+tag);
   return rows[0];
  };
  const file=one('FunctionFile').getAttribute('resid');
  const url=all('Url').find(u=>u.id===file);
  const tab=one('CustomTab');
  const controls=all('FunctionName',tab).map(n=>[n.parentElement.parentElement.id,n.textContent]);
  return {same:file===one('Runtime').getAttribute('resid'),pane:url.getAttribute('DefaultValue'),
   direct:one('SourceLocation').getAttribute('DefaultValue'),version:one('Version').textContent,controls};
 },fs.readFileSync(path.join(root,'manifest.xml'),'utf8'));
 const direct=new URL(data.direct),pane=new URL(data.pane);
 assert.equal(data.same,true);
 assert.equal(direct.protocol,'https:');
 assert.ok(direct.pathname.endsWith('/taskpane.html'));
 assert.equal(pane.origin+pane.pathname,direct.origin+direct.pathname);
 assert.equal(pane.searchParams.get('host'),'ribbon');
 assert.equal(pane.searchParams.get('rev'),data.version);
 const controls=new Map(data.controls);
 assert.equal(controls.size,data.controls.length);
 const legacy={bold:'letterBold',red:'letterRed',underline:'letterUnderline'};
 for(const [id,name] of controls){
  assert.match(id,/^LA\.(?:choice\.)?\w+$/);
  const key=id.split('.').at(-1);
  assert.equal(name,legacy[key]||'letter_'+key,'wrong Word command for '+id);
 }
 return {direct,pane,names:[...controls.values()].sort()};
}
async function mount(page,errors,{fromRibbon=true,openEditor=true,site}={}){
 const root=site||defaultRoot;
 const {direct,pane,names}=await manifest(page,root);
 const sdk='https://appsforoffice.microsoft.com/lib/1/hosted/office.js';
 page.on('pageerror',e=>errors.push(e.message));
 await page.route(/^https?:/,r=>{
  if(r.request().url()===sdk)return r.fulfill({contentType:'application/javascript',body:'('+fakeOffice.toString()+')();'});
  // A private sideload test uses its actual HTTPS address from this manifest.
  // Serve packaged assets in memory. Nothing else is allowed onto the network.
  if(site){
   const asset=new URL(r.request().url());
   if(asset.origin===direct.origin&&/^\/word\/[a-z][a-z0-9-]*\.(html|js|css|json)$/.test(asset.pathname)){
    return r.fulfill({path:path.join(root,path.basename(asset.pathname))});
   }
  }
  errors.push('unexpected request');
  return r.abort();
 });
 const entry=fromRibbon?pane:direct;
 const url=site?entry:pathToFileURL(path.join(root,'taskpane.html'));
 url.search=entry.search;
 await page.goto(url.href);
 assert.deepEqual(await page.evaluate(()=>[...mock.handlers.keys()].sort()),names);
 const command=name=>page.evaluate(async name=>{
  const run=mock.handlers.get(name);
  if(!run)throw Error('missing ribbon command '+name);
  let n=0;
  await run({completed(){n++}});
  if(n!==1)throw Error('incomplete command '+name);
 },name);
 if(fromRibbon){
  // A shared runtime can start without a user opening any task pane.
  assert.deepEqual(await page.evaluate(()=>[mock.visible,mock.writes,mock.selectionWrites,document.querySelector('#workspace').hidden]),[0,0,0,true]);
  if(!openEditor)return command;
  await command('letter_edit');
 }
 await page.waitForFunction(()=>document.querySelector('#documentKind')?.textContent==='会议通知');
 assert.deepEqual(await page.evaluate(()=>[mock.visible,mock.writes,mock.selectionWrites]),[fromRibbon?1:0,0,0]);
 return command;
}
module.exports=mount;
