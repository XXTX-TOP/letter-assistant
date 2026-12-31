// Lightweight in-memory adapter check. No browser, credentials, local documents or external service.
'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const vm = require('node:vm');
const cwd = require('node:path').resolve(__dirname, '../..');
function python(code,input) {
  return execFileSync(process.env.PYTHON || 'python3', ['-IB','-X','utf8','-c',code],
    {cwd,input,encoding:'utf8',maxBuffer:4*1024*1024});
}
const fixture = JSON.parse(python(`
import json, runpy
from html.parser import HTMLParser
from pathlib import Path
from types import SimpleNamespace
ui = SimpleNamespace(**runpy.run_path('src/region-host/bundle.py'))
lang = SimpleNamespace(**runpy.run_path('src/locale/bundle.py'))
base = '<html><body><span id="laRegionalSlot"></span></body></html>'
html = ui.embed(base, Path('.'), True)
assert ui.embed(base, Path('.'), False) == html
try:
    ui.embed(html,Path('.'),True)
    raise AssertionError('Duplicate embed')
except ValueError:
    pass
class Tree(HTMLParser):
    def __init__(self):
        super().__init__()
        self.stack = [[]]
    def handle_starttag(self, tag, attrs):
        assert tag not in ['iframe','object','embed','img','link','script']
        assert all(not k.startswith('on') for k,_ in attrs)
        child = []
        self.stack[-1].append([tag,dict(attrs),child])
        if tag!='input': self.stack.append(child)
    def handle_endtag(self,tag):
        self.stack.pop()
tree = Tree()
tree.feed(html.split('</style>',1)[1].split('</template>',1)[0])
assert len(tree.stack)==1
print(json.dumps([lang.engine(),lang.locales(),tree.stack[0],html.split('<script>',1)[1].split('</script>',1)[0]]))
`));
const [engine, locales, shell, code] = fixture;
assert(!/\b(?:fetch|eval|Function|postMessage)\s*\(|\.innerHTML\s*=/u.test(code));

const events = [];
class Element {
  constructor(tag,attrs={},children=[]) {
    this.tag=tag;this.value='';this.children=[];this.textContent='';this.dataset={};this.listeners={};
    this.style={setProperty(k,v){this[k]=v}};
    this.offsetWidth=700;this.clientWidth=800;
    this.classList={add:name=>{this.className+=' '+name}};
    for (const [key,value] of Object.entries(attrs)) {
      if (key.startsWith('data-')) this.dataset[key.slice(5)] = value;
      else this[key==='class' ? 'className':key] = value;
    }
    for (const node of children) this.append(new Element(...node));
  }
  append(...ns) {for (const n of ns) {this.children.push(n);n.parentElement=this}}
  prepend(n){this.children.unshift(n)}
  replaceChildren(...ns){this.children=[];this.append(...ns)}
  remove(){this.parentElement.children=this.parentElement.children.filter(n=>n!==this)}
  setAttribute(k,v){this[k]=v}
  get firstElementChild(){return this.children[0]}
  get options(){return this.children}
  get all(){return this.children.flatMap(k=>[k,...k.all])}
  getElementById(id){return this.all.find(k=>k.id===id)}
  querySelectorAll(selector){
    return this.all.filter(k=>selector.split(',').some(s=>{
      if (s.startsWith('.')) return k.className?.split(' ').includes(s.slice(1));
      const m=s.match(/^\[data-([\w-]+)(?:="([^"]+)")?\]$/);
      return m&&Object.hasOwn(k.dataset,m[1])&&(!m[2]||k.dataset[m[1]]===m[2]);
    }));
  }
  querySelector(s){return this.querySelectorAll(s)[0]}
  attachShadow(){return this.shadowRoot=new Element('root')}
  getContext(){return {measureText(){return {width:this.font.includes('"') ? 8:6}}}}
  getBoundingClientRect(){return {height:30}}
  showModal(){this.open=true}
  close(){this.open=false}
  addEventListener(k,f){(this.listeners[k]??=[]).push(f)}
  emit(type,args={}){for(const f of this.listeners[type]||[]) f({type,stopPropagation(){},...args})}
  click(){this.emit('click')}
  focus(){doc.activeElement=this;this.emit('focus')}
}
const doc = new Element('document'), win = new Element('window');
doc.readyState='complete'; doc.importNode=()=>new Element('fragment',{},shell);
doc.createElement=tag=>new Element(tag);
doc.dispatchEvent=e=>{events.push(e);doc.emit(e.type,e)};
doc.body=new Element('body');
const slot=new Element('span',{id:'laRegionalSlot'}), primary=new Element('textarea',{id:'body'});
primary.value='Main draft (unsaved)';
doc.body.append(primary,slot,new Element('template',{id:'laRegionShell'})); doc.append(doc.body);
let nextFrame=0;
const queue=new Map(), draws=()=>{
  for (const [id,f] of queue) {queue.delete(id);f()}
};
const files=[];
let saved=true, approve=true;
const ctx = vm.createContext({
  setTimeout:()=>1,clearTimeout(){},performance:{now:()=>performance.now()},
  document:doc,window:win,navigator:{platform:'MacIntel',languages:['zh-CN']},
  Blob,TextEncoder,TextDecoder,Intl,atob,
  CustomEvent:class{constructor(type,opts){this.type=type;Object.assign(this,opts)}},
  requestAnimationFrame(f){queue.set(++nextFrame,f);return nextFrame},
  cancelAnimationFrame(id){queue.delete(id)},
  download(blob,name){files.push({blob,name});return saved}
});
const prefs={ui:'zh-Hans-CN',document:'zh-Hant-MO',region:'CN',paper:'A4'};
vm.runInContext(require('node:fs').readFileSync(require('node:path').join(cwd,'src/diagnostics.js'),'utf8'),ctx);
ctx.letterLog.configure(1);
function recorded(code, reason) {
  const report=ctx.letterLog.report();
  const event=report.events.at(-1);
  assert.equal(event.code,code);
  assert.equal(report.axes.reason[event.values.reason],reason);
  assert(event.trace>0);
  assert.deepEqual(Array.from(report.events.filter(e=>e.trace===event.trace),e=>e.code),
    [code.replace(/_[A-Z]+$/,'_BEGIN'),code]);
  assert(!/閱覽服務|Leitura|Sessão|Main draft|Draft B|img src|Changed while|region\.json|\.docx|pin yin|測試組/.test(JSON.stringify(report)));
}
win.letterAppLocale={get:()=>({...prefs})};
win.confirm=()=>approve;
vm.runInContext(engine+'\n'+locales+'\nObject.assign(window,{letterLocale,letterLocaleUI,letterLocaleDocument});',ctx);
vm.runInContext(code,ctx);
const button=doc.getElementById('laRegionalButton');
let dialog,root;
const at=key=>root.getElementById('laR-'+key);
const input=key=>at('fields').all.find(n=>n.name===key);
const edit=(key,s)=>{const f=input(key);assert(f,key);f.value=s;f.emit('input')};
const choose=id=>{at('template').value=id;at('template').emit('change');draws()};
const app=win.letterRegional;
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function load(blob) {
  await app.action('open');
  at('openFile').files=[blob];at('openFile').emit('change');await tick();draws();
}
async function main(){
  assert.equal(button.textContent,'地区文书');
  assert.equal(app.isOpen(),false);assert.equal(app.hasUnsaved(),false);
  assert.equal(await app.action('save'),false);
  assert(!doc.getElementById('laRegionalDialog'),'ordinary draft must not allocate the editor');
  primary.isConnected=true;
  primary.focus();primary.selectionStart=2;primary.selectionEnd=6;
  let blocked=false;
  button.emit('mousedown',{preventDefault(){blocked=true}});
  if(!blocked)button.focus();
  button.click();draws();
  dialog=doc.getElementById('laRegionalDialog');
  root=dialog.firstElementChild.shadowRoot;
  recorded('REGION_INIT_OK','已完成');
  assert.equal(at('template').all.filter(n=>n.tag==='option').length,20);
  assert(app.isOpen());
  assert.equal(events.at(-1).detail.open,true);
  assert(!app.hasUnsaved());
  const body='甲 & 乙 <img src=x>\n第二段';
  const pairs={'first.title':'閱覽服務','first.body':body,'first.to':'測試組','first.sender':'示例處',
    secondary:'pt-MO','second.title':'Leitura','second.body':'Sessão fictícia.',
    'second.to':'Grupo','second.sender':'Unidade'};
  for (const [key,value] of Object.entries(pairs)) edit(key,value);
  draws();
  assert(app.hasUnsaved());
  const original=input('first.body');
  original.selectionStart=3;
  prefs.ui='en-GB'; doc.emit('la-locale-change',{detail:prefs});draws();
  assert.equal(button.textContent,'Regional documents •');
  assert.equal(input('first.body'),original);assert.equal(original.selectionStart,3);
  assert.equal(original.value,body);
  assert(!at('pages').all.some(n=>n.tag==='img'));
  assert(at('pages').all.some(n=>n.textContent==='甲 & 乙 <img src=x>'));
  const general=at('template').value;
  choose('tw-letter');edit('issuer','示例');
  choose(general);assert.equal(input('first.body').value,body);
  // A browser can collapse the textarea range as the modal returns focus.
  primary.selectionDirection='backward';
  primary.setSelectionRange=(start,end,direction)=>{
    primary.selectionStart=start;primary.selectionEnd=end;primary.selectionDirection=direction;
  };
  const nativeClose=dialog.close.bind(dialog);
  dialog.close=()=>{nativeClose();primary.setSelectionRange(0,0,'none')};
  await app.action('close');assert(!app.isOpen());assert.equal(events.at(-1).detail.open,false);
  assert.equal(doc.activeElement===primary,true,'opening button must not steal focus from the main draft');
  assert.deepEqual([primary.selectionStart,primary.selectionEnd],[2,6]);
  assert.equal(primary.selectionDirection,'backward');
  dialog.close=nativeClose;
  button.click();draws();assert.equal(input('second.title').value,'Leitura');
  await app.action('print'); assert.equal(files.length,0);
  const composing=input('first.body');
  at('fields').emit('compositionstart',{target:composing});edit('first.body','pin yin');
  await app.action('save');assert.equal(files.length,0);
  composing.value=body;
  at('fields').emit('compositionend',{target:composing});
  saved=false;assert.equal(await app.action('save'),false);
  recorded('REGION_SAVE_CANCEL','宿主未确认');
  assert(at('unsaved').textContent);
  saved=undefined;await app.action('save');assert(at('unsaved').textContent);
  recorded('REGION_SAVE_OK','仅完成请求');
  saved=true;assert.equal(await app.action('save'),true);
  recorded('REGION_SAVE_OK','已完成');
  const json=files.at(-1).blob;assert.equal(at('unsaved').textContent,'');
  assert.equal(JSON.parse(await json.text()).first.body,body);
  assert(app.hasUnsaved(),'other templates still have changes');
  edit('first.title','Draft B');
  approve=false;await load(json);assert.equal(input('first.title').value,'Draft B');
  recorded('REGION_OPEN_CANCEL','用户未确认');
  approve=true;await load(json);assert.equal(input('first.title').value,'閱覽服務');
  recorded('REGION_OPEN_OK','已完成');
  assert.equal(input('second.body').value,pairs['second.body']);
  const wrong=JSON.parse(await json.text());wrong.kind='Regional documents';
  await load(new Blob([JSON.stringify(wrong)]));assert.equal(input('first.title').value,'閱覽服務');
  assert.equal(at('feedback').dataset.error,'true');
  recorded('REGION_OPEN_FAIL','调用失败');
  assert.equal(await app.action('export'),true,at('feedback').textContent);
  recorded('REGION_WORD_OK','已完成');
  const word=files.at(-1);
  assert(word.name.endsWith('.docx'));
  const xml=python(`
import io,sys,zipfile,xml.etree.ElementTree as ET
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
    assert not z.testzip()
    xml=ET.fromstring(z.read('word/document.xml'))
    print(' '.join(xml.itertext()))
`,Buffer.from(await word.blob.arrayBuffer()));
  assert(xml.includes('甲 & 乙 <img src=x>'));assert(xml.includes('Sessão fictícia.'));
  let complete;
  saved=new Promise(resolve=>{complete=resolve});
  const saving=app.action('save');
  edit('first.title','Changed while writing');
  complete(true);await saving;assert(at('unsaved').textContent);
  recorded('REGION_SAVE_CANCEL','上下文已变');
  const loading=load({size:1,arrayBuffer:()=>new Promise(resolve=>{complete=resolve})});
  await tick();edit('first.title','Changed while opening');complete(await json.arrayBuffer());
  await loading;assert.equal(input('first.title').value,'Changed while opening');
  recorded('REGION_OPEN_CANCEL','上下文已变');
  // The last *written* snapshot is the clean baseline even if the editor
  // was changed back to the former value before the native acknowledgement.
  saved=true;assert.equal(await app.action('save'),true);
  const old=input('first.title').value;
  edit('first.title','Submitted copy');
  saved=new Promise(resolve=>{complete=resolve});
  const inFlight=app.action('save');
  edit('first.title',old);
  complete(true);assert.equal(await inFlight,false);
  assert.equal(input('first.title').value,old);assert(at('unsaved').textContent);
  edit('first.title','Submitted copy');assert.equal(at('unsaved').textContent,'');
  const orphan=input('first.body');
  await app.action('close');
  assert.equal(await app.openDraft(new Blob(['{']),()=>true),false);
  assert(!app.isOpen(),'invalid input must not open a blank regional draft');
  const race=app.openDraft({size:1,arrayBuffer:()=>new Promise(resolve=>{complete=resolve})},()=>true);
  assert.equal(await app.openDraft(json,()=>true),true);draws();
  assert.equal(input('second.body').value,pairs['second.body']);
  assert.equal(doc.activeElement,at('template'));
  orphan.value='late undo';orphan.emit('input');orphan.emit('change');orphan.focus();
  app.focus();assert.equal(doc.activeElement,at('template'));
  saved=true;assert.equal(await app.action('save'),true);
  assert.equal(JSON.parse(await files.at(-1).blob.text()).first.body,body);
  edit('first.title','Keep this active draft');
  complete(await json.arrayBuffer());assert.equal(await race,false);
  assert.equal(input('first.title').value,'Keep this active draft');
  await app.action('close');
  approve=false;
  assert.equal(await app.openDraft(json,()=>true),false);assert(!app.isOpen());
  approve=true;
  let valid=true;
  const delayed=app.openDraft({size:1,arrayBuffer:()=>new Promise(resolve=>{complete=resolve})},()=>valid);
  valid=false;complete(await json.arrayBuffer());assert.equal(await delayed,false);
  assert(!app.isOpen());button.click();draws();
  assert.equal(input('first.title').value,'Keep this active draft');
  assert.equal(primary.value,'Main draft (unsaved)');
  assert.equal(ctx.letterLog.report().events.filter(e=>e.code==='REGION_INIT_OK').length,1);
  await checkCenterFiles();
  console.log('PASS regional host · synthetic bilingual draft/Word, language and template identity, IME, cancelled and late I/O');
}
// Run the real centre, session and file decoder. Only the picker and storage are simulated.
async function checkCenterFiles(){
  if(app.isOpen())assert(await app.action('close'));
  const read=name=>require('node:fs').readFileSync(cwd+'/src/'+name+'.js','utf8');
  const run=s=>vm.runInContext(s,ctx);
  let home=true, center, session, snapshot, choices=0, picks=0, touches=0;
  const records=[];
  const store={list:async()=>records,status:()=>({issues:[],persistent:true}),
    rememberFile:async f=>{
      const row={id:'x-'+f.uuid,source:'external',version:'1',missing:false};
      records.push(row);return row;
    },resolve:async()=>({external:true}),touch:async()=>{touches++}};
  const create=doc.createElement;
  doc.createElement=tag=>{
    const el=create(tag);
    if(tag==='input')el.addEventListener('click',()=>{if(el.type==='file')picks++});
    return el;
  };
  doc.documentElement={dataset:{}};doc.body.classList.contains=()=>false;doc.body.matches=()=>false;
  Object.assign(ctx,{crypto:require('node:crypto').webcrypto,activeSaves:0,pending:0,filing:{},wordSession:{},
    proofCenter:{},pdfPosition:null,previewSync:{composing:()=>false},photoDrafts:{},ready:()=>true,
    projectUI:{stamp:0},letterIdentity:1,revision:0,$:()=>button,matchMedia:()=>({matches:false,addEventListener(){}}),
    createLetterCenterStore:()=>store,createLetterThumbnails:()=>({}),mountLetterCenter:()=>({update:s=>snapshot=s,destroy(){}})});
  win.letterDocumentCenter={state:()=>({home}),initialize:s=>session=s,bind:createCenter=>{
    center=createCenter({native:false,initEditor:()=>session,root:new Element('div'),freeze(){},
      prefs:{languages:{'zh-Hans-CN':['中文','cn']},aliases:{},counts:[]},
      showEditor(){home=false;center.hide()}});
  }};
  win.confirm=()=>{choices++;return false};
  const editor=read('editor');
  run(read('document-center/strings'));
  run(editor.slice(editor.indexOf('async function openDraftFile('),editor.indexOf('async function openValidatedDraft(')));
  run(read('document-center/session'));run(read('document-center/home'));
  session.digest=async f=>f.name;
  const show=async()=>{home=true;await center.show(true,'',session)};
  const file=(d,name='sample.REGION.JSON')=>Object.assign(new Blob([JSON.stringify(d)]),{name,lastModified:1});
  const draft=region=>{
    const d=win.letterLocaleDocument.create({kind:'通知',document:'en-GB',region,date:'2026-01-01'});
    d.first.body='prior '+region;return file(d);
  };
  await show();
  const previous=draft('GB');
  assert.equal(await center.drop([previous]),true);
  dialog=doc.getElementById('laRegionalDialog');root=dialog.firstElementChild.shadowRoot;
  assert.equal(input('first.body').value,'prior GB');
  edit('first.body','new GB');await app.action('close');await show();
  const id=records[0].id;
  assert.equal(await center.drop([draft('SG')]),false);
  assert.equal(choices,1);assert(!app.isOpen()&&home);
  const declined=snapshot.notice;
  let resolve;
  const slow=draft('SG'),data=await slow.arrayBuffer();
  slow.arrayBuffer=()=>new Promise(done=>{resolve=done});
  const opening=center.drop([slow]);await tick();ctx.projectUI.stamp++;resolve(data);
  assert.equal(await opening,false);assert(!app.isOpen()&&home);
  const changed=snapshot.notice;
  assert.equal(await center.drop([file({broken:true})]),false);
  const bad=snapshot.notice;
  assert.equal(await center.action('open',id),false);
  assert.equal(choices,2);assert(!snapshot.rows[0].missing);
  let reads=0;
  previous.arrayBuffer=async()=>{reads++;throw new DOMException('unavailable','NotReadableError')};
  assert.equal(await center.action('open',id),false);
  const missing=snapshot.rows[0].missing, unavailable=snapshot.notice;
  await center.action('open',id);
  assert.equal(touches,0);assert.equal(records.length,1);assert.equal(choices,2);
  assert(app.open());assert.equal(input('first.body').value,'new GB');assert.equal(input('region').value,'GB');
  await app.action('close');await show();
  const ordinary=file({},'ordinary.json');
  ctx.openValidatedDraft=async()=>true;
  assert.equal(await center.drop([ordinary]),true);await show();
  ordinary.text=async()=>{throw new DOMException('unavailable','NotReadableError')};
  ctx.notify=()=>{};
  assert.equal(await center.action('open',records[1].id),false);
  assert(snapshot.rows[1].missing);assert.equal(snapshot.notice,snapshot.strings.openFailed);
  assert.equal(touches,0);assert.equal(records.length,2);
  assert.equal(primary.value,'Main draft (unsaved)');
  const w=snapshot.strings;
  assert.deepEqual({declined,changed,bad,missing,unavailable,reads,picks},
    {declined:'',changed:w.restoreFailed,bad:w.openFailed,missing:true,unavailable:w.missingFile,reads:1,picks:1});
  console.log('PASS centre: decline, stale draft, invalid JSON schema, reselect, ordinary JSON and history');
}
main().catch(error=>{console.error(error);process.exitCode=1});
