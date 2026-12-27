// Single-process synthetic boxes. Exercise the real renderer with no browser,
// real documents, font files or platform APIs.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const layout=require('../../src/layout.js');
const source=fs.readFileSync(require.resolve('../../src/preview.js'),'utf8');
const project=fs.readFileSync(require.resolve('../../src/project-preview.js'),'utf8');
const metrics=source.slice(source.indexOf('let heights=new Map()'),source.indexOf('function measureParagraphs('));
function engine(){
 let pages,reads=0,print=false;
 const desk={scrollLeft:0,scrollTop:0};
 const measure={style:{},replaceChildren(){},getBoundingClientRect(){
  reads++;
  const text=this.innerHTML.replace(/<[^>]+>/g,'');
  return {height:Math.ceil([...text].length/10)*35};
 }};
 const fonts={size:1,status:'loaded',ready:{}};
 const ctx={layout,northLayout:layout,devicePixelRatio:1,document:{fonts,body:{classList:{contains:()=>print}}},
  $:id=>id==='measure'?measure:desk,personalFonts:{apply(){}},projectDocs:{noticeBrand:()=>true},
  textMarks:{html:t=>t},esc:t=>t,zoom(){},followInput(){},countPages(){},updateSheets:p=>{pages=p}};
 vm.runInNewContext(metrics+project+'\nglobalThis.draw=projectPreview.render;',ctx,{timeout:500});
 return {ctx,fonts,capture:value=>{print=value},draw(m){
  reads=0;
  assert.equal(ctx.draw(m,'docBody').length,0);
  return {pages,reads};
 }};
}
const doc={kind:'notice',geo:{width:9000,h:1605,printTop:0,safeBottom:0},
 items:Array.from({length:9},(_,i)=>({type:'p',field:'body',offset:i*4,text:'段落'+i,
  size:14,line:525,before:0,after:0,indent:2,align:'both',flow:true}))};
const runner=engine();
function compare(){
 const current=runner.draw(doc);
 assert.equal(JSON.stringify(current.pages),JSON.stringify(engine().draw(doc).pages),'incremental vs cold mismatch');
 return current;
}
const first=compare();
assert.equal(first.reads,9);
doc.items[4].text='核𠮷';
const local=compare();
assert.equal(local.reads,1);
assert.equal(local.pages[0],first.pages[0]);
assert.notEqual(local.pages[1],first.pages[1]);
assert.equal(local.pages[2],first.pages[2]);
assert(first.pages[1][1].includes('段落4'));
doc.items[4].color='FF0000';
const ink=compare();
assert.equal(ink.reads,0);
assert(ink.pages[1][1].includes('color:#FF0000'));
doc.items[4].text+='复查';
doc.items.slice(5).forEach(b=>b.offset+=2);
assert(compare().pages[2][0].includes('data-offset="26"'));
doc.items[2].keep=true;
assert.equal(compare().pages[0].length,2);
doc.items[2].keep=false;
doc.items[1].pageBefore=true;
assert.equal(compare().pages[0].length,1);
doc.items[1].pageBefore=false;
doc.items[5].text='二'.repeat(12);
assert.equal(compare().pages[1].length,2);
doc.geo.h+=525;
assert.equal(compare().pages[0].length,4);
doc.items[1].text='三'.repeat(62);
assert(compare().pages.length>3);
doc.items[1].text='段落1';
compare();
for(const invalidate of [
 ()=>{doc.geo.width--},()=>{runner.fonts.ready={}},()=>{runner.fonts.status='loading'},
 ()=>{runner.fonts.status='loaded'},()=>{runner.fonts.size++},()=>{runner.ctx.devicePixelRatio=2},
 ()=>runner.capture(true),()=>runner.capture(false)
]){
 invalidate();
 assert.equal(compare().reads,9);
}
assert.equal(compare().reads,0);
console.log('PASS notice vs cold, same-height edit 1/9 measured, two pages reused, recolor 0, geometry/font resets 9/9');

// Reusing the body must never suppress a stationery or page number change.
{
 const root={children:[],get firstElementChild(){return this.children[0]},
  get childElementCount(){return this.children.length},appendChild(fragment){this.children.push(...fragment)}};
 const ctx={$:()=>root,document:{body:{classList:{toggle(){}}},createElement:()=>({querySelectorAll:()=>[]}),
  createDocumentFragment:()=>Object.assign([],{appendChild(f){this.push(f)}})},
  projectPreview:{header:m=>m.title,footer:m=>m.footer}};
 vm.runInNewContext(source.slice(source.indexOf('const frameMarkup='),source.indexOf('function resumePoint(')),ctx,{timeout:500});
 const m={geo:{w:10,h:20,t:2,r:1,b:2,l:1},project:true,header:{notice:true},title:'甲',footer:'第1页'};
 let joins=0;
 const parts=['正文'];
 parts.join=()=>{joins++;return parts[0]};
 const draw=()=>ctx.updateSheets([parts],m,1,0,null);
 draw();draw();
 assert.equal(joins,1);
 m.footer='第1页 共2页';
 draw();
 assert(root.firstElementChild.innerHTML.includes(m.footer));
 m.title='乙';
 draw();
 assert(root.firstElementChild.innerHTML.includes(m.title));
 assert.equal(joins,3);
 console.log('PASS unchanged notice skips HTML assembly, header and footer changes honored');
}
