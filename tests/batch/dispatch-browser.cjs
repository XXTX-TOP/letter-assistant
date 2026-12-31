'use strict';
require('../hosted-only.cjs');
if(process.platform!=='linux'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Use hosted Linux');
const {chromium}=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const start=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href;

const code='模拟分公司青溪园[2026]013号';
const common={date:'2026-12-29',to:'模拟收件组',closing:'请联系复核。',attachments:'测试清单',contact:'000456',issuer:'模拟中心',dept:'模拟组'};
const cases=[
 ['印发通知',{...common,recordId:'0011',docNo:'模拟办〔2026〕17号',title:'关于印发《清点办法》的通知',
  body:'请逐项清点。\n如有疑问请反馈。',dept:'模拟办公室'}],
 ['整改通知书',{...common,recordId:'0012',docNo:'【模拟中心】整字〔2026〕第0008号',title:'整改通知书',
  room:'01-0203',phone:'000123',body:'墙面局部待核。',basis:'按清点记录复查。',actions:'请核对点位。',
  reply:'三日内联系',due:'七日内完成',review:'请提供复核材料。',late:'逾期请说明原因。'}],
 ['项目请示',{...common,recordId:'0013',docNo:code,title:'关于青溪园清点方案的请示',project:'青溪园',
  body:'本次提请核对的文号为'+code+'。',terms:'费用另报。',decision:'请审议清点方案。',
  dept:'模拟分公司',center:'青溪园测试服务中心'}]
];

// Fill a copy of the downloaded XLSX, retaining all template metadata.
// Read the delivered bytes independently of the browser's own Office parsers.
const python=(source,dir,data)=>execFileSync('python3',['-B','-c',source],{
 cwd:dir,input:JSON.stringify(data),encoding:'utf8'
});
const fill=String.raw`
import json,sys,zipfile,xml.etree.ElementTree as ET
columns=json.load(sys.stdin)
x='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
ET.register_namespace('',x[1:-1])
with zipfile.ZipFile('blank.xlsx') as src, zipfile.ZipFile('filled.xlsx','x',zipfile.ZIP_DEFLATED) as dst:
    assert src.testzip() is None
    assert [s.get('name') for s in ET.fromstring(src.read('xl/workbook.xml')).iter(x+'sheet')]==['数据','填写说明','示范表']
    target='xl/worksheets/sheet1.xml'
    sheet=ET.fromstring(src.read(target))
    rows=sheet.find(x+'sheetData')
    assert len(rows)==1 and rows[0].get('r')=='1'
    assert [''.join(c.itertext()) for c in rows[0]]==[label for label,value in columns]
    row=ET.SubElement(rows,x+'row',r='2')
    for head,(_,value) in zip(rows[0],columns):
        cell=ET.SubElement(row,x+'c',r=head.get('r')[:-1]+'2',t='inlineStr')
        ET.SubElement(ET.SubElement(cell,x+'is'),x+'t').text=value
    for name in src.namelist():
        dst.writestr(name,ET.tostring(sheet,encoding='utf-8') if name==target else src.read(name))
`;
const inspect=String.raw`
import hashlib,io,json,sys,zipfile,xml.etree.ElementTree as ET
kind,v=json.load(sys.stdin)
w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
def content(doc,part):
    return ''.join(n.text or '' for n in ET.fromstring(doc.read(part)).iter(w+'t'))
with zipfile.ZipFile('result.zip') as bundle:
    assert bundle.testzip() is None and len(bundle.namelist())==3
    report=json.loads(bundle.read('生成清单.json'))
    row,=report['rows']
    entry,=report['included']
    assert report['templateId']=='catalog/'+kind and row['outcome']=='saved'
    assert row['recordId']==entry['recordId']==v['recordId'] and row['docNo']==v['docNo']
    assert entry['version']==1 and entry['word'].endswith('.docx') and entry['draft'].endswith('.草稿.json')
    raw,draft=bundle.read(entry['word']),bundle.read(entry['draft'])
    assert hashlib.sha256(raw).hexdigest()==entry['wordSha256']==row['sha256']
    assert hashlib.sha256(draft).hexdigest()==entry['draftSha256']
with zipfile.ZipFile(io.BytesIO(raw)) as doc:
    assert doc.testzip() is None
    body=content(doc,'word/document.xml')
    for key,value in v.items():
        if key in ('recordId','docNo'): continue
        for line in ('2026年12月29日' if key=='date' else value).splitlines():
            assert line in body,(kind,key,line)
    assert body.count(v['docNo'])==1
    if kind=='项目请示':
        ref,=ET.fromstring(doc.read('word/document.xml')).iter(w+'headerReference')
        rid=ref.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']
        rel,=[r for r in ET.fromstring(doc.read('word/_rels/document.xml.rels')) if r.get('Id')==rid]
        assert rel.get('Type').endswith('/header') and rel.get('Target')=='header1.xml'
        assert content(doc,'word/header1.xml')==v['docNo']
    assert not any(s in body for s in ('已审批','此件公开发布','已送达','（盖章）','EXAMPLE-'))
print(draft.decode('utf8'))
`;

// Alter the real worker result exactly once. Leave the original document.xml
// (including the correct number) intact and keep a well-formed, linked header.
async function changeHeader(page,replacement){
 await page.evaluate(({expected,replacement})=>{
  const write=exportThread.write;
  exportThread.write=async function(model){
   exportThread.write=write;
   const blob=await write.call(this,model);
   const file=b=>new File([b],'synthetic.docx');
   const pkg=await wordArchive.open(file(blob),{snapshot:true});
   const header='word/header1.xml',doc=pkg.xml(header);
   const nodes=Array.from(doc.getElementsByTagNameNS('*','t'));
   if(nodes.map(n=>n.textContent).join('')!==expected)throw Error('Unexpected source header');
   nodes.forEach((n,i)=>{n.textContent=i?'':replacement});
   const xml=new XMLSerializer().serializeToString(doc);
   const changed=await letterBatchWorkbook.zip(pkg.paths.map(name=>({name,data:name===header?xml:pkg.read(name)})));
   const probe=await wordSource.open(file(changed),{snapshot:true});
   if(!probe.paras.some(p=>p.text().includes(expected))||(probe.requestHead?.code??'')!==replacement)
    throw Error('Header fault did not reach the actual DOCX');
   return changed;
  };
 },{expected:code,replacement});
}

async function check(browser,kind,v){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dispatch-browser-'));
 const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1410,height:930}});
 try{
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('HTTP request attempted')});
  page.setDefaultTimeout(30000);
  const idle=()=>page.waitForSelector('#batchDialog:not([aria-busy="true"])');
  const status=()=>page.innerText('#bxNotice');
  const bundles=page.locator('#bxDeliver button').filter({hasText:'ZIP'});
  async function download(button,name){
   const [d]=await Promise.all([page.waitForEvent('download'),button.click()]);
   await d.saveAs(path.join(dir,name));await idle();
  }
  async function generate(){
   assert.match(await status(),/新增 1\s/);
   assert.ok((await page.innerText('#bxScroll')).includes(v.docNo));
   await page.check('#bxConfirm');await page.click('#bxRun');await idle();
  }
  await page.goto(start);
  await page.waitForSelector('.la-center[aria-busy="false"]');
  await page.locator('[data-lc-action=batch]').first().click();
  await page.selectOption('#bxKind','catalog/'+kind);
  assert.ok(await page.locator('#bxSeriesPanel').evaluate(el=>el.hidden));
  const fields=await page.evaluate(async({kind,v})=>{
   const t=letterBatchCatalog.list().find(x=>x.id==='catalog/'+kind),flow=letterBatchFlow;
   if(t.mode!=='Dispatch'||!t.numbered||!t.manualOnly||t.blocked)throw Error('Registration mismatch');
   const headers=t.fields.map(f=>f.label),mapping=flow.autoMap(t,headers);
   const plan=(no,options)=>flow.plan(t,{headers,rows:[{line:2,issues:[],
    cells:t.fields.map(f=>f.key==='docNo'?no:v[f.key])}]},mapping,options);
   let reason='';
   try{await plan('',{series:{prefix:'LH-2026-12-',width:3,start:1}})}catch(e){reason=e.message}
   if(!reason.includes('不能套用其他流水'))throw Error('Automatic series was not rejected');
   const invalid=[['','缺少必填文号'],['LH-2026-12-001','工作联系函']];
   if(kind==='项目请示')invalid.push(['模拟办〔2026〕17号','印发通知'],[v.docNo.replace('青溪园','其他园'),'印发通知']);
   for(const [no,why] of invalid){
    const [row]=(await plan(no)).items;
    if(row.action!=='blocked'||!row.issues.join('').includes(why))throw Error('Invalid manual number: '+row.issues);
   }
   return t.fields;
  },{kind,v});
  assert.deepEqual(fields.map(f=>f.key).sort(),Object.keys(v).sort());
  assert.ok(fields.find(f=>f.key==='docNo').required);
  await download(page.locator('#bxDownload'),'blank.xlsx');
  python(fill,dir,fields.map(f=>[f.label,v[f.key]]));
  await page.setInputFiles('#bxBook',path.join(dir,'filled.xlsx'));await idle();
  assert.ok(await page.isEnabled('#bxPlan'),await status());
  await page.click('#bxPlan');await idle();
  if(kind==='项目请示'){
   for(const replacement of [code.replace('013','014'),'']){
    await changeHeader(page,replacement);
    await generate();
    assert.match(await status(),/本次保存 0 份，失败 1 份/);
    assert.match(await page.innerText('#bxScroll'),/项目请示页眉文号与台账不一致/);
    assert.equal(await bundles.count(),0);
    const counts=await page.evaluate(async()=>{
     const t=letterBatchCatalog.list().find(x=>x.title==='项目请示');
     const {previous,claims}=await letterBatchLedger.snapshot(t);
     return [previous.length,claims.length];
    });
    assert.deepEqual(counts,[0,0]);
    await page.locator('#bxDeliver button').filter({hasText:'重新比对'}).click();await idle();
   }
  }
  await generate();
  assert.match(await status(),/本次保存 1 份，失败 0 份/);
  await download(bundles,'result.zip');
  const saved=JSON.parse(python(inspect,dir,[kind,v]));
  assert.equal(saved.kind,kind);
  const reopened=await page.evaluate(d=>{
   const {d:copy,m}=projectDocs.prepare(d);
   return {copy,no:m.no};
  },saved);
  assert.deepEqual(reopened.copy,saved);
  assert.equal(reopened.no,v.docNo);
  for(const [key,value] of Object.entries(v)){
   if(key!=='recordId'&&key!=='docNo')assert.equal(saved[key]??saved.rect?.[key]??saved.request?.[key],value,key);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',kind,'manual number, XLSX, plan, DOCX XML, saved draft',kind==='项目请示'?'and two rejected header faults':'');
 }finally{await context.close();fs.rmSync(dir,{recursive:true,force:true})}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const [kind,v] of cases)await check(browser,kind,v)}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
