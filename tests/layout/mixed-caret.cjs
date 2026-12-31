// Isolated geometry-free regression: the visual caret needs the third text node.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require.resolve('../../src/preview.js'),'utf8');
const fn=source.slice(source.indexOf('function followInput('),source.indexOf('let previewGutter='));
assert(fn.startsWith('function followInput('));
const content=['开头','重点','结尾'];
const nodes=content.map(data=>({nodeType:3,data,length:data.length}));
const marked={nodeType:1,firstChild:nodes[1],childNodes:[nodes[1]]};
const block={dataset:{offset:'20'},firstChild:nodes[0],childNodes:[nodes[0],marked,nodes[2]]};
const box={top:0,bottom:500,left:0,right:500,width:500,height:500};
const frame={},fields={follow:{checked:true},desk:{getBoundingClientRect:()=>box},
 sheets:{childElementCount:1,children:[frame]},docBody:{selectionEnd:25}};
let actual;
const ctx={innerWidth:1200,bodyPlan:null,$:id=>fields[id],Node:{TEXT_NODE:3},NodeFilter:{SHOW_TEXT:4},
 frameCursors:new WeakMap([[frame,[block]]]),document:{
  createTreeWalker(){let i=0;return {nextNode:()=>nodes[i++]||null}},
  createRange(){return {setStart(node,offset){actual=[node.data,offset]},collapse(){},
    getBoundingClientRect:()=>({...box,top:100,bottom:120,height:20})}}
 }};
vm.runInNewContext(fn+'\nfollowInput("docBody");',ctx);
console.log(JSON.stringify({input:content,offset:20,caret:25,expected:['结尾',1],actual}));
assert.deepEqual(actual,['结尾',1]);

// Same Range anchor after a full frame lookup or a direct edited-block update.
// The DOM walker below visits nested text in document order, including empties.
const follow=vm.runInNewContext(fn+'\nfollowInput',ctx);
let walks=0;
ctx.document.createTreeWalker=root=>{
 walks++;
 const leaves=[];
 function visit(n){
  if(n.nodeType===3)leaves.push(n);
  else n.childNodes.forEach(visit);
 }
 visit(root);
 let i=0;return {nextNode:()=>leaves[i++]||null};
};
function check(caret,expected){
 for(const target of ['body','docBody']){
  actual=undefined;
  fields[target]={selectionEnd:caret};
  follow(target);
  assert.deepEqual(actual,expected,'cold '+target+' '+caret);
  actual=undefined;
  fields[target].selectionEnd=20;
  follow(target,block,caret);
  assert.deepEqual(actual,expected,'incremental '+target+' '+caret);
 }
}
check(20,['开头',0]);
check(22,['开头',2]);
assert.equal(walks,0);
check(23,['重点',1]);
check(24,['重点',2]);
check(25,['结尾',1]);
check(26,['结尾',2]);
check(99,['结尾',2]);
function leaf(data){return {nodeType:3,data,length:data.length}}
function setChildren(...children){
 block.childNodes=children;
 block.firstChild=children[0];
}
setChildren(leaf(''),leaf('𠮷'),leaf(''),{nodeType:1,childNodes:[leaf('á'),leaf('🙂')]},leaf('尾'),leaf(''));
check(20,['𠮷',0]);
check(22,['𠮷',2]);
check(24,['á',2]);
check(26,['🙂',2]);
check(27,['尾',1]);
check(80,['尾',1]);
setChildren(marked,leaf('后'));
check(23,['后',1]);
setChildren(leaf(''),{nodeType:1,childNodes:[]});
check(20,undefined);
setChildren();
check(20,undefined);
setChildren(leaf('普通段落'));
const priorWalks=walks;
check(99,['普通段落',4]);
assert.equal(walks,priorWalks);
console.log('PASS mixed caret, empty nodes, UTF-16 and cold vs incremental positioning');

// Compact model of a letter with a split paragraph and two attachment-only
// pages. A checkpoint refers to the page BEFORE its paragraph is placed.
function fragment(offset,data){
 const text=leaf(data);
 return {dataset:{offset:String(offset)},firstChild:text,childNodes:[text]};
}
const frames=[[fragment(1,'甲')],[fragment(3,'乙')],[fragment(5,'丙𠮷')],[fragment(8,'丁')],
 [fragment(10,'戊')],[fragment(12,'己')],[],[]];
fields.sheets={children:frames,childElementCount:frames.length,querySelector:()=>frames[0][0]};
const plan={pp:frames,points:[{offset:5,page:1},{offset:10,page:3},{offset:12,page:4}]};
let visits=0;
ctx.frameCursors={get(frame){visits++;return frame}};
function locate(caret,expected,target='body',edited=null){
 visits=0;actual=undefined;
 fields[target].selectionEnd=caret;
 follow(target,edited);
 assert.deepEqual(actual,expected,target+' at '+caret);
 return visits;
}
const untracked=locate(1,['甲',0]);
ctx.bodyPlan=plan;
const first=locate(1,['甲',0]),boundary=locate(5,['丙𠮷',0]),middle=locate(8,['丁',0]);
assert.equal(locate(8,['丁',0],'body',frames[3][0]),0);
locate(0,['甲',0]); // Leading whitespace.
locate(9,['丁',1]); // Before the next paragraph.
locate(10,['戊',0]);
locate(12,['己',0]);
locate(98,['己',1]); // A stale selection still clamps to the last fragment.
// Insertion before the checkpoint shifts the same plan in place. Follow
// the displayed frame offsets, even if the numeric caret has not moved.
frames[0][0]=fragment(1,'甲一');
for(const [node] of frames.slice(1))if(node)node.dataset.offset=String(Number(node.dataset.offset)+1);
for(const p of plan.points)p.offset++;
locate(5,['乙',1]);
locate(6,['丙𠮷',0]);
locate(9,['丁',0]);
// A plan belonging to another template or page count must never bound
// this lookup. The unrelated checkpoint would hide the final paragraph.
ctx.bodyPlan={pp:frames,points:[{offset:20,page:0}]};
locate(13,['己',0],'docBody');
ctx.bodyPlan.pp=frames.slice(1);
locate(13,['己',0]);
ctx.bodyPlan={pp:frames,points:[]};
locate(13,['己',0]);
ctx.bodyPlan=null;
console.log(JSON.stringify({cursorFrameLookups:{untracked,first,boundary,middle}}));
assert.ok(first<=2&&boundary<=2&&middle<=1,'skip pages after the next body checkpoint');
