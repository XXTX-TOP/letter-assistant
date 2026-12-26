'use strict';
// Provide a verified packaging/linux directory if this tree is renderer-only.
// Real status handlers, synthetic Fontconfig records. No font or OS access.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const dir=path.resolve(process.argv[2]||'src');
const linux=path.resolve(process.argv[3]||'packaging/linux');
const read=name=>fs.readFileSync(path.join(linux,name),'utf8');
const root='letterapp://editor/index.html',senderFrame={url:root},sender={mainFrame:senderFrame};
const handlers=new Map(),window={};
const ipcRenderer={invoke:(name,...args)=>handlers.get(name)({senderFrame,sender},...args)};
const contextBridge={exposeInMainWorld(k,v){window[k]=v}};
vm.runInNewContext(read('pdf-preload.cjs'),{process:{isMainFrame:true},require(key){
 assert.equal(key,'electron');return {contextBridge,ipcRenderer};
}});
const mod={exports:{}};
let scans=0,reads=0,unavailable=false;
vm.runInNewContext(read('fonts.cjs'),{module:mod,require(key){
 if(key==='node:fs/promises')return {open(){reads++;throw Error('unexpected file read')}};
 if(key!=='node:child_process')return require(key);
 return {execFile(_,args,options,done){
  scans++;if(unavailable)return done(Error('Fontconfig unavailable'));
  done(null,{stdout:'SimSun\tSimSun\t/fixture/song.ttf\t0\nOther\tFangSongGB2312\t/fixture/fang.ttf\t0\n'});
 }};
}});
(async()=>{
 const {register}=mod.exports;
 await register({handle:(k,v)=>handlers.set(k,v)},()=>({webContents:sender}),root,[]);
 const flags={catalog:async()=>{},available:async()=>false,cacheRejected:()=>false,hasOriginalFang:()=>false};
 const src=name=>fs.readFileSync(path.join(dir,name+'.js'),'utf8');
 const context={window,officeFaces:require(path.join(dir,'font-library.js')),personalFonts:flags,fontSources:{}};
 if(fs.existsSync(path.join(dir,'font-sfnt.js')))context.letterSfnt=require(path.join(dir,'font-sfnt.js'));
 const check=vm.runInNewContext(src('font-availability')+'\nfontAvailability',context);
 const names=['宋体','仿宋_GB2312','FangSong-GB2312','仿宋','Songti SC'];
 const seen=Object.fromEntries(await check.check(names));
 const nameScans=scans;let unknown;
 if(context.letterSfnt){
  // The proof panel must see the same system names but cannot clear
  // the independent version/permission checks on that evidence.
  const title={type:'p',role:'title',text:'工'},body={type:'p',role:'body',text:'心'};
  const sheet={querySelectorAll:sel=>[sel==='.docP.docMainTitle'?title:body]};
  const doc={fonts:{ready:Promise.resolve()},createTreeWalker(node){
   const leaves=[{data:node.text,parentNode:node}];return {nextNode:()=>leaves.pop()};
  }};
  context.fontSources.strip=x=>x;
  context.fontSources.bound=async name=>({known:false,origin:'native',meta:{
   family:[name],postscript:name,match:t=>name===t,missing:()=>({count:0}),
   ...context.letterSfnt.embedding(name==='宋体'?0:2)
  }});
  const roles=vm.runInNewContext(src('font-roles')+'\nfontRoles',{...context,document:doc,$:()=>sheet,
   NodeFilter:{SHOW_TEXT:4},getComputedStyle:n=>({fontFamily:n===title?'宋体':'仿宋_GB2312'})});
  const plan=await roles.inspect({project:true,family:'仿宋_GB2312',items:[title,body]});
  console.log('Proof:',plan.roles.body.system,plan.roles.body.issues.join(' '));
  assert.match(plan.roles.body.system,/已发现/);assert.match(plan.roles.title.system,/已发现/);
  assert.equal(plan.ready,false);
  assert.match(plan.roles.title.issues.join(' '),/来源未确认/);
  assert.match(plan.roles.body.issues.join(' '),/嵌入权限/);
  // A failed scan returns an empty inventory. It cannot establish absence.
  unavailable=true;await window.linuxFonts.catalog();
  unknown=(await roles.inspect({project:true,family:'仿宋_GB2312',items:[title,body]})).roles.title.system;
 }
 const note=check.reminder(names.slice(0,2)).text;
 console.log(JSON.stringify({seen,note,nameScans,unknown,reads}));
 assert.deepEqual(seen,{'宋体':'system','仿宋_GB2312':'system','FangSong-GB2312':'system','仿宋':'unconfirmed','Songti SC':'unconfirmed'});
 if(context.letterSfnt)assert.match(unknown,/未确认/);
 assert.equal(nameScans,1);assert.equal(reads,0);
 assert.match(note,/未确认/);assert.doesNotMatch(note,/浏览器|已获授权|已嵌入/);
 window.linuxFonts.status=async()=>['Songti SC','FangSong'];
 assert.equal((await check.check(['宋体'])).get('宋体'),'unconfirmed');
 window.linuxFonts.status=async()=>{throw Error('unavailable')};
 window.FontFace=class{async load(){this.status='loaded'}};
 assert.equal((await check.check(['宋体'])).get('宋体'),'web');
 delete window.FontFace;
 assert.equal((await check.check(['宋体'])).get('宋体'),'unconfirmed');
 delete window.linuxFonts;
 assert.match(check.reminder(['宋体']).text,/浏览器/);
 console.log('PASS: native names, exact aliases, CSS-only, unavailable IPC and browser fallback');
})().catch(e=>{console.error(e);process.exitCode=1});
