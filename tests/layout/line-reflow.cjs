// Synthetic host geometry. Both target scripts use the same line proof.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const northLayout=require('../../src/layout.js');
const source=fs.readFileSync(require.resolve('../../src/preview.js'),'utf8');
const before='甲'.repeat(240),replace=(at,s)=>before.slice(0,at)+s+before.slice(at+1);
const after=replace(145,'乙');
const fixed=i=>Math.floor(i/10);
assert.deepEqual(northLayout.lineWindow(before,after,fixed),{left:140,end:150,delta:0});
assert.deepEqual(northLayout.lineWindow(before,replace(150,'乙'),fixed),{left:140,end:160,delta:0});
assert.deepEqual(northLayout.lineWindow(before,replace(0,'乙'),fixed),{left:0,end:10,delta:0});
for(const s of [before,replace(145,'𠮷'),replace(145,'e\u0301'),replace(145,'。'),
                replace(145,'乙'.repeat(26)),'乙'+before.slice(1,-1)+'丙']){
 assert.equal(northLayout.lineWindow(before,s,()=>assert.fail('unnecessary read')),null);
}
assert.equal(northLayout.lineWindow(before,after,()=>NaN),null);
assert.equal(northLayout.lineWindow(before,after,()=>0),null);
let reads=0,measured=0,print=false,unavailable=false;
const fonts={status:'loaded'},measure={replaceChildren(...els){
 this.children=els;
 for(const el of els)measured+=el.firstChild.data.length;
}};
const ctx={northLayout,document:{fonts,body:{classList:{contains:()=>print}},createRange(){
 let node,index;
 return {setStart(n,i){node=n;index=i},setEnd(n,i){assert.equal(i,index+1);assert.equal(n,node)},
  getBoundingClientRect(){
   if(unavailable)throw Error('unavailable');
   reads++;
   const box=node.parent;
   return {top:box.line(index)*34.625,height:18,width:10};
  }};
}}};
function block(s){
 const el={isConnected:true,style:{},cloneNode:()=>block(''),
  set textContent(data){this.firstChild={data,parent:this}},
  line(n){
   let used=this.style.textIndent==='0'?0:2,row=0;
   for(let i=0;i<=n;i++){
    const c=this.firstChild.data[i],w=c==='宽'?2:c==='细'?0.5:1;
    if(used+w>10){row++;used=0}
    used+=w;
   }
   return row;
  },
  getBoundingClientRect(){return {top:0,height:(1+this.line(this.firstChild.data.length-1))*34.625,width:100}}};
 el.textContent=s;return el;
}
vm.runInNewContext(source.slice(source.indexOf('let lineHints='),
 source.indexOf('function measureParagraphs(')),ctx,{timeout:500});
const original=block(before);
function prove(value){return ctx.verifyLineEdit(original,before,value,measure)}
assert(prove(after));
const first=measured,initial=reads;
original.firstChild.data=after;
assert(ctx.verifyLineEdit(original,after,before,measure));
const warm=reads-initial;
assert(warm<initial);
original.firstChild.data=before;
assert(ctx.verifyLineEdit(original,before,after,measure));
original.style.textIndent='0';
assert(!prove(after),'stale hint after geometry change');
delete original.style.textIndent;
assert.equal(first,36); // ten glyphs + eight lookahead, twice
assert.equal(measure.children.length,0);
assert(prove(replace(0,'乙'))); // first-line indent
assert(prove(replace(239,'乙')));
assert(prove(replace(145,'细细'))); // different length, identical advance
assert(!prove(replace(145,'宽'))); // same sample height, different wrap
assert(!prove(before.slice(0,144)+'乙'+before.slice(146)));
assert(!prove(replace(145,'乙丙')));
fonts.status='loading';assert(!prove(after));fonts.status='loaded';
print=true;assert(!prove(after));print=false;
unavailable=true;assert(!prove(after));unavailable=false;
assert.equal(original.firstChild.data,before);
let changed;
ctx.patchParagraphText({data:before,replaceData(...args){changed=args}},after);
assert.deepEqual(changed,[145,1,'乙']);
console.log('PASS measured line window, glyphs sampled '+first+'/'+before.length+
 ', geometry reads '+initial+' -> '+warm+', single UTF-16 replacement, wrap divergence, first/last, print, fonts and unavailable geometry');

// Exercise both render entries. A full-box read on the local edit is a miss.
const frame={},root={children:[frame]},desk={scrollLeft:0,scrollTop:0};
const open='<div data-offset="0" class="para">',markup=open+before+'</div>';
const plan={source:before,lines:[before],points:[],pp:[[markup]],markEnd:0,
 base:new Map([[markup.slice(markup.indexOf('class=')),original.getBoundingClientRect().height]])};
let full=0,pages;
measure.style={};
measure.getBoundingClientRect=()=>{full++;return original.getBoundingClientRect()};
const fields={measure,desk,sheets:root,body:{selectionEnd:146}};
Object.assign(ctx,{layout:northLayout,plan,after,$:id=>fields[id],textMarks:{html:s=>s},esc:s=>s,
 frameMarkup:new WeakMap([[frame,markup]]),plainParagraphNode:()=>original,
 isHeading:()=>false,needsCaretFollow:()=>false,countPages(){},zoom(){},followInput(){},
 updateSheets:value=>{pages=JSON.stringify(value)},personalFonts:{apply(){}}});
function part(start,end){return source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)))}
const project=fs.readFileSync(require.resolve('../../src/project-preview.js'),'utf8');
vm.runInNewContext(part('let heights=new Map()','let lineHints=')+
 part('function letterHeight(','function plainLetterKey(')+part('function editPlainLine(','function render(')+
 project+'\nglobalThis.draw=projectPreview.render;',ctx,{timeout:500});
assert(ctx.editPlainLine(plan,{index:0,slot:-1,page:0,offset:0,searchAt:0},after));
assert.equal(plan.pp[0][0],open+after+'</div>');
assert.equal(original.firstChild.data,after);
assert.equal(full,0);
original.firstChild.data=before;
const draw=text=>ctx.draw({kind:'notice',geo:{width:1500,h:16000,printTop:0,safeBottom:0},
 items:[{type:'p',text,field:'body',size:14,before:0,after:0,indent:2,line:520,offset:0,align:'both'}]},'docBody');
draw(before);assert.equal(full,1);
draw(after);assert.equal(full,1);
const partial=pages;
ctx.resetMetrics();draw(after);
assert.equal(full,2);assert.equal(pages,partial);
console.log('PASS letter and notice entry, zero full-box reads on eligible edit, notice vs cold');
