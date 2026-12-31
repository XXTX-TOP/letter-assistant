'use strict';
// A single synthetic profile in an offline page. No thesis, transfer or disk download.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROMIUM_FOR_TEST});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:false});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  for(const name of ['academic-library','academic-supplement','academic-yunnan','academic-nefu','profiles'])
   await page.addScriptTag({path:path.resolve(__dirname,'../../src/reading',name+'.js')});
  const result=await page.evaluate(async()=>{
   const base=letterAcademicLibrary,api=letterAcademicYunnan,[info]=api.list();
   if(api.list().length!==1||base.get(info.id)!==null||api.get(base.list()[0].id)!==null)throw Error('Scope collision');
   api.get(info.id).rows.title.font='测试';
   let blob;
   globalThis.download=b=>{blob=b};
   globalThis.letterStyles={open(){throw Error('Unexpected style application')}};
   letterProfiles.open();
   const ui=k=>document.querySelector('#readingProfiles [data-ui="'+k+'"]');
   const list=ui('list'),names=Array.from(list.options,o=>o.text);
   function openStage(school,stage){
    const n=names.findIndex(label=>label.includes(school)&&label.includes(stage));
    if(n<0)throw Error('Missing '+stage);
    list.selectedIndex=n;list.dispatchEvent(new Event('change'));
    if(ui('checklist').hidden||!ui('send').disabled||ui('archive').textContent.includes('待核 mm'))throw Error(stage);
    return ui('checklist').textContent;
   }
   const mid=openStage('东北林业大学','中期考核'),end=openStage('东北林业大学','学位授予');
   const index=names.findIndex(s=>s.includes('云南大学')&&s.includes('秋季送审'));
   if(index<0)throw Error('Missing autumn scope');
   list.selectedIndex=index;
   list.dispatchEvent(new Event('change'));
   if(!ui('send').disabled||!ui('sources').querySelector('[name=locator]').disabled)throw Error('Unexpected editing');
   async function save(){
    blob=null;
    ui('export').click();
    return JSON.parse(await blob.text());
   }
   const draft=await save();
   const overview=ui('checklist').textContent;
   ui('copy').click();
   for(const [key,value] of Object.entries({...draft.scope,stage:'定稿'})){
    const field=ui('identity').querySelector('[name="'+key+'"]');
    field.value=value;
    field.dispatchEvent(new Event(field.tagName==='SELECT'?'change':'input'));
   }
   ui('confirm').click();
   return {names,info,draft,mid,end,overview,copy:await save(),blocked:ui('send').disabled,
    reset:ui('checklist').hidden&&ui('checklist').childElementCount===0};
  });
  assert.deepEqual(errors,[]);
  assert.match(result.mid,/专题文献综述.*3000 字/);
  assert.doesNotMatch(result.mid,/格式检测|50 MB/);
  assert.match(result.end,/预答辩.*格式检测.*隐名/);
  assert.doesNotMatch(result.end,/3000 字|50 MB/);
  assert.match(result.overview,/PDF.*50 MB.*扉页.*科研成果/);
  assert.doesNotMatch(result.overview,/3000 字|格式检测/);
  assert.ok(result.reset);
  const {names,info,draft,copy,blocked}=result;
  assert.equal(names.filter(n=>n.includes('云南大学')).length,2);
  assert.ok(names.some(n=>n.includes('云南大学')&&n.includes('2016')));
  assert.equal(info.posted,'2026-08-28');
  assert.equal(draft.source.locator,'https://www.sei.ynu.edu.cn/info/1057/2662.htm');
  assert.equal(draft.scope.major,'软件工程（0835）');
  assert.equal(draft.scope.degree,'学术硕士');
  assert.equal(draft.scope.year,'2026');
  assert.equal(draft.verification,'pending');
  assert.deepEqual(draft.styles,{});
  assert.equal(info.page.status,'unknown');
  // Section A covers two distinct files, the abstract and the thesis.
  assert.deepEqual(Object.fromEntries([...info.evidence,...info.manual].map(e=>[e.role,e.section])),
   {title:'三、1、B',abstract:'三、1、A',thanks:'三、1、D',论文文件:'三、1、A',扉页:'三、1、C',科研成果:'三、1、E'});
  assert.deepEqual(Object.keys(draft.rows),['title','abstract','thanks']);
  for(const row of Object.values(draft.rows))assert.deepEqual(Object.keys(row),['scope']);
  assert.match(draft.rows.title.scope,/隐去.*姓名.*学号.*导师职称/);
  assert.match(draft.rows.abstract.scope,/TXT.*50 MB.*PDF/);
  assert.match(draft.rows.thanks.scope,/隐去.*教师姓名/);
  assert.equal(copy.scope.stage,'定稿');
  assert.deepEqual(copy.source,{kind:'personal'});
  assert.deepEqual(copy.styles,{});
  assert.ok(blocked&&Object.values(copy.rows).every(row=>!Object.keys(row).length));
  console.log('PASS YNU 0835 autumn review A-E: independent archive, read-only export, no styles or inherited redactions');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
