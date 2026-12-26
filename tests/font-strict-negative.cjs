'use strict';
// Run against an explicit trusted proof source snapshot if this checkout
// only ships the standard export modes. Never substitute a simulated gate.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const face=require('./font-permissions.cjs');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../src'));
const missing=!process.argv[2]&&!fs.existsSync(path.join(root,'font-proof.js'));
require('node:test')('strict export rejects missing glyphs, restricted faces and substitutes',{
 skip:missing?'Strict export absent in this checkout. Pass its verified src directory.':false
},strictGate);
async function strictGate(){
 const source=name=>fs.readFileSync(path.join(root,name+'.js'),'utf8');
 const letterSfnt=require(path.join(root,'font-sfnt.js')),officeFaces=require(path.join(root,'font-library.js'));
 const title={type:'p',role:'title',text:'工'},body={type:'p',role:'body',text:'工'};
 const draft={project:true,family:'仿宋_GB2312',items:[title,body]};
 const element=()=>({dataset:{},append(){},replaceChildren(){},setAttribute(){},scrollIntoView(){}});
 const nodes=new Map(),get=id=>{
  if(!nodes.has(id))nodes.set(id,element());
  return nodes.get(id);
 };
 get('proofStrict').checked=get('proofRights').checked=true;
 get('sheets').querySelectorAll=selector=>[selector==='.docP.docMainTitle'?title:body];
 const dom={body:{classList:{contains:()=>false}},fonts:{ready:Promise.resolve()},createElement:element,
  addEventListener(){},createTreeWalker(node){
   const leaves=[{parentNode:node,data:node.text}];return {nextNode:()=>leaves.pop()};
  }};
 let bits=0,fallback=false,writes=0;
 const fonts={serial:0,strip:x=>x,bound(name){
  const bodyFace=name===draft.family;
  const bytes=face(bodyFace?'FangSong_GB2312':'SimSun',bodyFace?bits:0);
  const meta=letterSfnt.parse(bytes,true);
  const backup=bodyFace&&fallback;
  return {meta,name,hash:'synthetic',known:!backup,origin:backup?'open':'import'};
 }};
 const api=vm.runInNewContext(source('font-roles')+'\n'+source('font-proof')+'\n;({fontRoles,fontProof})',{
  document:dom,$:get,officeFaces,fontSources:fonts,NodeFilter:{SHOW_TEXT:4},revision:1,projectUI:{},
  MutationObserver:class{observe(){}},getComputedStyle:n=>({fontFamily:n===title?'宋体':draft.family}),
  DOMException,clearTimeout,personalFonts:{recheck:async()=>{}},exportThread:{write(){writes++}}
 });
 assert.equal((await api.fontRoles.inspect(draft)).ready,true);
 async function reject(reason,key='body'){
  const plan=await api.fontRoles.inspect(draft);
  assert.equal(plan.ready,false);
  assert.match(plan.roles[key].issues.join(' '),reason);
  await assert.rejects(api.fontProof.write(draft,'strict'),{name:'AbortError'});
  assert.equal(get('proofBadge').textContent,'精确导出已停止');
  assert.equal(writes,0);
 }
 body.text+='𠮷';await reject(/U\+20BB7/);body.text='工';
 title.text+='𠮷';await reject(/U\+20BB7/,'title');title.text='工';
 for(bits of [2,4,512,1])await reject(/嵌入权限/);
 bits=0;fallback=true;await reject(/备用字库/);
 console.log('PASS: heading/body U+20BB7, four denied/unknown fsType values and fallback. Writer calls:',writes);
}
