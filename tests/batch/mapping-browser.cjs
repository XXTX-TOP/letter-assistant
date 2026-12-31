// One synthetic row. Reordering the *columns* must not carry a previous ID by position.
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{pathToFileURL}=require('node:url');
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
const folder=process.argv[2]||fs.mkdtempSync(path.join(os.tmpdir(),'map-'));
const name=f=>path.join(folder,f);
(async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROMIUM_FOR_TEST});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:true,locale:'zh-CN',viewport:{width:1330,height:820}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const $=s=>page.locator(s).first(),click=async s=>{await $(s).click();await idle()};
  const idle=()=>page.waitForSelector('#batchDialog[aria-busy="false"]');
  const input=async(s,file)=>{await $(s).setInputFiles(file);await idle()};
  const note=()=>$('#bxNotice').innerText();
  const download=async(s,n)=>{
   const [d]=await Promise.all([page.waitForEvent('download'),click(s)]);
   await d.saveAs(name(n));
  };
  page.setDefaultTimeout(process.argv[2]?4800:17000);
  await page.goto(pathToFileURL(path.resolve('dist/LetterAssistant.html')).href);
  await page.waitForSelector('.la-center[aria-busy="false"]');
  await $('[data-lc-action=batch]').click();
  await page.selectOption('#bxKind','catalog/对外通知');
  await download('#bxDownload','notice.xlsx');
  const fields=await page.evaluate(()=>letterBatchCatalog.list().find(t=>t.title==='对外通知').fields);
  const values={recordId:'000036',docNo:'虚拟〔2026〕75号',title:'关于对照物资清单的通知',issuer:'虚构事务组',dept:'综合组',
   to:'各工作组',body:'金额 337.29 元，供离线验证。',date:'2026-11-20',closing:'请核对。',attachments:'新填清单'};
  const pairs=fields.map(f=>[f.key==='recordId'?'业务档案键':f.label,values[f.key]||'']);
  const id=fields.findIndex(f=>f.key==='recordId');
  const write=(file,cells)=>execFileSync('python3',['-IBS','-c',[
   'import sys,zipfile,json,os,re','from xml.sax.saxutils import escape','os.chdir(sys.argv[1])','cols=json.loads(sys.argv[3])',
   'with zipfile.ZipFile("notice.xlsx") as src,zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED) as dst:',
   ' for k in src.namelist():','  data=src.read(k)',
   '  if k=="xl/worksheets/sheet1.xml":',
   '   def row(r): return \'<row r="%d">\'%r+"".join(\'<c r="%s%d" t="inlineStr"><is><t>%s</t></is></c>\'%(chr(65+i),r,escape(v[r-1])) for i,v in enumerate(cols))+"</row>"',
   '   data=re.sub(b"<sheetData>.*?</sheetData>",("<sheetData>"+row(1)+row(2)+"</sheetData>").encode(),data,flags=re.S)',
   '  dst.writestr(k,data)'
  ].join('\n'),folder,file,JSON.stringify(cells)]);
  write('first.xlsx',pairs);
  await input('#bxBook',name('first.xlsx'));
  assert.equal(await $('#bxInputName').textContent(),'first.xlsx');
  assert.ok(await $('#bxInputName').isVisible());
  assert.equal(await $('#bxBook').inputValue(),'');
  const record=()=>page.locator('#bxScroll select').nth(id);
  assert.equal(await record().inputValue(),'-1');
  await record().selectOption(String(id));
  await $('#bxMapSummary').click();
  await download('#bxMapSave','mapping.json');
  const text=fs.readFileSync(name('mapping.json'),'utf8');
  assert.match(text,/业务档案键/);
  assert.doesNotMatch(text,/000036|337\.29|物资清单|事务组|first\.xlsx|起始号/);
  const moved=[...pairs].reverse(),column=moved.indexOf(pairs[id]);
  assert.notEqual(column,id);
  write('next.xlsx',moved);
  await input('#bxBook',name('next.xlsx'));
  assert.equal(await $('#bxInputName').textContent(),'next.xlsx');
  await input('#bxMapFile',name('mapping.json'));
  assert.equal(await record().inputValue(),'-1',await note());
  assert.ok(await $('#bxMapReview').isVisible(),await note());
  assert.ok(await $('#bxPlan').isDisabled());
  await click('#bxMapCancel');
  assert.equal(await record().inputValue(),'-1');
  const broken=JSON.parse(text);
  broken.pairs[id][1]='丢失的字段';
  await input('#bxMapFile',{name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(broken))});
  assert.ok(await $('#bxMapReview').isHidden());
  assert.equal(await record().inputValue(),'-1');
  await input('#bxMapFile',name('mapping.json'));
  if(process.argv[2])await page.screenshot({path:name('review.png')});
  await click('#bxMapUse');
  assert.equal(await record().inputValue(),String(column),await note());
  await click('#bxPlan');
  assert.match(await note(),/新增 1/);
  assert.match(await $('#bxScroll').innerText(),/000036/);
  assert.equal(await $('#bxConfirm').isChecked(),false);
  assert.ok(await $('#bxRun').isDisabled());
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({columns:fields.length,from:id+1,to:column+1,noValues:true,confirmedMapping:true,confirmedGeneration:false}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
