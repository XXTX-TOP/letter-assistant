// A single offline, synthetic DOM specimen. No application, document or print dialog.
'use strict';
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../../src',name),'utf8');
function part(name,a,b){
 const src=read(name),i=src.indexOf(a),j=src.indexOf(b,i);
 assert(i>=0&&j>i,name+' fixture boundaries');return src.slice(i,j);
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.argv[2]});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1500,height:720}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const css=[part('header.html','*{box-sizing','%%WORKSPACE_CSS%%'),
   ...['workspace.css','word-panel.css','mac-workspace.css','project-panel.css','reading/spread.css'].map(read)].join('\n');
  const view=part('header.html','<section class="view"','</section>')+'</section>';
  await page.setContent('<!doctype html><style>'+css+'</style><main><div class="editor"></div>'+view+
   '</main><button id="look"></button>');
  await page.addScriptTag({content:'const $=id=>document.getElementById(id);let scale=0;const filing={printChanged:false};function printPhotos(){}\n'+
   part('preview.js','function countPages()','function reviewLayout(')+
   part('project-editor.js','let pdfPosition,pdfLog;','function finishPDF(')});
  await page.addScriptTag({content:read('reading/spread.js')});
  await page.addScriptTag({content:read('document-center/thumbnails.js')});
  await page.evaluate(()=>{
   document.documentElement.classList.add('macOffice','nativeBodySide');
   window.framesForTest=Array.from({length:5},(_,i)=>{
    const f=document.createElement('div');f.className='frame';
    f.innerHTML='<article class="paper" style="width:793.7px;height:1122.5px;padding:80px"><p class="para" data-offset="0">合成<b>正文</b> '+(i+1)+'</p><div class="pagenum" style="bottom:30px">第 '+(i+1)+' 页</div></article>';
    return f;
   });
   $('sheets').append(...framesForTest);
   letterSpread.mount();letterSpread.mount();
  });
  const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))));
  const state=()=>page.evaluate(()=>{
   const [a,b,c]=framesForTest.map(f=>f.getBoundingClientRect());
   const s=getComputedStyle(framesForTest[0].firstChild),tool=document.querySelector('.tool');
   return {pair:a.top===b.top&&a.right<b.left&&c.top>a.top,zoom:$('zoom').textContent,pages:$('pages').textContent,
    color:s.backgroundColor,filter:s.filter,scroll:$('desk').scrollTop,extra:$('desk').scrollWidth-$('desk').clientWidth,
    toolExtra:tool.scrollWidth-tool.clientWidth,markup:$('sheets').innerHTML};
  });
  const choose=async key=>{
   if(!await page.locator('#laReadOptions').isVisible())await page.locator('#laReadView').click();
   await page.locator('#laReadOptions [data-choice='+key+']').click();
   await settle();
  };
  await settle();
  const initial=await state();
  assert.equal(await page.locator('#laReadView').count(),1);
  assert(!initial.pair);assert.equal(initial.color,'rgb(255, 255, 255)');
  await choose('double');
  const wide=await state();assert(wide.pair);assert.equal(wide.extra,0);assert.match(wide.pages,/1–2 \/ 5/);
  // One document version has one cover even when its reader changes tone.
  const cover=()=>page.evaluate(async()=>{
   const service=createLetterThumbnails(),row={id:'r-'+'a'.repeat(64),version:'b'.repeat(64),source:'recovery'};
   try{
    if(!await service.capture(row,framesForTest[0]))throw Error('No cover');
    const canvas=service.surface(row),ctx=canvas.getContext('2d');
    const corner=Array.from(ctx.getImageData(3,3,1,1).data);
    const ink=ctx.getImageData(0,0,canvas.width,canvas.height).data.some((v,i)=>i%4===0&&v<180);
    const encoded=await service.thumbnail(row);
    window.firstCover??=encoded;
    return {corner,ink,same:encoded.length>100&&encoded===window.firstCover};
   }finally{service.close()}
  });
  const white={corner:[255,255,255,255],ink:true,same:true};
  assert.deepEqual(await cover(),white);
  await choose('warm');assert.equal((await state()).color,'rgb(252, 243, 223)');
  assert.deepEqual(await cover(),white);
  await choose('green');assert.equal((await state()).color,'rgb(225, 241, 229)');
  assert.deepEqual(await cover(),white);
  await choose('dark');assert.notEqual((await state()).filter,'none');
  assert.deepEqual(await cover(),white);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'laReadView');
  await page.locator('#plus').click();
  const manual=(await state()).zoom;
  await choose('single');assert.equal((await state()).zoom,manual);
  await choose('double');assert.equal((await state()).zoom,manual);
  await page.locator('#fit').click();assert.equal((await state()).zoom,wide.zoom);
  await choose('auto');assert((await state()).pair);
  await page.setViewportSize({width:780,height:720});await settle();
  const narrow=await state();assert(!narrow.pair);assert.equal(narrow.extra,0);assert.equal(narrow.toolExtra,0);
  await choose('double');assert(!(await state()).pair);
  await page.setViewportSize({width:1500,height:720});await settle();
  assert((await state()).pair);
  await page.evaluate(()=>{$('desk').scrollTop=framesForTest[2].offsetTop-framesForTest[0].offsetTop+12});
  await settle();const middle=await state();assert.match(middle.pages,/3–4 \/ 5/);
  await page.evaluate(()=>document.body.classList.add('preparingPrint'));
  const prep=await state();assert(!prep.pair);assert.equal(prep.filter,'none');
  await page.evaluate(()=>document.body.classList.remove('preparingPrint'));await settle();
  const dims=await page.evaluate(()=>beginPDF(true));assert.deepEqual(dims,[5,595,842]);
  const capture=await state();assert(!capture.pair);assert.equal(capture.filter,'none');assert.equal(capture.color,'rgb(255, 255, 255)');
  await page.evaluate(()=>restorePDFView());await settle();
  const back=await state();assert(back.pair);assert.equal(back.scroll,middle.scroll);assert.equal(back.markup,initial.markup);
  await page.emulateMedia({media:'print'});await settle();
  const print=await state();assert(!print.pair);assert.equal(print.filter,'none');assert.equal(print.color,'rgb(255, 255, 255)');
  await page.emulateMedia({media:'screen'});await settle();
  // Exercise the host's mixed-run caret and last unpaired sheet.
  await page.evaluate(()=>followInput('body',framesForTest[4].querySelector('p'),3));
  await settle();
  const last=await state();assert.match(last.pages,/5 \/ 5/);
  assert(await page.evaluate(()=>{
   const r=framesForTest[4].querySelector('b').getBoundingClientRect(),d=$('desk').getBoundingClientRect();
   return r.top>=d.top&&r.bottom<=d.bottom;
  }));
  await page.evaluate(()=>{$('sheets').replaceChildren(framesForTest[0])});await settle();
  assert.match((await state()).pages,/1 页/);
  await page.evaluate(()=>{$('sheets').append(...framesForTest.slice(1));$('desk').scrollTop=0});await settle();
  await choose('single');await choose('white');
  const end=await state();assert(!end.pair);assert.equal(end.zoom,initial.zoom);assert.equal(end.markup,initial.markup);
  assert(await page.evaluate(()=>framesForTest.every((f,i)=>f===$('sheets').children[i])));
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({single:initial.zoom,double:wide.zoom,narrow:narrow.zoom,manual,range:back.pages,last:last.pages,dims,identity:true,print:'white',errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
