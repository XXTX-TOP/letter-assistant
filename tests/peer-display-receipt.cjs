'use strict';
// PEER-01. Small, offline contract check for the Mac web bridge. No live room or data.
// The form owns replacement, photo storage owns durability. The collaboration
// layer must be able to advance a view while the local write is unresolved.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path'),vm=require('node:vm');
const letter=require('../src/letter.js'),presentation=require('../src/peer-state.js');
const source=file=>readFileSync(path.join(__dirname,'../src',file+'.js'),'utf8');
const editor=source('editor'),begin=editor.indexOf('let savedRevision='),end=editor.indexOf('function resumeLetter(',begin);
assert(begin>=0&&end>begin,'update remember() fixture boundary');
const remember=editor.slice(begin,end);
const bridge=source('peer-media')+'\n'+source('peer');
const noop=()=>{};
function dom(){
 const nodes=new Map();
 function element(){
  return {dataset:{},textContent:'',set id(v){nodes.set(v,this)},setAttribute:noop,append:noop,
   before:noop,after:noop,addEventListener:noop,classList:{contains:()=>false,toggle:noop}};
 }
 const get=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
 return {get,document:{body:element(),addEventListener:noop,createElement:element}};
}
async function probe(mode){
 const {get,document}=dom(),commands=[],notes=[];
 const draft={...letter.defaults(),version:1,level:'普通',embed:true,sync:true,blocks:[],
  org:'合成单位',branch:'测试',to:'测试收件方',subject:'样稿',body:'仅在本机测试'};
 let resolve,reject,shown;
 const pending=new Promise((ok,fail)=>{resolve=ok;reject=fail});
 const cx={document,$:get,clearTimeout,requestAnimationFrame:()=>1,addEventListener:noop,
  localStorage:{getItem:()=>null,setItem:noop},notify:msg=>notes.push(msg),confirm:()=>true,
  webkit:{messageHandlers:{letterPeer:{postMessage:value=>commands.push(JSON.parse(value))}}},
  peerPresentation:presentation,projectDocs:require('../src/project.js'),wordSession:{},filing:{},
  pdfPosition:null,ready:()=>true,storeTimer:0,revision:0,getDraft:()=>shown,draftShelf:{title:()=>''},
  // Force the write boundary without transferring any pictures. The separate
  // replacement check exercises the actual per-picture store and marker.
  photoDrafts:{large:()=>mode!=='text-denied',save:()=>pending,saveText(){throw Error('拒写')}},
  projectUI:{active:true,openLetter(d){
   if(mode==='cancel')return false;
   this.active=false;shown=d;cx.revision++;cx.remember();return true;
  }}};
 cx.window=cx;vm.createContext(cx);vm.runInContext(remember+'\n'+bridge,cx);
 get('peerName').value='测试端';await get('peerBrowse').onclick();
 const deliver=e=>cx.letterPeers.receive(JSON.stringify(e));
 const guest={id:'B',name:'乙'},host={id:'A',name:'甲',host:true};
 const status={event:'status',mode:'guest',phase:'online',serial:0,self:guest,people:[host,guest],conflicts:[],pending:[]};
 deliver(status);
 deliver({event:'draft',serial:0,seen:'view-b',draft});
 if(mode==='cancel'){
  assert.deepEqual(commands.map(x=>x.cmd),['browse','stop']);assert.equal(shown,undefined);return;
 }
 assert.equal(shown.body,draft.body);
 // Inspect before settling the write. A persistence claim must never be
 // attached to this control frame, even if a synchronous text write failed.
 assert.deepEqual(commands.slice(1),[{cmd:'seen',seen:'view-b',serial:0}]);
 const saved=()=>vm.runInContext('savedRevision===revision',cx);
 assert.equal(saved(),false);
 if(mode!=='text-denied')assert.match(get('state').textContent,/正在保存/);
 if(mode==='late')cx.revision++;
 if(mode==='db-denied'||mode==='marker-denied')reject(Error(mode));
 else resolve(true);
 await new Promise(ok=>setImmediate(ok));
 assert.equal(saved(),mode==='stored',mode);
 if(mode==='stored')assert.match(get('state').textContent,/已存本机/);
 if(mode.endsWith('denied')){
  assert.match(get('state').textContent,/未缓存/);assert(notes.length>0);
 }
 assert.deepEqual(commands.map(x=>x.cmd),['browse','seen']);
 for(const text of [cx.letterPeers.summary(),presentation.status({...status,mode:'host',self:host})]){
  assert.doesNotMatch(text,/已保存|已存本机|已落盘|已暂存/);
 }
}
(async()=>{
 for(const name of ['cancel','text-denied','db-denied','marker-denied','stored','late']){
  await probe(name);console.log('PEER-01',name,'ok');
 }
})().catch(e=>{console.error(e);process.exitCode=1});
