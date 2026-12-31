// One disposable notice. Work through Document Center, then use the exported file as a comparison copy.
'use strict';
const {chromium}=require('playwright-core');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
const Personal=require('../../src/template-preset.js');
(async()=>{
 const dir=process.argv[2]||fs.mkdtempSync(path.join(os.tmpdir(),'preset-entry-'));
 const name=f=>path.join(dir,f);
 const launch=process.argv[2]?{executablePath:process.env.CHROMIUM_FOR_TEST,chromiumSandbox:true,args:['--disable-background-networking']}:{channel:'chrome'};
 const browser=await chromium.launch({...launch,headless:true});
 try{
  const page=await browser.newPage({offline:true,acceptDownloads:true,locale:'zh-CN',viewport:{width:1370,height:890}});
  const errors=[];
  page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('unexpected network request')});
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.setDefaultTimeout(process.argv[2]?4200:15000);
  const $=s=>page.locator(s).first(),idle=()=>page.waitForSelector('#batchDialog[aria-busy="false"]');
  const click=async s=>{await $(s).click();await idle()};
  const note=()=>$('#bxNotice').innerText();
  const save=async(s,n)=>{
   const [d]=await Promise.all([page.waitForEvent('download'),click(s)]);
   await d.saveAs(name(n));
  };
  const shot=async n=>{if(process.argv[2])await page.screenshot({path:name(n+'.png')})};
  const kind='对外通知',source=Object.assign(Personal.fresh(kind),{
   standard:'custom',layout:'report',size:15.5,leading:27.5,indent:1.5,top:30,right:19.5,bottom:22,left:26,
   pageStyle:'dash',family:'宋体',branding:false,body:'旧例中的金额 99999.99 元',issuer:'旧例单位'
  });
  const preset=Personal.create(source,'通知试样',{wording:true,organization:true});
  assert.equal(preset.draft.body,source.body);
  await page.goto(pathToFileURL(path.resolve('dist/LetterAssistant.html')).href);
  await page.waitForSelector('.la-center[aria-busy="false"]');
  await $('[data-lc-action=batch]').click();
  await page.selectOption('#bxKind','preset');
  await page.setInputFiles('#bxPreset',{name:'通知试样.模板.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(preset))});
  await idle();
  assert.ok(await $('#bxUsePreset').isVisible(),await note());
  assert.ok(await $('#bxDownload').isDisabled());
  assert.match(await $('#bxPresetNote').textContent(),/通知试样.*对外通知/);
  await click('#bxUsePreset');
  assert.ok(await $('#bxDownload').isEnabled(),await note());
  await shot('inputs');
  await save('#bxDownload','blank.xlsx');
  const values={recordId:'00008',docNo:'试字〔2026〕8号',title:'关于核对明细的通知',issuer:'模拟事务组',dept:'综合组',
   to:'各工作组',body:'请复核本次记录，金额 1025.80 元。',date:'2026-11-20',closing:'请核对。',attachments:'新填清单'};
  const cells=await page.evaluate(({kind,values})=>letterBatchCatalog.list().find(t=>t.title===kind).fields.map(f=>[f.label,values[f.key]||'']),{kind,values});
  const run=(py,...args)=>execFileSync('python3',['-IBS','-c',py,dir,...args],{encoding:'utf8'});
  run(String.raw`
import os,json,sys,zipfile
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
os.chdir(sys.argv[1])
c=json.loads(sys.argv[2])
with zipfile.ZipFile('blank.xlsx') as z,zipfile.ZipFile('one.xlsx','w',zipfile.ZIP_DEFLATED) as out:
 for key in z.namelist():
  b=z.read(key)
  if key=='xl/worksheets/sheet1.xml':
   assert [t.text for t in ET.fromstring(b).findall('.//{*}sheetData//{*}t')]==[v[0] for v in c]
   row='<row r="2">'+''.join('<c r="%s2" t="inlineStr"><is><t>%s</t></is></c>'%(chr(65+i),escape(value)) for i,(_,value) in enumerate(c))+'</row>'
   b=b.replace(b'</sheetData>',row.encode()+b'</sheetData>')
  out.writestr(key,b)
`,JSON.stringify(cells));
  await page.setInputFiles('#bxBook',name('one.xlsx'));await idle();
  await click('#bxPlan');assert.match(await note(),/新增 1/);
  await $('#bxConfirm').check();await click('#bxRun');
  assert.match(await note(),/本次保存 1 份，失败 0 份/);
  await save('#bxDeliver button','docs.zip');
  const orig=run(String.raw`
from io import BytesIO
import os,sys,json,zipfile,hashlib
os.chdir(sys.argv[1])
with zipfile.ZipFile('docs.zip') as z:
 (manifest,)=json.loads(z.read('生成清单.json'))['included']
 assert manifest['recordId']=='00008'
 n=manifest['word']
 assert n==os.path.basename(n)
 b=z.read(n)
 assert hashlib.sha256(b).hexdigest()==manifest['wordSha256']
 d=json.loads(z.read(manifest['draft']))
 assert d['size']==15.5 and d['leading']==27.5
 assert '1025.80' in d['body'] and '旧例' not in str(d)
 with zipfile.ZipFile(BytesIO(b)) as doc:
  x=doc.read('word/document.xml').decode()
  assert '1025.80' in x and '试字〔2026〕8号' in x and '旧例' not in x
  assert 'w:line="550"' in x and 'w:top="1701"' in x
 open(n,'xb').write(b)
 print(n)
`).trim();
  await click('#bxHistory');
  const original=fs.readFileSync(name(orig));
  async function compare(n,data,key){
   await page.setInputFiles('#bxAudit',{name:n,mimeType:'application/octet-stream',buffer:data});await idle();
   assert.equal(await $('#bxScroll tbody tr').getAttribute('data-audit'),key,await note());
   await page.selectOption('#bxAuditFilter',key);
   assert.match(await $('#bxScroll').innerText(),/00008/);
  }
  await compare(orig,original,'same');
  await compare('另一份.docx',original,'renamed');assert.ok(await $('#bxUnmatched').isVisible());
  await compare(orig,Buffer.concat([original,Buffer.of(0)]),'changed');
  assert.match(await $('#bxScroll').innerText(),/已保存 v1/);
  assert.doesNotMatch(await $('#bxScroll').innerText(),/无变化/);
  await shot('comparison');
  assert.ok(!await $('#bxUnmatched').isVisible());
  await click('#bxScroll tbody button');
  await save('#bxDetails button:has-text("取回 v1 Word")','retrieved.docx');
  assert.deepEqual(fs.readFileSync(name('retrieved.docx')),original);
  assert.deepEqual(errors,[]);
  console.log('PASS Document Center, layout-only consent, one filled notice, draft, DOCX, 3 read-only comparisons and exact retrieval');
 }finally{await browser.close();if(!process.argv[2])fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
