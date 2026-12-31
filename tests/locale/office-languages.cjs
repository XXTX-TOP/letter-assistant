'use strict';
// Drive the real command entry with a stubbed Office boundary. Never start or automate Word/WPS.
// Usage: node tests/locale/office-languages.cjs <bundle --host --content> <word-manifest.py --out>
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const [host,fixture]=process.argv.slice(2);
if(!host||!fixture)throw Error('Pass the --host --content JS and the word-manifest.py --out file');
const {rows,actions,sha256}=JSON.parse(fs.readFileSync(fixture,'utf8'));
const {l,docs,ui,db}=vm.runInNewContext(fs.readFileSync(host,'utf8')+
 '\n;({l:letterLocale,docs:letterLocaleDocument,ui:letterLocaleUI,db:letterLocaleResources})',{Intl,navigator:{languages:['en-SG']}});
const code=key=>fs.readFileSync(path.join(__dirname,'../../office/word/'+key+'.js'),'utf8');
const commands=code('commands');
// Use the actual template catalogue, without loading its renderer, artwork or any documents.
const source={projectDocs:require('../../src/project'),rectification:require('../../src/rectification'),
 XMLSerializer:class{},wordArchive:{},wordSource:{}};
for(const id of ['issueEditor','wordProvenance','wordSections','wordAudit','wordAuditView','letterBody',
 'originalFields','originalRangeSafe','letterFormBindings'])source[id]=null;
vm.runInNewContext(code('templates'),source);
const {catalog,jointDispatch}=source.letterWordTemplates;
const names=Array.from(catalog,item=>item.name);
assert.equal(names.length,150);assert.equal(new Set(names).size,names.length);
const tags=['zh-CN','zh-HK','zh-MO','zh-TW','en-GB','en-US','en-SG','pt-MO'];
for(const tag of tags){
 const list=ui.entries(names,tag);
 assert.deepEqual(Array.from(list,entry=>entry.id),names);
 assert.equal(new Set(list.map(o=>o.label)).size,names.length);
 if(tag.startsWith('en-')||tag==='pt-MO')assert.ok(list.every(o=>o.id==='SOP'||o.label!==o.id));
 assert.notEqual(l.templateName('印发通知',tag),l.templateName(jointDispatch,tag));
}
const saved=docs.create({document:'zh-MO',secondary:'pt-MO',region:'MO',date:'2024-02-29',
 number:'TEST-0007',pageBreak:true},true);
const initial=JSON.stringify(saved);
const layout=JSON.stringify(docs.checked(saved));
const app={ui:'en-GB',document:saved.document,region:saved.region,paper:saved.paper};
const original=Object.freeze({displayLanguage:'zh-TW',contentLanguage:'pt-MO'});
function probe(context,settings,expected){
 const state=l.resolveOffice(context,settings);
 assert.equal(Object.isFrozen(state),true);
 assert.deepEqual([state.displayLanguage,state.contentLanguage,state.ui,state.document,state.region,state.paper],expected);
 assert.equal(JSON.stringify(saved),initial);assert.equal(JSON.stringify(docs.checked(saved)),layout);
 return {display:state.displayLanguage,content:state.contentLanguage,ui:state.ui,
  document:state.document,region:state.region,paper:state.paper,issues:Array.from(state.issues)};
}
const axes={
 original:probe(original,app,['zh-TW','pt-MO','en-GB','zh-Hant-MO','MO','A4']),
 displayOnly:probe({...original,displayLanguage:'en-US'},app,['en-US','pt-MO','en-GB','zh-Hant-MO','MO','A4']),
 contentOnly:probe({...original,contentLanguage:'en-US'},app,['zh-TW','en-US','en-GB','zh-Hant-MO','MO','A4']),
 appOnly:probe(original,{...app,ui:'zh-CN'},['zh-TW','pt-MO','zh-Hans-CN','zh-Hant-MO','MO','A4']),
 automaticUI:probe(original,{...app,ui:'auto'},['zh-TW','pt-MO','zh-Hant-TW','zh-Hant-MO','MO','A4']),
 newDocument:probe(original,{document:'auto'},['zh-TW','pt-MO','zh-Hant-TW','pt-MO','MO','A4']),
 newUS:probe({...original,contentLanguage:'en-US'},{document:'auto'},['zh-TW','en-US','zh-Hant-TW','en-US','US','Letter']),
 regionOverride:probe({...original,contentLanguage:'en-US'},{document:'auto',region:'MO'},['zh-TW','en-US','zh-Hant-TW','en-US','MO','A4']),
 savedCN:probe(original,{ui:'pt-MO',document:'zh-CN',region:'CN'},['zh-TW','pt-MO','pt-MO','zh-Hans-CN','CN','A4']),
 unsupported:probe({displayLanguage:'fr-CA',contentLanguage:'ar-EG'},{document:'auto'},['fr-CA','ar-EG','zh-Hans-CN','zh-Hans-CN','CN','A4']),
 missing:probe({displayLanguage:'en-US',get contentLanguage(){throw Error('unavailable')}},{document:'auto'},
  ['en-US','','en-US','zh-Hans-CN','CN','A4']),
 missingUI:probe({contentLanguage:'pt-MO'},{document:'auto'},['','pt-MO','zh-Hans-CN','pt-MO','MO','A4'])
};
assert.deepEqual(axes.original.issues,[]);
assert.ok(axes.unsupported.issues.includes('rtl')&&axes.unsupported.issues.includes('uiFallback'));
assert.ok(axes.missing.issues.includes('documentFallback'));
// Explicit saved languages override unavailable or conflicting host content.
assert.deepEqual(Array.from(l.resolveOffice({contentLanguage:'ar-SA'},app).issues),[]);
// Stub only DOM control storage and the DOCX preparation boundary. Execute the real pane selection logic.
const controls=new Map(),prepared=[];
function element(id){
 if(!controls.has(id))controls.set(id,{dataset:{},textContent:'',value:'',children:[],
  setAttribute(){},removeAttribute(){},addEventListener(){},replaceChildren(...nodes){this.children=nodes},
  set selectedIndex(i){this.value=this.children[i].value}});
 return controls.get(id);
}
Object.defineProperty(element('kinds'),'value',{
 get(){return this.chosen||''},set(value){this.chosen=this.children.find(n=>n.value===value)?.value}
});
const bindings=new Map(),opened=[],errors=[];
let completed=0,shown=0,documentCalls=0;
const boundary={letterRibbon:actions,console:{warn:msg=>errors.push(msg)},
 Office:{context:original,actions:{associate(id,handler){assert.ok(!bindings.has(id));bindings.set(id,handler)}},
  addin:{async showAsTaskpane(){shown++}},onReady:async fn=>fn?.()},
 location:{protocol:'file:',search:'?host=ribbon'},URLSearchParams,addEventListener(){},
 document:{getElementById:element,querySelector:element,addEventListener(){}},
 Option:class{constructor(text,value){this.text=text;this.value=value}},
 URL:{createObjectURL(){return 'blob:test'},revokeObjectURL(){}},
 letterWordTemplates:{catalog,forms:{dailyKind:'户内整改日报'},async prepare(id){
  prepared.push(id);return {file:{size:1},names:[],canInsert:false};
 }},Word:{run(){documentCalls++;throw Error('unexpected Word operation')}}};
boundary.window=boundary;
vm.createContext(boundary);
vm.runInContext(code('editing'),boundary);
const pane=boundary.letterWordPane;
pane.mount();
boundary.letterWordPane={open(v){opened.push(v);pane.open(v)}};
vm.runInContext(commands,boundary);
assert.deepEqual([...bindings.keys()].sort(),Object.keys(actions).sort());
const newIds=['工作联系函','对外通知','公告','温馨提示','整改告知书','会议通知','会议纪要','户内整改日报','工作报事单'];
const routes={};
for(const [i,id] of newIds.entries()){
 const cmd='letter_templates'+i;assert.deepEqual(actions[cmd],['new',id]);routes[cmd]='new:'+id;
}
assert.deepEqual(actions.letter_templates,['open','templates']);routes.letter_templates='templates';
async function run(){
 for(const tag of [...tags,'fr-CA']){
  const state=l.resolveOffice({displayLanguage:tag,contentLanguage:'en-SG'},app);
  assert.equal(state.ui,app.ui);
  const label=key=>rows[key][tag]??rows[key]['zh-CN'];
  assert.equal(label('DisplayName'),l.text(tag,'office.name'));
  assert.equal(label('Tab.Label'),label('DisplayName'));
  assert.equal(label('Label.choice.templates'),l.text(tag,'menu.allTemplates')+'…');
  assert.notEqual(l.templateName('整改告知书',tag),l.templateName('整改通知书',tag));
  boundary.Office.context=Object.freeze({displayLanguage:tag,contentLanguage:'en-SG'});
  for(const [name,destination] of Object.entries(routes)){
   const key='Label.choice.'+name.slice('letter_'.length);
   if(destination!=='templates')assert.equal(label(key),l.templateName(actions[name][1],tag));
   const before=completed;
   await bindings.get(name)({completed(){completed++}});
   assert.equal(completed,before+1);assert.equal(opened.length,completed);
   assert.equal(opened[opened.length-1],destination);
   await new Promise(setImmediate); // browse() prepares a template after open() returns.
   const expected=destination==='templates'?names[0]:destination.slice(4);
   assert.equal(prepared.length,completed);assert.equal(prepared[completed-1],expected);
   assert.equal(element('kinds').value,expected);
   assert.equal(element('dailyRows').hidden,expected!=='户内整改日报');
  }
 }
 assert.deepEqual(errors,[]);assert.equal(documentCalls,0);assert.equal(shown,completed);
 assert.equal(JSON.stringify(saved),initial);
 const el={dataset:{laTemplate:'工作联系函'},textContent:''},custom={dataset:{laTemplate:'x-custom'},textContent:'Custom'};
 const root={querySelectorAll:k=>k==='[data-la-template]'?[el,custom]:[]};
 ui.updateLabels(root,'en-US');assert.equal(el.textContent,l.templateName('工作联系函','en-US'));
 ui.updateLabels(root,'zh-CN');assert.equal(el.textContent,'工作联系函');assert.equal(custom.textContent,'Custom');
 const name=rows.DisplayName['zh-CN'];
 delete db.messages['office.name'];assert.equal(l.text('en-US','office.name'),name);
 db.messages['menu.save'][3]=' ';assert.equal(l.text('en-US','menu.save'),db.messages['menu.save'][0]);
 assert.equal(JSON.stringify(docs.checked(saved)),layout);
 console.log(JSON.stringify({status:'PASS',mode:'commands.js, editing.js and templates.js catalogue with stubbed host, DOM and renderer',
  sha256,axes,registered:bindings.size,catalogue:names.length,preparedIds:prepared.length,templates:newIds,verifiedLanguages:tags,fallback:'fr-CA',
  routesPerLanguage:Object.keys(routes).length,completed,shown,documentCalls},null,2));
}
run().catch(err=>{console.error(err);process.exitCode=1});
