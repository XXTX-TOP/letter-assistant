'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {inspectPane}=require('./pane');

function sample() {
  const row=(text,props)=>({...props,length:text.length,text});
  const heading='关于交接资料的函',signature='示例服务中心\v2026年12月16日';
  const report={format:'letter-layout/v1',source:'Office.js',engine:'Microsoft Word',scope:'body',
    pagination:'physical-pages',includesText:true,pageCount:2,available:{pages:true},
    paragraphs:[row(heading,{role:'title',index:0,pages:[1]}),
      row(signature,{role:'signature',index:1,pages:[2]})],
    pages:[row(heading,{number:1}),row('正文\r'+signature+'\r',{number:2})],
    signatures:[{first:2,last:2,pages:[2],state:'together'}]};
  return report;
}

test('hidden reports never read a string or reference',()=>{
  const r=sample();r.includesText=false;
  const fail=()=>{throw Error('unexpected text access');};
  for (const row of [...r.pages,...r.paragraphs]) Object.defineProperty(row,'text',{get:fail});
  const result=inspectPane(r,{get reference(){return fail();}});
  assert.equal(result.fields,'unverified');
  assert.equal(result.signatureBasis,'reported-only');
  assert.equal(result.reportedSignature,'together');
  assert.equal(result.signature,'unverified');
  assert.equal(result.hostVerified,false);
  assert.deepEqual(result.issues.map(i=>i.code),['pane.redacted']);
});
test('page text drift and hand breaks within a date invalidate the sign-off claim',()=>{
  const r=sample();
  const read=()=>inspectPane(r,{simulated:true});
  assert.equal(read().signature,'together');
  r.pages[1].text=r.pages[1].text.replace('12月16日','12月\v16日');
  r.pages[1].length++;
  assert.equal(read().signature,'unverified');
  r.pages[1].text='不同文件';r.pages[1].length=4;
  assert.equal(read().pageCount,2);
  assert.equal(read().signature,'unverified');
  assert.doesNotMatch(JSON.stringify(read()),/不同文件|示例服务中心/u);
});
test('ambiguous blocks, conflicting states and discontinuous physical pages stay unverified',()=>{
  const r=sample();
  const read=()=>inspectPane(r);
  r.signatures.push({...r.signatures[0]});
  assert.equal(read().signature,'unverified');
  r.signatures.pop();
  r.signatures[0].state='isolated';
  assert.equal(read().signature,'unverified');
  r.pages[1].text=r.paragraphs[1].text;
  r.pages[1].length=r.pages[1].text.length;
  assert.equal(read().signature,'isolated');
  r.signatures[0].state='unverified';
  assert.equal(read().signature,'unverified');
  r.pages[1].number=3;
  assert.equal(read().pageCount,null);
});
test('signature must match entire lines, not the end of another company name or a prefix',()=>{
  const r=sample(), label=r.paragraphs[1].text;
  const record=text=>{
    r.pages[1].text=text;
    r.pages[1].length=text.length;
    return inspectPane(r).signature;
  };
  assert.equal(record('正文\r其他单位'+label+'\r'),'unverified');
  assert.equal(record('正文\r'+label+'待签\r'),'unverified');
  assert.equal(record('正文\r'+label+'\r'+label+'\r'),'unverified');
  assert.equal(record('正文\r　'+label+'\r'),'together');
});
test('a declared span must actually use both boundary pages',()=>{
  const r=sample(), [unit,date]=r.paragraphs[1].text.split('\v');
  const p=(number,text)=>({number,text,length:text.length});
  r.pageCount=3;
  r.signatures[0].state='split';
  r.signatures[0].pages=[1,2,3];
  r.paragraphs[1].pages=[1,2,3];
  const read=(a,b,c)=>{
    r.pages=[p(1,a),p(2,b),p(3,c)];
    return inspectPane(r).signature;
  };
  assert.equal(read('正文',unit,date),'unverified');
  assert.equal(read(unit,date,'附图'),'unverified');
  assert.equal(read(unit,'',date),'unverified');
  r.paragraphs[1].text=unit+'\v分部\v'+date;
  r.paragraphs[1].length=r.paragraphs[1].text.length;
  assert.equal(read('正文\r'+unit,'分部',date),'split');
});
test('a simulated split needs both fragments and matching page ranges',()=>{
  const r=sample(), [unit,date]=r.paragraphs[1].text.split('\v');
  r.signatures[0].state='split';
  r.signatures[0].pages=[1,2];r.paragraphs[1].pages=[1,2];
  r.pages[0].text+='\r'+unit;r.pages[1].text=date;
  for (const p of r.pages) p.length=p.text.length;
  assert.equal(inspectPane(r).signature,'split');
  r.signatures[0].pages=[2];
  assert.equal(inspectPane(r).signature,'unverified');
  r.available.pages=false;
  assert.equal(inspectPane(r).pageCount,null);
});
