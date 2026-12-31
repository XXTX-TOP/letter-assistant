'use strict';
// node tests/smart-format/plan.cjs — synthetic paragraphs only, no host or network.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const file=require.resolve('../../src/smart-format/plan.js');
const {plan}=require(file);
const paragraph=(id,style)=>({id,kind:'paragraph',text:'  合成𠮷字\n保留空格  ',locked:false,...(style?{style}:{})});
const row=(id,role='body')=>({id,role,reason:'synthetic',uncertain:false});
const standard={font:'仿宋_GB2312',size:14,line:520,rule:'exact',indent:560,chars:'',align:'both',widow:true};
const profile={body:standard,title:{font:'宋体',size:20,bold:true,align:'center',keepNext:true}};
const blocks=[paragraph('t'),{...paragraph('p',{size:12,color:'AA0033',italic:true}),numbering:'01.',level:1}];
const rows=[row('p'),row('t','title')],ids=['p','t','p'];
const inputs=[blocks,rows,profile,ids],saved=JSON.stringify(inputs);
const result=plan(...inputs);
assert.deepEqual(result,{changes:[
 {id:'t',role:'title',before:null,after:profile.title},
 {id:'p',role:'body',before:blocks[1].style,after:{...blocks[1].style,...standard}}
],skipped:[]});
assert.equal(JSON.stringify(inputs),saved);
assert.notEqual(result.changes[0].after,profile.title);
assert.notEqual(result.changes[1].before,blocks[1].style);
const copy=JSON.parse(JSON.stringify(blocks));
function replace(which){
 for(const {id,...change} of result.changes){
  const block=copy.find(b=>b.id===id);
  if(change[which]===null)delete block.style;
  else block.style=change[which];
 }
}
replace('after');
assert.deepEqual(copy.map(({style,...rest})=>rest),blocks.map(({style,...rest})=>rest));
assert.deepEqual(plan(copy,rows,profile,new Set(ids)).skipped.map(s=>s.reason),['unchanged','unchanged']);
replace('before');
assert.deepEqual(copy,blocks);

// Use the actual host's portable style validator as a reference, without a DOM.
const review=fs.readFileSync(require.resolve('../../src/word-review.js'),'utf8');
const compatible=vm.runInNewContext(review+'\nwordReview.compatible');
assert.equal(compatible(result.changes[1].after),true);
const browser=vm.createContext({});
vm.runInContext(fs.readFileSync(file,'utf8'),browser);
assert.equal(JSON.stringify(browser.letterFormatPlan.plan(...inputs)),JSON.stringify(result));

const base=paragraph('p'),match=row('p');
function refused(reason,b=base,r=match,p=profile){
 assert.deepEqual(plan([b],[r],p,['p']),{changes:[],skipped:[{id:'p',reason}]});
}
for(const selected of [undefined,null,[],true,'p'])assert.equal(plan(blocks,rows,profile,selected).changes.length,0);
assert.equal(plan(blocks,rows,null,ids).changes.length,0);
assert.deepEqual(plan(blocks,rows,profile,['t']).skipped,[{id:'p',reason:'not-selected'}]);
for(const kind of ['image','table','protected'])refused('protected',{...base,kind});
for(const role of ['protected','constructor','unknown'])refused('protected',base,row('p',role));
for(const locked of [true,undefined,0])refused('locked',{...base,locked});
for(const uncertain of [true,undefined,0])refused('uncertain',base,{...match,uncertain});
refused('blank',{...base,text:'　\n\t'});
refused('blank',base,row('p','blank'));
refused('unmatched',base,row('other'));
refused('no-style',base,row('p','signer'));
refused('level-conflict',{...base,level:1},{...match,level:2});
assert.equal(plan([base,base],[match],profile,ids).changes.length,0);
assert.equal(plan([base],[match,match],profile,ids).skipped[0].reason,'duplicate-id');
refused('unsafe-original',{...base,style:{marks:[]}});
refused('indent-conflict',paragraph('p',{chars:'200'}),match,{body:{indent:0}});
refused('invalid-line',paragraph('p',standard),match,{body:{size:30}});
for(const patch of [
 {font:'url(abc)'},{font:'file:///tmp/x'},{font:'X; color:red'},{font:'A,B'},
 {css:'display:none'},{text:'覆盖'},{numbering:'2.'},{align:'left;'}, {color:'#fff'},
 {before:Infinity},{line:-1},{indent:2881},{size:'12'},{size:NaN},{bold:1},{widow:null},
 {get font(){throw Error('getter invoked')}},JSON.parse('{"__proto__":{"unsafe":true}}')
])refused('unsafe-style',base,match,{body:patch});
for(const role of ['recipient','heading','signer','date','attachment','tableCaption','figureCaption','abstract','keywords','references']){
 const out=plan([base],[row('p',role)],{[role]:{keepLines:true}},ids);
 assert.deepEqual(out.changes,[{id:'p',role,before:null,after:{keepLines:true}}]);
}
assert.equal(JSON.stringify(inputs),saved);
console.log('PASS: synthetic style plan, undo, selection and protection, unsafe inputs, host units, browser/CommonJS parity');
