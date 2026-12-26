// Execute the exact Swift bridge text with synthetic active elements only.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../packaging/NativeAI.swift'),'utf8');
const match=source.match(/static let selectionScript = """\s*([\s\S]*?)\s*"""/);
assert.ok(match);
const run=new Function('document',match[1]);
function el(overrides={}) {
  return {id:'body',value:'测试正文',selectionStart:0,selectionEnd:0,disabled:false,readOnly:false,
    matches:()=>true,closest:()=>null,getClientRects:()=>[1],...overrides};
}
assert.deepEqual(run({activeElement:el()}),{field:'body',text:'测试正文'});
assert.deepEqual(run({activeElement:el({id:'docTitle',value:'测试标题',selectionStart:1,selectionEnd:3})}),{field:'docTitle',text:'试标'});
assert.deepEqual(run({activeElement:el({value:'文'.repeat(800)})}),{field:'body',text:'文'.repeat(800)});
assert.deepEqual(run({activeElement:el({value:'😀'.repeat(401)})}),{field:'body',tooLong:true});
assert.deepEqual(run({activeElement:el({value:'文'.repeat(801),selectionStart:0,selectionEnd:801})}),{field:'body',tooLong:true});
assert.deepEqual(run({activeElement:el({value:'文'.repeat(801),selectionStart:0,selectionEnd:1})}),{field:'body',text:'文'});
for (const activeElement of [null,el({id:'password'}),el({disabled:true}),el({readOnly:true}),el({closest:()=>1}),el({getClientRects:()=>[]}),el({value:''}),el({selectionStart:2,selectionEnd:1})]) {
  assert.equal(run({activeElement}),null);
}
console.log('PASS bounded active field and selection bridge; no hidden or oversized content');
