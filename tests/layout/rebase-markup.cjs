// Count whole-page assembly on a length-changing letter edit. The preview
// must move UTF-16 anchors immediately, even when nobody reads the HTML.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../../src/preview.js'),'utf8');
const code=source.slice(source.indexOf('const frameMarkup='),source.indexOf('function resumePoint('));
let joins=0,writes=0;
class Parts extends Array {
 join(separator){joins++;return super.join(separator)}
}
function preview(){
 const root={children:[],get childElementCount(){return this.children.length},
  appendChild(fragment){this.children.push(...fragment)}};
 const context={$:()=>root,document:{body:{classList:{toggle(){}}},
  createDocumentFragment:()=>Object.assign([],{appendChild(f){this.push(f)}}),
  createElement:()=>({
   set innerHTML(html){
    writes++;this.html=html;
    this.nodes=Array.from(html.matchAll(/data-offset="(\d+)"/g),m=>({
     offset:m[1],setAttribute(name,value){assert.equal(name,'data-offset');this.offset=value}
    }));
   },
   querySelectorAll(){return this.nodes}
  })
 }};
 vm.runInNewContext(code+'\nglobalThis.markup=frame=>frameMarkup.get(frame)',context,{timeout:500});
 return {frames:root.children,draw:context.updateSheets,markup:context.markup};
}
const para=(at,text)=>'<div data-offset="'+at+'" class="para">'+text+'</div>';
const m={geo:{w:10,h:20,t:2,r:1,b:2,l:1,footer:1},footerMode:'standard'};
const pp=[new Parts(para(0,'甲'),para(2,'乙')),new Parts(para(4,'丙'),para(6,'𠮷')),
 new Parts(para(9,'<b>丁</b>')),new Parts('<div class="sign">签章</div>')];
const {frames,draw,markup}=preview();
draw(pp,m,1,0,null);
const initial=frames.map(markup),original=frames[1].nodes[1];
const editedPageReads=[];
function shift(text,move){
 // editPlainLine checks the current page before replacing its first part.
 const prior=joins;
 assert.ok(markup(frames[0]).includes(pp[0][0]));
 editedPageReads.push(joins-prior);
 pp[0][0]=para(0,text);
 joins=writes=0;
 draw(pp,m,1,0,null,0,move,0);
 assert.equal(writes,0);
 assert.equal(frames[1].nodes[1],original);
 return joins;
}
const first=shift('甲一',1);
assert.equal(original.offset,'7');
const second=shift('甲一二',1);
assert.equal(original.offset,'8');
assert.equal(frames[2].nodes[0].offset,'11');
const before=joins;
assert.ok(markup(frames[1]).includes(para(8,'𠮷')));
assert.ok(markup(frames[1]).includes(para(6,'丙')));
const materialized=joins-before;
const cold=preview();
cold.draw(pp.map(p=>Array.from(p)),m,1,0,null);
assert.deepEqual(frames.map(markup),cold.frames.map(f=>f.html));
const reverse=shift('甲',-2);
assert.deepEqual(frames.map(markup),initial);
assert.equal(original.offset,'6');
draw(pp,m,1,0,null);
assert.equal(writes,0);
// A cursor count mismatch still forces normal assembly and replacement
// of that page only, without losing the other deferred page updates.
frames[1].nodes.pop();
pp[0][0]=para(0,'甲一');
draw(pp,m,1,0,null,0,1,0);
assert.equal(writes,1);
assert.ok(frames[1].html.includes(para(7,'𠮷')));
writes=0;
draw(pp,{...m,footerMode:'quiet'},1,0,null);
assert.equal(writes,4);
assert.ok(frames.every(f=>f.html.includes('pagenum quiet')));
console.log(JSON.stringify({rebasePageJoins:[first,second,reverse],editedPageReads,onePageReadTwice:materialized}));
assert.deepEqual([first,second,reverse],[0,0,0]);
assert.ok(editedPageReads.every(n=>n<=1));
assert.ok(materialized<=1);
