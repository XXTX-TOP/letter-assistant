// Real preferences and diagnostics with an in-memory document. No user data or host access.
'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const source=file=>fs.readFileSync(file,'utf8');
const secret='NEVER-RECORD-THIS-CONTENT';
const fail=()=>{throw Error(secret)},noop=()=>{},store=new Map();
let clock=0,full=false,onChange;
const element={addEventListener:noop,setAttribute:noop};
const ctx=vm.createContext({
 document:{addEventListener:noop,dispatchEvent:noop,getElementById:()=>element},location:{protocol:'file:'},
 localStorage:{getItem:key=>store.get(key)??null,setItem(k,v){if(full)fail();store.set(k,v)}},
 navigator:{},setTimeout:()=>1,clearTimeout:noop,performance:{now:()=>++clock},addEventListener:noop,
 CustomEvent:class{},letterLocale:{normalize:x=>x,regionIds:['CN','US'],resolve:x=>x,text:(_,key)=>key,languageName:x=>x},
 letterLocaleUI:{mount(_,opts){onChange=opts.onChange;return {setUI:()=>true}}},letterLocaleCoverage:{},
 letterLocaleDocument:{},letterLocaleResources:{},bindLocaleChrome:()=>({apply:noop,start:noop})
});
vm.runInContext('globalThis.window=globalThis.top=globalThis',ctx);
for(const file of ['packaging/personal-options.js','src/diagnostics.js','src/app-locale/app.js']){
 vm.runInContext(source(file),ctx,{filename:file});
}
const journal=ctx.letterLog;
assert.equal(onChange,undefined);
assert.equal(ctx.letterAppLocale.setUI('en-US'),true);
assert.equal(typeof onChange,'function');
journal.configure(1);
const state={uiSetting:'en-US',ui:'en-US',document:'pt-MO',region:'US',paperSetting:'auto',title:secret};
const recent=()=>Array.from(journal.report().events,e=>e.code).filter(x=>/^(UI_LANGUAGE|PREVIEW_PREF|REGION_BUILD)_/.test(x));
function pair(key,result) {
 assert.deepEqual(recent().slice(-2),[key+'_BEGIN',key+'_'+result]);
 assert(!JSON.stringify(journal.report()).includes(secret));
}
onChange(state);pair('UI_LANGUAGE','OK');
// Loading the dictionary after the first activity must not lose or rename
// that activity, accept invented action codes, or let a caller edit labels.
const published=journal.rules;
assert.equal(journal.report().dictionary,published);
assert.equal(journal.rules,published);
assert(Object.isFrozen(published)&&Object.values(published).every(Object.isFrozen));
assert.equal(journal.add('UI_LANGUAGE_FAIL'),0);
assert.equal(journal.add('UNKNOWN_FAIL'),0);
assert.equal(journal.operation('UNKNOWN','web','write')==null,true);
assert.equal(published.UI_LANGUAGE_FAIL[2],'WARN');
assert.equal(published.UI_LANGUAGE_BEGIN[2],'DEBUG');
assert(!store.get('letter.assistant.languages.v1').includes(secret));
assert(ctx.letterPersonal.apply('explore',false));pair('PREVIEW_PREF','OK');
full=true;
onChange(state);pair('UI_LANGUAGE','FAIL');
assert(!ctx.letterPersonal.apply('restore',false));pair('PREVIEW_PREF','FAIL');
full=false;
assert(ctx.letterPersonal.apply('log',false));
const count=recent().length;
onChange(state);
assert(ctx.letterPersonal.apply('restore',false));
assert.equal(recent().length,count);
assert(ctx.letterPersonal.apply('log',true));
assert.equal(recent().length,count);
assert(!journal.report().events.some(e=>/PREVIEW_PREF/.test(e.code)&&e.values.name));
journal.configure(1);
for(const file of ['src/locale/editor.js','src/hk-correspondence/editor.js',
 ...['en-GB','en-US','en-SG'].map(x=>'src/regions/'+x+'/editor.js'),'src/regions/zh-TW/ui.js']){
 const text=source(file);
 const call="globalThis.letterLog?.operation?.('REGION_BUILD','web','pack')";
 const start=text.indexOf(call);
 assert(start>-1&&start===text.lastIndexOf(call),file);
 const block=text.slice(start,start+1100);
 assert(/await (?:docs\.docx|writeWord|writer|modelAPI\.docx|api\.docx|tw\.docx)[\s\S]*?log\?\.ok\(\)/.test(block),file);
 assert(/catch\s*\(\w+\)\s*\{\s*log\?\.fail\(\)/.test(block),file);
}
// Use the actual HK document adapter and a stub writer to check the boundary.
// Translate fixed labels, never the evidence identifiers or filter values.
const catalog=JSON.parse(source('src/app-locale/journal.json'));
const entries=Object.entries(catalog),sources=new Set(entries.map(([,row])=>row[0]));
assert.equal(sources.size,entries.length);
const holes=value=>value.match(/\{[a-z]+\}/gi)?.sort()||[];
for(const [key,row] of entries){
 assert(key.startsWith('journal.')&&row.length===5);
 for(const text of row){
  assert(typeof text==='string'&&text.trim().length&&!/[<>]/u.test(text));
  assert.deepEqual(holes(text),holes(row[0]),key);
 }
}
const cp=Object.entries(journal.rules).filter(([code])=>code.startsWith('CP_')).map(([,rule])=>rule[3]);
for(const label of [...journal.modes,...journal.modules,...Object.values(journal.axes).flat(),...cp]){
 assert(sources.has(label),'Missing fixed diagnostic label: '+label);
}
console.log('PASS',entries.length,'fixed labels, all diagnostic dimensions and',cp.length,'completion phases');
// A rejected Word assembly must be reported, without logging the exception.
const hk=source('src/hk-correspondence/editor.js');
const word=hk.slice(hk.indexOf("action('word',"),hk.indexOf('\n});',hk.indexOf("action('word',"))+4);
let build;
Object.assign(ctx,{action:(_,fn)=>{build=fn},ready:()=>({title:secret}),asset:secret,writeWord:async()=>secret,download:noop});
vm.runInContext(word,ctx);
(async()=>{
 await build();pair('REGION_BUILD','OK');
 ctx.writeWord=fail;
 await assert.rejects(build(),/NEVER-RECORD/);pair('REGION_BUILD','FAIL');
 assert(!JSON.stringify(journal.report()).includes(secret));
 console.log('PASS settings, quota, log opt-out, six optional writer bindings and synthetic HK build results');
})().catch(e=>{console.error(e);process.exitCode=1});
