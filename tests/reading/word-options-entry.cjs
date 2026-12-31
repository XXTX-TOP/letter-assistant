// A single ordinary Word file with two pairs of quotes and one simple table.
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const out=process.argv[2]||fs.mkdtempSync(path.join(os.tmpdir(),'word-opt-'));
function run(lines){return execFileSync('python3',['-IBS','-c',lines,out],{encoding:'utf8'})}
run(String.raw `
import sys,os,zipfile
os.chdir(sys.argv[1])
def p(s):return '<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>'
def td(s):return '<w:tc><w:tcPr/>'+p(s)+'</w:tc>'
def tr(a,b):return '<w:tr>'+td(a)+td(b)+'</w:tr>'
table='<w:tbl><w:tblPr><w:tblBorders><w:left w:val="single"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="2000"/></w:tblGrid>'+tr('事项','编号')+tr('标签','001')+tr('标识','002')+'</w:tbl>'
body=p('关于核对标识的通知')+p('各部门：')+p('请核对"标识"。')+p('请保留"标签"。')+table+p('请核对后归还。')
with zipfile.ZipFile('source.docx','w') as z:
 z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
 z.writestr('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="doc" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
 z.writestr('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:sectPr/></w:body></w:document>')
`);
(async()=>{
 const br=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROMIUM_FOR_TEST});
 const p=await br.newPage({offline:true,acceptDownloads:true,locale:'zh-CN',viewport:{width:1370,height:900}});
 const file=n=>path.join(out,n),src=fs.readFileSync(file('source.docx'));
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(process.argv[2]?4600:16000);
 const dialog=p.locator('#letterWordBatch'),c=label=>dialog.getByRole('button',{name:label,exact:true}).click();
 try{
  await p.goto(pathToFileURL(path.resolve('dist/LetterAssistant.html')).href);
  await p.waitForSelector('.la-center[aria-busy="false"]');
  await p.click('[data-lc-action=new]');await p.click('[data-lc-template=""]');
  await p.click('#laWriting');await p.click('button[data-tool=wordBatch]');
  await dialog.locator('input[type=file]').setInputFiles(file('source.docx'));
  const table=dialog.locator('input[aria-label*="三线表"]'),quotes=dialog.locator('input[aria-label*="成对引号"]');
  await table.waitFor();assert.equal(await quotes.count(),2);
  await c('选中全部可用段落');
  assert.equal(await quotes.first().isChecked(),false);
  assert.equal(await table.isChecked(),false);
  await c('清空选择');await table.check();await quotes.first().check();
  assert.equal(await quotes.last().isChecked(),false);
  await c('核对所选');
  assert.equal(await dialog.locator('.wb-row').count(),2);
  if(process.argv[2])await p.screenshot({path:file('selection.png')});
  await c('确认生成 1 份副本');
  const button=dialog.getByRole('button',{name:'另存副本',exact:true});
  await button.waitFor();
  const [d]=await Promise.all([p.waitForEvent('download'),button.click()]);await d.saveAs(file('corrected.docx'));
  assert.ok(fs.readFileSync(file('source.docx')).equals(src));
  assert.deepEqual(errors,[]);
  console.log(run(String.raw`
import sys,os,zipfile,xml.etree.ElementTree as ET
os.chdir(sys.argv[1])
def root(path):return ET.fromstring(zipfile.ZipFile(path).read('word/document.xml'))
a,b=root('source.docx'),root('corrected.docx')
def words(e):return [t.text for t in e.findall('.//{*}t')]
assert [s.replace('"标识"','“标识”') for s in words(a)]==words(b) and '请保留"标签"。' in words(b)
assert words(a.find('.//{*}tbl'))==words(b.find('.//{*}tbl'))
assert len(b.findall('.//{*}tcBorders'))>=6
print('PASS one opted-in pair, one protected pair, all six cells unchanged, three-line borders and no source write')
`));
 }catch(e){console.error(await dialog.innerText({timeout:400}).catch(()=>''),errors);throw e}
 finally{await br.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
