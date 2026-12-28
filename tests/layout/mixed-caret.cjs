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
const ctx={innerWidth:1200,$:id=>fields[id],Node:{TEXT_NODE:3},NodeFilter:{SHOW_TEXT:4},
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
