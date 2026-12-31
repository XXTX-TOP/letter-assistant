'use strict';
// Inspect only the actual selector and its pure normalisers. No document bodies.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync('src/document-center/view.js','utf8');
const utilities=code.slice(code.indexOf(' function fold('),code.indexOf(' function setOptions('));
const chooser=code.slice(code.indexOf('  let selectionCache;'),code.indexOf('  function formatOf('));
for (const fn of ['update(next)','destroy()']) {
 const block=code.slice(code.lastIndexOf('  function '+fn+' {')).split('\n  }')[0];
 assert.match(block,/selectionCache\s*=\s*undefined;/,fn+' must discard the previous snapshot');
}
assert.ok(utilities&&chooser);
let now=new Date(2026,11,16,14).getTime();
const day=86400000;
const rows=Array.from({length:14},(_,i)=>({id:i,title:'公函 '+i,project:'示范区',format:'docx',
 kind:i===1?'联络函':'记录',modified:now-(14-i)*5000,accessed:i<13?now-i*day:0,favorite:i===12||i===13}));
rows[1].title='ＭＥＭＯ 💡';rows[5].title='MEMO 续稿';
const counts={folds:0,dates:0};
const c=vm.createContext({
 state:{rows},words:{untitled:'未命名'},collator:new Intl.Collator('zh-CN',{numeric:true}),
 tab:'all',facets:new Map(),search:{value:''},sort:{value:'accessed'},
 Date:class extends Date{constructor(...a){super(...a);counts.dates++}static now(){return now}},
 counts
});
const base=vm.runInContext(utilities.replace('function fold(value) {','function fold(value) { counts.folds++;')+
 chooser+
 'const select=()=>selectedRows().rows.map(r=>r.id);({select,reset:()=>{selectionCache=undefined}})',c);
const read=(term,expected)=>{
 c.search.value=term;
 assert.deepEqual(Array.from(base.select()),expected);
};
c.facets.set('date',{value:'week'});
read('m',[1,5]);
const warmed={...counts};
read('me',[1,5]);read('MEMO 💡',[1]);
console.log('Two refinements after first lookup',{folds:counts.folds-warmed.folds,dateObjects:counts.dates-warmed.dates});
assert.equal(counts.folds-warmed.folds,2);
assert.equal(counts.dates-warmed.dates,4);
now+=2*day;
read('me',[1]);
now-=2*day;
c.facets.clear();c.tab='recent';
read('公函 12',[]);read('公函 13',[]);
c.tab='favorites';read('',[12,13]);
c.sort.value='modified';read('',[13,12]);
c.tab='all';read('联络函',[1]);read('ｄＯＣＸ',Array.from({length:14},(_,i)=>13-i));
c.facets.set('project',{value:'新项目'});read('m',[]);
rows[1].project='新项目';rows[1].title='修订稿';base.reset();read('m',[]);read('修订',[1]);
console.log('PASS recent membership before filtering, width variants, favorite sort, date and refreshed rows');
// Locale changes never mutate the IDs stored in the draft or the active filter.
c.facets.clear();
c.facets.set('kind',{value:'联络函'});
const localized=vm.runInContext('(labels)=>selectedRows(labels).rows.map(r=>r.id)',c);
const en=new Map([['联络函','Letter of contact']]),pt=new Map([['联络函','Carta de serviço']]);
c.search.value='letter of';
assert.deepEqual(Array.from(localized(en)),[1]);
assert.deepEqual(Array.from(localized(pt)),[]);
c.search.value='carta';
assert.deepEqual(Array.from(localized(pt)),[1]);
read('carta',[]);
c.search.value='联络函';
assert.deepEqual(Array.from(localized(pt)),[1]);
assert.equal(rows[1].kind,'联络函');
console.log('PASS localized names invalidate search terms while preserving canonical filters');
