// Fixed JavaScript bridge only: synthetic editor state, no real documents.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const source = fs.readFileSync('packaging/main.swift', 'utf8');
const within = source.slice(source.indexOf('private func offerShortcut'), source.indexOf('@objc private func installWordAddin'));
const match = within.match(/callAsyncJavaScript\("""\s*([\s\S]*?)\s*""", arguments/);
assert.ok(match, 'fixed handoff bridge exists');
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
const invoke = new AsyncFunction('kind','document','dispatchHub','letterGuide','projectDocs','projectUI','pending',match[1]);
const allowed = ['工作联系函','通知','请示','报告','函'];
const {items}=require('../src/catalog.js');
const templates=fs.readFileSync('packaging/NativeIntents.swift','utf8');
const gate='#if LETTER_APP_INTENTS_PREVIEW && canImport(AppIntents)';
assert.ok(templates.includes(gate) && templates.trimEnd().endsWith('#endif'));
const handoff=source.slice(source.lastIndexOf(gate,source.indexOf('private func offerShortcut')),source.indexOf('private func presentEditorWindow'));
assert.ok(handoff.startsWith(gate) && handoff.includes('#available(macOS 13.0, *)'));
assert.ok(handoff.includes('window != nil') && handoff.includes('window.attachedSheet == nil'));
assert.ok(handoff.includes('response == .alertSecondButtonReturn') && handoff.includes('["kind": template.rawValue]'));
assert.deepEqual([...templates.matchAll(/case (\w+) = "([^"]+)"/g)].map(m=>m.slice(1)),
 ['contact','notice','request','report','letter'].map((id,i)=>[id,allowed[i]]));
assert.deepEqual([...templates.matchAll(/AppShortcut\(intent: OpenLetterTemplateIntent\(template: \.(\w+)\)/g)].map(m=>m[1]),
 ['contact','notice','request','report','letter']);
assert.deepEqual([...templates.matchAll(/DisplayRepresentation\(title: "([^"]+)"/g)].map(m=>m[1]),allowed);
assert.deepEqual([...templates.matchAll(/shortTitle: "([^"]+)"/g)].map(m=>m[1]),
 ['工作联系函模板','通知模板','请示模板','报告模板','正式函件模板']);
assert.deepEqual(allowed.map(name=>items.get(name)?.layout),['letter','plain','red','report','letter']);
assert.equal(items.get('工作联系函').privateLetter,true);
assert.equal(items.get('函').privateLetter,false);
// Use the actual pre-switch save guard and choose prefix. Stop before loading
// a different draft. Any attempt to leave a refused draft fails the test.
const editor=fs.readFileSync('src/project-editor.js','utf8');
const guard=editor.slice(editor.indexOf(' function canSwitch()'),editor.indexOf('  let d=supplied,'));
assert.ok(guard.includes('function choose(')&&guard.includes('canSwitch()'));
function protectedEditor(project,busy){
 const calls=[];
 const choose=Function('items','calls','project','busy',`
  const window={},api={dispatch:{kind:'印发通知'}},kind=project?'报告':'工作联系函';
  const active=()=>project,revision=1,savedRevision=0;
  const ready=()=>!busy,flush=()=>{calls.push('flush');return false};
  const remember=()=>calls.push('remember'),confirm=()=>{calls.push('cancel');return false};
  ${guard}
   throw Error('would replace unsaved draft');
  }
  return choose;
 `)(items,calls,project,busy);
 return {choose,calls};
}
const make = (opts = {}) => {
 const called = [];
 const document = {readyState:'complete',body:{classList:{contains:()=>!!opts.reading}},
                   querySelector:()=>opts.modal?{}:null};
 const projectUI = opts.ui || { choose:(...args)=>{called.push(args); return !opts.refused;} };
 return {called,run:kind=>invoke(kind,document,{active:!!opts.dispatch},{active:!!opts.guide},
  {catalog:{items:opts.catalogMissing?new Set():items}},projectUI,false)};
};
(async()=>{
 for(const kind of allowed){
  const v=make();assert.equal(await v.run(kind),true);assert.deepEqual(v.called,[[kind]]);
 }
 for(const kind of ['项目合同','对外通知','项目请示','letter','通知 ','签发','https://example.invalid','',null]){
  const v=make();assert.equal(await v.run(kind),false);assert.deepEqual(v.called,[]);
 }
 for(const opts of [{reading:true},{dispatch:true},{guide:true},{modal:true},{catalogMissing:true}]){
  const v=make(opts);assert.equal(await v.run('通知'),false);assert.deepEqual(v.called,[]);
 }
 for(const project of [false,true])for(const busy of [false,true]){
  const ui=protectedEditor(project,busy);
  assert.equal(await make({ui}).run('通知'),false);
  assert.deepEqual(ui.calls,busy?[]:[project?'flush':'remember','cancel']);
 }
 const refused=make({refused:true});assert.equal(await refused.run('通知'),false);
 assert.deepEqual(refused.called,[['通知']]); // existing editor protection decides
 assert.ok(!match[1].includes('fresh(') && !match[1].includes('openDraft(') && !match[1].includes('exportWord('));
 console.log('PASS typed template handoff: five allowed, rejected unsafe/busy, preserved guard, no fresh/export/overwrite calls');
})().catch(err=>{console.error(err);process.exitCode=1;});
