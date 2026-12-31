// node tests/reading/styles-footer.cjs — same isolated controls as styles-latin.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const harness=fs.readFileSync(path.join(__dirname,'styles.cjs'),'utf8');
const entry=harness.indexOf('async function check()');
if(entry<0)throw Error('Missing styles fixture');
const {boot,document,table,get,click,set,raw,assert,exported}=vm.compileFunction(
 harness.slice(0,entry)+'\nreturn {boot,document,table,get,click,set,raw,assert,exported:()=>output.blob};',
 ['require','__dirname'])(require,__dirname);
const find=cls=>[...document.body.all()].find(el=>el.className===cls);
const toggle=on=>{get('footer').checked=on;get('footer').onchange()};
async function test(){
 const ctx=boot(),ui=ctx.letterStyles;
 const original={format:'letter-styles/1',name:'合成规则',base:'office',
  profile:{body:raw(ctx.letterSmartFormat.profile('office').body)},latin:{body:'Arial'},grid:{rows:22,columns:28}};
 ui.open(original);click('select');
 const old=raw(ui.current()),defaults={position:'center',font:'宋体',size:12,style:'number'};
 assert(!Object.hasOwn(old,'footer'));
 const rule={...old,footer:{...defaults,position:'outside',style:'of',size:12.5}};
 const snapshot=raw(rule);
 ui.open(rule);
 const samples=()=>find('ls-footer-preview').children.slice(1).map(row=>row.children[1]);
 const sides=()=>samples().map(el=>el.style.textAlign);
 assert.equal(get('footer').checked,true);
 assert.deepEqual(sides(),['right','left']);
 assert.deepEqual(samples().map(el=>el.textContent),['第 1 页 共 8 页','第 2 页 共 8 页']);
 assert.equal(samples()[0].style.fontSize,'12.5pt');
 set('footerPosition','inside');assert.deepEqual(sides(),['left','right']);
 set('footerStyle','dash');assert.equal(samples()[1].textContent,'— 2 —');
 set('footerFont','楷体');assert.match(samples()[1].style.fontFamily,/楷体/);
 click('close');assert.deepEqual(raw(ui.current()),old);assert.deepEqual(rule,snapshot);
 ui.open();assert(!get('footer').checked);assert(find('ls-footer-preview').hidden);
 toggle(true);assert.deepEqual(sides(),['center','center']);assert.equal(samples()[0].textContent,'1');
 await click('export');assert.deepEqual(JSON.parse(await exported().text()),{...old,footer:defaults});
 for(const side of ['left','right']){
  set('footerPosition',side);assert.deepEqual(sides(),[side,side]);
 }
 set('footerSize','8');click('save');click('select');
 const saved=raw(ui.current());
 assert.deepEqual(saved,{...old,footer:{...defaults,position:'right',size:8}});
 const restored=boot().letterStyles;
 assert.deepEqual(raw(restored.current()),saved);
 restored.open();click('copy');set('footerSize','24');set('footerStyle','of');click('save');
 await click('export');const file=exported(),copy=JSON.parse(await file.text());
 assert.notEqual(copy.name,saved.name);assert.equal(copy.footer.size,24);
 assert.deepEqual(JSON.parse(table.get('letter.style.rules.v1:'+saved.name)),saved);
 toggle(false);assert(find('ls-footer-preview').hidden);assert(get('footerSize').disabled);
 await click('export');assert.deepEqual(JSON.parse(await exported().text()),{...old,name:copy.name});
 const input=[...document.body.all()].find(el=>el.type==='file');
 input.files=[file];await input.onchange();assert(get('footer').checked);
 input.files=[new Blob([JSON.stringify({...copy,footer:{...defaults,size:12.2}})])];
 await input.onchange();assert.equal(+get('footerSize').value,24);
 click('select');assert.deepEqual(raw(restored.current()),copy);
 restored.open();set('footerSize','12.25');click('select');assert(get('close'));
 assert(find('ls-footer-preview').hidden);
 toggle(false);click('select');assert.deepEqual(raw(restored.current()),{...old,name:copy.name});
 for(const footer of [null,false,[],{},...[
  {position:'top'},{style:'total'},{font:'Arial'},{size:'12'},{size:7.5},{size:24.5},
  {size:12.25},{size:NaN},{text:'不应保存'}].map(v=>({...defaults,...v}))])
  assert.throws(()=>restored.open({...old,footer}));
 assert.equal(document.body.children.length,0);
 console.log('PASS synthetic footer: legacy, 5 positions, 3 formats, font and half-points, copy, save/reload, import/export, cancel, disable, invalid data, grid and Latin');
}
test().catch(e=>{console.error(e);process.exitCode=1});
