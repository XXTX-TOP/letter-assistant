require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {readFileSync, readdirSync}=require('node:fs');
const assert=require('node:assert/strict');
const old=/xxtxtop@gmail\.com/;
const current=/xiongshijie@dotmail\.com/;
const read=path=>readFileSync(path,'utf8');
(async()=>{
 // All generated editor variants use a single shared footer; old licensing
 // metadata may appear in their HTML license comments, but not in that footer.
 const files=readdirSync('dist').filter(name=>name.endsWith('.html')).map(name=>'dist/'+name);
 files.push('dist/macos/LetterAssistant.html');
 assert.ok(files.length>2);
 for(const path of files){
   const footer=read(path).match(/<footer class="byline"[\s\S]*?<\/footer>/);
   assert.ok(footer,path);
   assert.match(footer[0],current,path);
   assert.doesNotMatch(footer[0],old,path);
 }
 for(const path of ['README.md','packaging/main.swift','packaging/windows.nsi','windows-native/App.cpp','windows-native/peer.rc','windows-native/bundle.py'])
   assert.match(read(path),current,path);
 // Keep license/rights-holder contact separate from product feedback.
 assert.match(read('LICENSE'),old);
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const p=await browser.newPage({offline:true,viewport:{width:1280,height:800}});
   await p.goto(pathToFileURL(require('node:path').resolve('dist/LetterAssistant.html')).href+'#editor');
   await p.waitForSelector('.byline');
   assert.match(await p.innerText('.byline'),current);
   assert.doesNotMatch(await p.innerText('.byline'),old);
   assert.doesNotMatch(await p.innerText('#sheets'),/(?:xxtxtop@gmail\.com|xiongshijie@dotmail\.com)/);
 }finally{await browser.close()}
 console.log('Verified product feedback in '+files.length+' editor variants and the offline UI.');
})().catch(e=>{console.error(e);process.exitCode=1});
