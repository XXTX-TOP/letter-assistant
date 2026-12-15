'use strict';
// Shared, fully offline shell for targeted document checks, no app delegate or real profile.
// Select the separate headless shell explicitly. Never fall back to a GUI.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
const tests=__dirname,root=path.resolve(tests,'../..');
const shell=fs.realpathSync(process.env.LA06_HEADLESS_SHELL||'missing-headless-shell');
assert(['chrome-headless-shell','headless_shell'].includes(path.basename(shell)),'standalone headless shell required');
assert(process.argv.length===3,'expected the private preview Resources directory');
const resources=fs.realpathSync(process.argv[2]);
const source=name=>fs.readFileSync(path.join(resources,name),'utf8');
const html=source('LetterAssistant.html');
assert(html.includes('data-channel="app-store"')&&html.includes('window.letterDoc?.changed()'),'document preview bundle required');
for(const name of ['EditorFocus.js','EditorFocus.css','EditorSession.js'])
 assert.equal(source(name)===fs.readFileSync(path.join(root,'packaging/documents',name),'utf8'),true,'stale '+name);
const out=fs.mkdtempSync(path.join(os.tmpdir(),'la06-body-'));
console.log('Evidence',out);
execFileSync('python3',['-B','-c','from synthetic_letter import fixture; import sys; fixture(sys.argv[1])',out],{cwd:tests});
const raw=fs.readFileSync(path.join(out,'typed.letterdoc'),'utf8');
const errors=[];
async function start(browser,scale,contents=raw,{shared,identity="test-only"}={}){
 const context=shared||await browser.newContext({offline:true,acceptDownloads:false,serviceWorkers:'block',
  viewport:{width:scale===1?860:765,height:518},deviceScaleFactor:scale,colorScheme:scale===1?'light':'dark'});
 const p=await context.newPage();
 p.setDefaultTimeout(3800);
 p.on('pageerror',err=>errors.push(err.message.slice(0,160)));
 p.on('dialog',dialog=>{errors.push('dialog '+dialog.type());void dialog.dismiss()});
 p.on('request',r=>{if(/^(https?|wss?):/i.test(r.url()))errors.push('network attempt')});
 p.on('websocket',()=>errors.push('socket attempt'));
 await p.addInitScript(identity=>{
  window.letterDocumentID=identity;
  window.signals=[];
  window.webkit={messageHandlers:{
   letterDesktop:{postMessage(){}},
   documentSession:{async postMessage(msg){
    signals.push([msg.op,msg.generation??msg.active??null]);
    if(msg.op==='openDraftSessions')return window.livePeers||[];
    return true;
   }}
  }};
 },identity);
 await p.goto(pathToFileURL(path.join(resources,'LetterAssistant.html')).href);
 await p.addStyleTag({content:source('EditorFocus.css')});
 for(const file of ['EditorFocus.js','EditorSession.js'])await p.addScriptTag({content:source(file)});
 await p.addScriptTag({content:fs.readFileSync(path.join(tests,'BodyCheck.js'),'utf8')});
 assert.deepEqual(errors,[]);
 const opened=await p.evaluate(async raw=>{
  for(let pos=0;pos<raw.length;){
   let limit=Math.min(raw.length,pos+192*1024);
   if(limit<raw.length&&/[\ud800-\udbff]/.test(raw[limit-1]))limit--;
   letterDoc.stage(raw.slice(pos,limit));pos=limit;
  }
  const ok=await letterDoc.start(!!raw,raw?'':'对外通知','');
  if(!raw){
   $('docBody').focus();
   return {ok,kind:projectUI.kind,active:projectUI.active};
  }
  if(ok!==true)return {ok};
  cancelAnimationFrame(renderTimer);render();
  const print=await bodyCheck.stable();
  const body=$('body');body.focus();body.setSelectionRange(2,4,'backward');
  return {ok,version:letterDoc.generation,pages:JSON.parse(print).length,dpr:devicePixelRatio,
    desktop:document.documentElement.classList.contains('macOffice'),photos:getDraft().blocks.length};
 },contents);
 if(contents)assert(opened.ok===true&&opened.desktop&&opened.pages>1&&opened.photos===4&&opened.dpr===scale,JSON.stringify(opened));
 else assert(opened.ok===true&&opened.active&&opened.kind==='对外通知');
 return {context,p,opened};
}
async function main(run){
 const browser=await chromium.launch({headless:true,executablePath:shell,chromiumSandbox:true,timeout:7800,
  args:['--disable-background-networking','--disable-sync','--disable-breakpad','--no-first-run'],
  env:{PATH:process.env.PATH,HOME:out,CFFIXED_USER_HOME:out,TMPDIR:out+'/'}});
 try{
  const guard=new Promise((_,reject)=>setTimeout(()=>reject(Error('editor check exceeded 12s')),12000).unref());
  await Promise.race([run(browser),guard]);assert.deepEqual(errors,[]);
 }
 finally{await browser.close()}
}


module.exports={assert,fs,path,tests,execFileSync,out,raw,errors,start,main};
