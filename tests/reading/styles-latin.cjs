// node tests/reading/styles-latin.cjs — one in-memory rule round trip.
// Share the existing synthetic DOM and storage without running its other tests.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const harness=fs.readFileSync(path.join(__dirname,'styles.cjs'),'utf8');
const entry=harness.indexOf('async function check()');
if(entry<0)throw Error('Missing styles fixture');
const fixtures=vm.compileFunction(harness.slice(0,entry)+
 '\nreturn {boot,src,document,table,get,click,set,raw,assert,exported:()=>output.blob};',
 ['require','__dirname'])(require,__dirname);
const {boot,src,document,table,get,click,set,raw,assert,exported}=fixtures;
const faces=['Times New Roman','Arial','Calibri','Cambria','Georgia','Helvetica','Courier New','Aptos'];
async function check(){
 const ctx=boot(),ui=ctx.letterStyles;
 const producer=src('reading/profiles');
 const factory=vm.runInContext(producer.slice(0,producer.indexOf(' async function deliver('))+
  'return {sample,output,panelRule};})();',ctx);
 const entry=factory.sample('paper'),marker='SYNTHETIC-NOT-A-FONT';
 entry.rows={body:{...entry.rows.body,latin:' Times New Roman '},heading1:{...entry.rows.heading1,latin:'Arial'},
  title:{...entry.rows.title,latin:marker},part:{...entry.rows.body,latin:'Georgia'},heading3:{latin:'Helvetica'}};
 const payload=raw(factory.output(entry)),before=raw(payload);
 const panel=raw(factory.panelRule(entry,payload.styles));
 const expected={body:'Times New Roman',heading1:'Arial'};
 ui.open(payload);click('select');
 assert.deepEqual(raw(ui.current()).latin,expected);
 ui.open(panel,payload.rows);
 assert.deepEqual(get('latin').children.map(o=>o.value),['',...faces]);
 const active=()=>[...document.body.all()].find(el=>el.className==='ls-active');
 assert.equal(active().style.fontFamily,'"'+panel.profile.body.font+'",serif');
 assert.equal(active().children.find(x=>x.lang==='en').style.fontFamily,'"Times New Roman",serif');
 set('role','heading1');assert.equal(get('latin').value,'Arial');
 set('latin','Courier New');set('role','body');assert.equal(get('latin').value,faces[0]);
 set('name','中西文试排');click('save');await click('export');click('select');
 const snapshot=raw(ui.current());
 assert.deepEqual(snapshot.latin,{body:faces[0],heading1:'Courier New'});
 assert.deepEqual(JSON.parse(await exported().text()),snapshot);
 assert.deepEqual(payload,before);assert.deepEqual(snapshot.profile,payload.styles);
 assert.deepEqual(raw(ctx.letterSmartFormat.profile('saved',snapshot)),payload.styles);
 const doc={blocks:[{id:'a',kind:'paragraph',text:marker,locked:false}],
  prediction:{kind:'academic',rows:[{id:'a',role:'body',uncertain:false}]}};
 const plan=ctx.letterSmartFormat.plan(doc,'saved',snapshot,new Map());
 assert.deepEqual(raw(plan.changes[0].after),payload.styles.body);
 assert(!JSON.stringify([...table]).includes(marker));
 const restarted=boot().letterStyles;
 assert.deepEqual(raw(restarted.current()),snapshot);
 const detached=restarted.current();detached.latin.body='Cambria';
 restarted.open();assert.equal(get('latin').value,faces[0]);click('only');await click('export');
 const one=exported();assert.deepEqual(JSON.parse(await one.text()).latin,{body:faces[0]});
 click('clearLatin');assert.equal(get('latin').value,'');click('close');
 assert.deepEqual(raw(restarted.current()),snapshot);
 restarted.open(panel);assert.equal(get('latin').value,'');
 const file=[...document.body.all()].find(x=>x.type==='file');
 file.files=[one];await file.onchange();assert.equal(get('latin').value,faces[0]);
 click('clearLatin');click('select');
 assert(!Object.hasOwn(restarted.current(),'latin'));
 assert.deepEqual(raw(restarted.current().profile),{body:panel.profile.body});
 restarted.open(panel);click('select');assert(!Object.hasOwn(restarted.current(),'latin'));
 restarted.open({...panel,latin:{}},payload.rows);click('select');
 assert(!Object.hasOwn(restarted.current(),'latin'));
 restarted.open({...panel,latin:{body:'Aptos',heading5:'Georgia'}});click('select');
 assert.deepEqual(raw(restarted.current().latin),{body:'Aptos'});
 assert.throws(()=>restarted.open({...panel,latin:{body:'url(x)'}}));
 assert.throws(()=>restarted.open({...panel,latin:{part:'Arial'}}));
 assert.throws(()=>restarted.open({...panel,profile:{body:{...panel.profile.body,latin:'Arial'}}}));
 assert.throws(()=>restarted.open({...panel,latin:JSON.parse('{"__proto__":"Arial"}')}));
 assert.equal(document.body.children.length,0);
 console.log('PASS Latin panel: library and handoff, 8 choices, mixed preview, scope, clear, cancel, JSON, restart, legacy rules and rejection');
}
check().catch(e=>{console.error(e);process.exitCode=1});
