// node tests/reading/styles-grid.cjs — same isolated controls as styles-latin.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const harness=fs.readFileSync(path.join(__dirname,'styles.cjs'),'utf8');
const entry=harness.indexOf('async function check()');
if(entry<0)throw Error('Missing styles fixture');
const {boot,document,table,get,click,set,raw,assert,exported}=vm.compileFunction(
 harness.slice(0,entry)+'\nreturn {boot,document,table,get,click,set,raw,assert,exported:()=>output.blob};',
 ['require','__dirname'])(require,__dirname);
const find=cls=>[...document.body.all()].find(el=>el.className===cls);
const enable=on=>{get('grid').checked=on;get('grid').onchange()};
async function test(){
 const ctx=boot(),ui=ctx.letterStyles;
 const legacy={format:'letter-styles/1',name:'合成版式',base:'office',
  profile:{body:raw(ctx.letterSmartFormat.profile('office').body)},latin:{body:'Arial'}};
 const original=raw(legacy);
 ui.open(legacy);click('select');
 const old=raw(ui.current());
 assert(!Object.hasOwn(old,'grid'));assert.deepEqual(old.latin,legacy.latin);
 const both={...old,grid:{rows:22,columns:28}};
 ui.open(both);
 const guides=()=>find('ls-guides')?.style.backgroundImage||'';
 assert.equal(get('grid').checked,true);assert.equal(+get('rows').value,22);
 assert.equal(+get('columns').value,28);
 assert.match(guides(),/to bottom/);assert.match(guides(),/to right/);
 assert.equal(find('ls-guides').parentNode.className,'ls-area');
 assert.equal(find('ls-active').children.find(el=>el.lang==='en').style.fontFamily,'"Arial",sans-serif');
 set('columns','');assert.doesNotMatch(guides(),/to right/);
 set('rows',23);await click('export');
 const file=exported(),lines=JSON.parse(await file.text());
 assert.deepEqual(lines,{...old,grid:{rows:23,columns:null}});
 click('close');assert.deepEqual(raw(ui.current()),old);
 ui.open();assert.equal(get('grid').checked,false);
 const input=[...document.body.all()].find(el=>el.type==='file');
 input.files=[file];await input.onchange();
 assert.equal(get('grid').checked,true);assert.equal(get('columns').value,'');
 input.files=[new Blob([JSON.stringify({...old,grid:{rows:22,columns:0}})])];
 await input.onchange();assert.equal(+get('rows').value,23);assert.equal(get('columns').value,'');
 assert.deepEqual(raw(ui.current()),old);
 set('rows',22);set('columns',28);click('save');click('select');
 assert.deepEqual(raw(ui.current()),both);
 const restored=boot().letterStyles;
 assert.deepEqual(raw(restored.current()),both);
 restored.open();set('rows','10.5');click('select');
 assert(get('close'));assert(!find('ls-guides'));
 set('rows','22');set('columns','0');click('select');assert(get('close'));
 set('columns',28);set('l',155);click('select');assert(get('close'));
 set('l',25.4);assert(find('ls-guides'));
 enable(false);assert(!find('ls-guides'));await click('export');
 assert.deepEqual(JSON.parse(await exported().text()),old);click('select');
 assert.deepEqual(raw(restored.current()),old);
 assert.equal(JSON.parse(table.get('letter.style.rules.v1:'+old.name)).grid.columns,28);
 assert.deepEqual(legacy,original);
 const bad=[null,[],{rows:22},{rows:'22',columns:null},{rows:9,columns:null},
  {rows:81,columns:null},{rows:22,columns:9},{rows:10,columns:101},
  {rows:22,columns:28.1},{rows:20,columns:false},{rows:22,columns:28,extra:'x'}];
 for(const grid of bad)assert.throws(()=>restored.open({...old,grid}));
 const narrow={...old.layout,l:old.layout.w-old.layout.r-1440};
 const short={...old.layout,t:old.layout.h-old.layout.b-1440};
 assert.throws(()=>restored.open({...both,layout:narrow}));
 assert.throws(()=>restored.open({...lines,layout:short}));
 const small={...old,layout:{...old.layout,l:0,r:0},profile:{body:{...old.profile.body,size:5,line:100,indent:0}}};
 restored.open({...small,grid:{rows:80,columns:100}});click('select');
 assert.deepEqual(raw(restored.current().grid),{rows:80,columns:100});
 restored.open({...old,grid:{rows:10,columns:10}});click('select');
 assert.deepEqual(raw(restored.current().grid),{rows:10,columns:10});
 assert.equal(document.body.children.length,0);
 console.log('PASS synthetic grid: optional/rows/columns, preview, bounds, geometry, cancel, save/reload, JSON and Latin isolation');
}
test().catch(e=>{console.error(e);process.exitCode=1});
