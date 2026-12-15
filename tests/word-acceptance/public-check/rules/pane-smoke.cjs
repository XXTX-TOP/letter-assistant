'use strict';
// Dedicated single-action probe of the packaged pane and its actual JSON links.
// Mock only the Word host. Do not call private event handlers or collector APIs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright-core');
const mount=require('../../../layout/word-pane-host.cjs');
const {install}=require('../../../layout/word-date.cjs');
const {reference,checkPair,candidate,sha}=require('./pane-pair.cjs');

async function main(dir,key,out) {
  assert.ok(dir && ['one','four'].includes(key),'pane-smoke.cjs UNPACKED_0867b5f one|four [NEW_PRIVATE_DIRECTORY]');
  if (out) assert.equal(fs.existsSync(out),false);
  const site=path.resolve(dir,'site/word');
  const manifest=sha(fs.readFileSync(path.join(site,'manifest.xml')));
  assert.equal(manifest,candidate);
  const python=process.env.PYTHON||'python3';
  const helper=path.resolve(__dirname,'../..');
  execFileSync(python,['-B',path.join(helper,'candidate.py'),'check',dir],{encoding:'utf8'});
  const ref=reference(dir,key,python);
  const {xml,input}=ref;
  const executablePath=process.env.LA_HEADLESS_SHELL;
  assert.match(path.basename(executablePath || ''),/^chrome-headless-shell(?:\.exe)?$/u);
  const browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']});
  try {
    const page=await browser.newPage({offline:true,acceptDownloads:true,serviceWorkers:'block',
      viewport:{width:364,height:750}});
    page.setDefaultTimeout(5500);
    const errors=[];
    const command=await mount(page,errors,{site,fromRibbon:true,openEditor:false});
    await page.evaluate(install,xml);
    const inspect=()=>page.evaluate(()=>({xml:mock.xml(),writes:mock.writes,selection:mock.selectionWrites,
      date:mock.dateWrites,inserted:!!mock.inserted}));
    const start=await inspect();
    assert.deepEqual({...start,xml:null},{xml:null,writes:0,selection:0,date:[],inserted:false});
    await command('letter_layout');
    async function download(withText) {
      const check=page.locator('#include');
      if(withText) await check.check();
      assert.equal(await check.isChecked(),withText);
      await page.getByRole('button',{name:'采集当前文档',exact:true}).click();
      const link=page.getByRole('link',{name:withText?'保存对照报告（含正文）':'保存结构报告（不含正文）',exact:true});
      await link.waitFor({state:'visible'});
      const [download]=await Promise.all([page.waitForEvent('download'),link.click()]);
      const stream=await download.createReadStream();
      const blocks=[];
      for await (const buf of stream) blocks.push(buf);
      const raw=Buffer.concat(blocks);
      const item=JSON.parse(raw.toString('utf8'));
      assert.equal(item.includesText,withText);
      if (!withText) assert.doesNotMatch(raw.toString('utf8'),/示例物业|模拟协作|LAB-2026|示意图|本函为|2026年12月|<w:|"text":/u);
      await download.delete();
      assert.deepEqual(await inspect(),start);
      return {raw,item};
    }
    const hidden=await download(false);
    const included=await download(true);
    const {limited,full,stale}=checkPair(key,hidden,included,ref);
    await page.locator('#clear').click();
    assert.equal(await page.locator('#include').isChecked(),false);
    assert.equal(await page.locator('#downloads a').count(),0);
    assert.deepEqual(await inspect(),start);
    assert.deepEqual(errors,[]);
    const receipt={source:'simulated Office.js',hostVerified:false,manifest,key,writes:0,selectionWrites:0,
      hidden:limited,withText:full,wrongDocument:stale,cleared:true,
      hashes:{hidden:sha(hidden.raw),withText:sha(included.raw),docx:input.docxSHA256}};
    if (out) {
      fs.mkdirSync(out,{recursive:false});
      for (const [name,data] of Object.entries({hidden:hidden.raw,withText:included.raw,receipt:JSON.stringify(receipt,null,2)}))
        fs.writeFileSync(path.join(out,name+'.json'),data,{flag:'wx'});
    }
    console.log(JSON.stringify({source:receipt.source,key,hidden:limited.fields,explicit:full.fields,stale:stale.fields,
      pages:full.pageCount,sign:full.signature,sourceIssues:full.issues.map(i=>i.code),cleared:true,writes:0}));
  } finally {
    await browser.close();
  }
}
main(...process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
