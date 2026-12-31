'use strict';
// One synthetic document, with a single protection hint varied at a time.
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
(async()=>{
 const output=process.argv[2];assert(output,'Pass an empty output directory');
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_FOR_TEST?
  {executablePath:process.env.CHROMIUM_FOR_TEST,chromiumSandbox:true}:{channel:process.argv[3]||'chrome'})});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900},offline:true,acceptDownloads:false});
  page.setDefaultTimeout(6000);
  const errors=[],net=[],downloads=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))net.push('external request')});
  page.on('download',()=>downloads.push('download'));
  await page.goto(pathToFileURL(path.resolve('dist/LetterAssistant.html')).href+'#editor');
  if(await page.isVisible('#railShow'))await page.click('#railShow');
  await page.locator('#quickTypes').getByRole('button',{name:'印发通知',exact:true}).click();
  await page.waitForSelector('#formatProject');
  const before=await page.evaluate(()=>projectUI.get());
  await page.click('#formatProject');
  await page.fill('#sfText','已签发\n关于核实编号的通知\n请核对纸质登记表。');
  await page.evaluate(()=>{
   const transfer=new DataTransfer();
   transfer.items.add(new File(['unrelated'],'drop.docx'));
   window.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
  });
  await page.click('#sfRead');
  const locked=async()=>{
   await page.waitForFunction(()=>/仅供查看/.test(document.querySelector('#sfStatus').textContent));
   assert(await page.isDisabled('#sfSave'));
   await page.selectOption('#sfKind','letter');
   if(await page.isEnabled('#sfSelect'))await page.click('#sfSelect');
   assert(await page.isDisabled('#sfSave'));
  };
  await locked();
  await page.click('#sfReset');
  const states=await page.evaluate(async()=>{
   const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
   const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
   const rels=items=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    items.map(([k,t],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+k+'" Target="'+t+'"/>').join('')+'</Relationships>';
   const data='<w:document xmlns:w="'+w+'"><w:body>'+['关于整理试运行记录的函','各部门：','请核对记录。']
    .map(v=>'<w:p><w:r><w:t>'+v+'</w:t></w:r></w:p>').join('')+'<w:sectPr/></w:body></w:document>';
   const vt='http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes';
   async function make(type){
    let key='custom-properties',target=type==='alias'?'docProps/unit.xml':'docProps/custom.xml';
    let xml='<Properties xmlns="'+rel.replace('relationships/','custom-properties')+'" xmlns:vt="'+vt+
     '"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="_MarkAsFinal"><vt:bool>'+
     (type==='draft'?'false':'true')+'</vt:bool></property></Properties>';
    if(type==='write'){
     key='settings';target='word/settings.xml';xml='<w:settings xmlns:w="'+w+'"><w:writeProtection w:recommended="1"/></w:settings>';
    }else if(type==='security'){
     key='extended-properties';target='docProps/app.xml';
     xml='<Properties xmlns="'+rel.replace('relationships/','extended-properties')+'"><DocSecurity>4</DocSecurity></Properties>';
    }
    const mime='application/vnd.openxmlformats-officedocument.';
    const types='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
     '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
     '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="'+
     mime+'wordprocessingml.document.main+xml"/><Override PartName="/'+target+'" ContentType="'+mime+
     (type==='write'?'wordprocessingml.settings':key)+'+xml"/></Types>';
    const root=[['officeDocument','word/document.xml']];
    const parts=[['[Content_Types].xml',types],['word/document.xml',data],[target,xml]];
    if(type==='write')parts.push(['word/_rels/document.xml.rels',rels([['settings','settings.xml']])]);
    else root.push([key,target]);
    parts.push(['_rels/.rels',rels(root)]);
    return new File([await makeDocx({},{}).packParts(parts)],'plain.docx');
   }
   const ret={};
   for(const k of ['draft','final','alias','write','security']){
    const file=await make(k),model=await letterSmartFormat.file(file);
    const selection=letterSmartFormat.plan(model,'office',{},new Map());
    ret[k]=[model.guarded,selection.changes.length>0];
    if(model.guarded){
     try{await letterSmartFormat.output(model,'office',{},new Map());throw Error('Guard failed')}
     catch(e){if(!/请先确认/.test(e.message))throw e}
    }
    if(k==='final'){
     const dt=new DataTransfer();dt.items.add(file);
     const chooser=document.querySelector('#sfFile');chooser.files=dt.files;
     chooser.dispatchEvent(new Event('change',{bubbles:true}));
    }
   }
   return ret;
  });
  console.log(JSON.stringify(states));
  assert.deepEqual(states,{draft:[false,true],final:[true,false],alias:[true,false],write:[true,false],security:[true,false]});
  await locked();
  await page.screenshot({path:path.join(output,'protected.png')});
  await page.click('#sfClose');
  assert.deepEqual(await page.evaluate(()=>projectUI.get()),before);
  assert.deepEqual({errors,net,downloads},{errors:[],net:[],downloads:[]});
  console.log('PASS notice entry, protected text and Word, drop blocked, isolation, no write or network');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
