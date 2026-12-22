'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');

async function verify(browser,file){
 const page=await browser.newPage({offline:true,viewport:{width:1420,height:960}});
 try{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',dialog=>dialog.accept());
  page.setDefaultTimeout(20000);
  await page.goto(pathToFileURL(file).href);
  await page.waitForSelector('.paper');
  // Same isolated fixture as the native WebKit host, never a user script.
  const js=readFileSync(require.resolve('./mac-perf/resize.js'),'utf8');
  const result=JSON.parse(await page.evaluate('(async hosted=>{\n'+js+'\n})(true)'));
  assert.equal(result.wordReopened,true);
  assert.equal(result.restored,true);
  assert.equal(result.selection,true);
  await require('./resize-typing.cjs')(page);
  assert.deepEqual(errors,[]);
  console.log('PASS resize and restore',JSON.stringify(result));
 }finally{await page.close()}
}
module.exports=verify;
if(require.main===module)(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'msedge',headless:true});
 try{await verify(browser,process.argv[2])}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
