'use strict';
// Targeted unit test of the emitted task pane. No Office, display, user files or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const path=require('node:path'),crypto=require('node:crypto');
const read=name=>fs.readFileSync(path.join(process.argv[2],name),'utf8');
const html=read('taskpane.html'),selected=['labels.js','editing.js','taskpane.js'];
const scripts=Array.from(html.matchAll(/<script defer src="([a-z-]+\.js)\?v=([a-f0-9]{12})">/g),([,name,sha])=>{
 const bytes=read(name);
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex').slice(0,12),sha,name);
 return name;
});
assert.deepEqual(scripts.filter(name=>selected.includes(name)),selected);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function pane(tag){
 const nodes=new Map(),prepared=[],staticNodes=[];
 function el(key){
  if(!nodes.has(key))nodes.set(key,{dataset:{},children:[],value:'',textContent:'',addEventListener(){},
   setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},replaceChildren(...items){this.children=items},
   set selectedIndex(i){this.value=this.children[i].value}});
  return nodes.get(key);
 }
 Object.defineProperty(el('kinds'),'value',{get(){return this.chosen??''},set(v){this.chosen=this.children.find(o=>o.value===v)?.value}});
 for(const [,attrs,txt] of html.matchAll(/<[a-z0-9]+\s+([^>]*?data-la-[^>]+)>([^<>]*)/g)){
  const node=el(attrs.match(/\bid="([^"]+)"/)?.[1]??Symbol());
  for(const [,attr,key] of attrs.matchAll(/data-la-([a-z]+)="([^"]+)"/g))
   node.dataset['la'+attr[0].toUpperCase()+attr.slice(1)]=key;
  if(node.dataset.laText){
   assert(txt.trim(),'Never assign textContent to a container with controls');
   node.textContent=txt;
  }
  staticNodes.push(node);
 }
 const document={documentElement:{},getElementById:el,querySelector:el,addEventListener(){},
  querySelectorAll(expr){const k=expr.match(/^\[data-la-(\w+)\]$/)[1];return staticNodes.filter(n=>n.dataset['la'+k[0].toUpperCase()+k.slice(1)])}};
 const context=Object.freeze({displayLanguage:tag,contentLanguage:'pt-MO',requirements:{isSetSupported:()=>false}});
 const catalog=['工作联系函','户内整改日报','整改告知书','整改通知书'].map(name=>({name,group:'常用'}));
 let pending,attempts=0;
 const host={document,URLSearchParams,location:{protocol:'file:',search:'?host=ribbon'},addEventListener(){},
  setTimeout(fn){pending=fn},clearTimeout(){pending=null},URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){}},
  Option:class{constructor(text,value){this.text=text;this.value=value}},
  Office:{context,HostType:{Word:'Word'},onReady:cb=>cb({host:'Word',platform:'Mac'})},
  Word:{async run(){attempts++;throw Error('Synthetic read failed')}},
  wordSampler:{desktop:()=>true,capabilities:()=>({read:true})},letterPrintRules:{roles:{}},
  letterWordTemplates:{catalog,forms:{dailyKind:'户内整改日报'},async prepare(input){
   prepared.push(input);return {file:{size:1},names:[],canInsert:false};
  }}};
 host.window=host;
 vm.createContext(host);
 for(const name of selected)vm.runInContext(read(name),host,{filename:name});
 assert.equal(typeof el('kinds').onchange,'function',el('status').textContent);
 return {el,prepared,host,staticNodes,attempts:()=>attempts,async search(value){
  el('search').value=value;el('search').oninput();pending();await tick();
 }};
}
async function main(){
 const h=pane('en-GB'),{el,host,prepared}=h;
 const labels=h.staticNodes.filter(n=>n.dataset.laText);
 assert(labels.length>=50);
 for(const n of labels)assert(!n.textContent.startsWith('office.'));
 assert.equal(host.document.documentElement.lang,'en-GB');
 assert.equal(el('search').placeholder,'Search templates');
 assert.equal(el('search')['aria-label'],'Search templates');
 host.letterWordPane.open('templates');await tick();
 assert.equal(el('kinds').children[0].text,'Business letter');
 assert.equal(el('kinds').value,'工作联系函');
 await h.search('DAILY IN-UNIT');assert.equal(el('kinds').value,'户内整改日报');
 assert.equal(el('dailyRows').hidden,false);
 await h.search('工作联系');assert.equal(el('kinds').value,'工作联系函');
 await h.search('unknownXXX');assert.equal(el('kindCount').textContent,'No matching templates');
 assert.equal(el('kinds').children.length,0);
 host.letterWordPane.open('new:整改告知书');await tick();
 assert.deepEqual(prepared,['工作联系函','户内整改日报','工作联系函','整改告知书']);
 assert.equal(el('saveCopy').download,'整改告知书（副本）.docx');
 assert.equal(h.attempts(),0);
 assert.equal(host.Office.context.contentLanguage,'pt-MO');
 el('selected').value='未同步的正文';el('selected').selectionStart=2;
 host.letterWordLabels.bind({displayLanguage:'zh-TW'},host.document);
 assert.equal(el('selected').value,'未同步的正文');assert.equal(el('selected').selectionStart,2);
 host.letterWordPane.open('edit');await tick();await tick();
 assert.equal(h.attempts(),1);
 assert.equal(el('documentKind').textContent,'Word 文稿');
 assert.equal(host.letterWordPane.syncState().pending,false);
 const f=pane('xx-YY');assert.equal(f.el('search').placeholder,'搜索模板');
 const mo=pane('pt-MO');assert.equal(mo.el('search').placeholder,'Pesquisar modelos');
 assert.equal(mo.host.letterWordLabels.title('unknown-ID'),'unknown-ID');
 console.log(JSON.stringify({status:'PASS',type:'offline Office stub + emitted pane scripts',labels:labels.length,
  scripts,prepared,readRefusals:h.attempts(),writtenDocuments:0,locales:['en-GB','pt-MO','unknown → zh-Hans-CN']}));
}
main().catch(e=>{console.error(e);process.exitCode=1});
