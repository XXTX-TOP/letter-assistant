'use strict';
// One short synthetic letter. Count selector calls, not elapsed time or browser layout.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync(require.resolve('../src/preview.js'),'utf8');
const {defaults,esc,isHeading}=require('../src/letter.js'),textMarks=require('../src/marks.js');
const fields=Object.fromEntries(Object.entries(defaults()).map(([k,value])=>[k,{value}]));
let queries=0;
const entry=fields.entry={
 contains:n=>radios.includes(n),
 querySelector(selector){
  assert.equal(selector,'[name=level]:checked');queries++;
  return radios.find(n=>n.checked);
 }
};
const radio=value=>({name:'level',form:entry,value,checked:true});
const radios=[radio('普通'),{...radio('紧急'),checked:false}];
const source='合成稿\n核对。',start=source.indexOf('核');
const node={dataset:{offset:String(start)},childNodes:[{}],firstChild:{nodeType:3,data:'核对。'}};
const frame={},open='<div data-offset="'+start+'" class="para">';
const markup=s=>open+s+'</div>';
const frameMarkup=new Map([[frame,markup('核对。')]]),frameCursors=new Map([[frame,[node]]]);
Object.assign(fields,{body:{value:source,selectionEnd:source.length},embed:{checked:true},
 sync:{checked:true},sheets:{children:[frame]},measure:{getBoundingClientRect:()=>({height:35})}});
const ctx={northLayout:require('../src/layout.js'),previewSync:{read:field=>field.value},defaults,esc,isHeading,textMarks,frameMarkup,frameCursors,
 document:{body:{classList:{contains:()=>false}},getElementById:id=>fields[id],fonts:{status:'loaded'}},formatUI:{collect:d=>d},
 needsCaretFollow:()=>false,countPages:()=>{},usingOriginals:false};
function section(a,b){
 const i=js.indexOf(a),j=js.indexOf(b,i);
 assert.ok(i>=0&&j>i);return js.slice(i,j);
}
vm.runInNewContext([
 section('const $=', 'function createLivePreview'),
 section('function notify(', 'const model='),
 section('let heights=', 'function verifyLineEdit'),
 section('function patchParagraphText(', 'function measureParagraphs('),
 'syncMetrics();',
 section('function plainParagraphNode(', 'function needsCaretFollow'),
 section('function resumePoint(', 'function countPages('),
 `bodyPlan={plainKey:plainLetterKey(getDraft()),source:$("body").value,blockLayout:[],markEnd:0,
  lines:["合成稿","核对。"],pp:[[frameMarkup.get($("sheets").children[0])]],
  points:[{index:1,offset:4,searchAt:3,page:0,slot:0}],
  base:new Map([['class="para">核对。</div>',35]])};`
].join('\n'),ctx);
const initialKey=ctx.plainLetterKey(ctx.getDraft()),initial=queries;
for(const c of ['甲','乙','。']){
 fields.body.value=source.slice(0,-1)+c;
 ctx.render('body');
 assert.equal(node.firstChild.data,'核对'+c);
 assert.equal(frameMarkup.get(frame),markup('核对'+c));
}
const repeat=queries-initial;
radios[0].checked=false;radios[1].checked=true;
assert.equal(ctx.getDraft().level,'紧急');
assert.notEqual(ctx.plainLetterKey(ctx.getDraft()),initialKey);
// Detached radios may remain checked after a form rebuild.
radios.splice(0,2,radio('加急'));
assert.equal(ctx.getDraft().level,'加急');
console.log('terminal edits=3, repeated level queries='+repeat+', switch and replacement OK');
assert.equal(repeat,0);
