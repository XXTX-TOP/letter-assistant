// Single-process synthetic boxes. Exercise the real renderer with no browser,
// real documents, font files or platform APIs.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const layout=require('../../src/layout.js');
const source=fs.readFileSync(require.resolve('../../src/preview.js'),'utf8');
const project=fs.readFileSync(require.resolve('../../src/project-preview.js'),'utf8');
const metrics=source.slice(source.indexOf('let heights=new Map()'),source.indexOf('const frameMarkup='));
function engine(brand=true,gridHeight){
 let pages,reads=0,print=false;
 const desk={scrollLeft:0,scrollTop:0};
 const measure={style:{},children:[],replaceChildren(){},getBoundingClientRect(){
  reads++;
  if(this.innerHTML.includes('docGrid grid')){
   const n=this.innerHTML.match(/<tr /g).length;
   return {height:gridHeight?gridHeight(n):35*n+(n>=3?0.25:0)};
  }
  if(this.innerHTML.includes('<img'))return {height:35};
  const text=this.innerHTML.replace(/<[^>]+>/g,'');
  return {height:Math.ceil([...text].length/10)*35};
 }};
 const fonts={size:1,status:'loaded',ready:{},face:{status:'loaded'},forEach(fn){fn(this.face)}};
 const ctx={layout,northLayout:layout,devicePixelRatio:1,document:{fonts,body:{classList:{contains:()=>print}}},
  $:id=>id==='measure'?measure:desk,personalFonts:{apply(){}},photoURL:p=>p,projectDocs:{noticeBrand:()=>brand},
  textMarks:{html:t=>t},esc:t=>t,zoom(){},followInput(){},countPages(){},updateSheets:p=>{pages=p}};
 vm.runInNewContext(metrics+project+'\nglobalThis.draw=projectPreview.render;',ctx,{timeout:500});
 return {ctx,fonts,capture:value=>{print=value},draw(m,target='docBody'){
  reads=0;
  assert.equal(ctx.draw(m,target).length,0);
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
 ()=>{doc.geo.width--},()=>{runner.fonts.face={status:'loaded'}},()=>{runner.fonts.face.status='error'},()=>{runner.fonts.ready={}},()=>{runner.fonts.status='loading'},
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

// Exercise every project block type in one synthetic document. Three rows
// would be 105px by summation, but their actual combined box is 105.25px.
{
 const para=(text,opts={})=>({...doc.items[0],text,...opts});
 const table={type:'grid',field:'rows',indices:[0,1,2,3],widths:[500,900],
  rows:[['序','内容'],['1','甲'],['2','乙'],['3','丙'],['4','丁']],heights:Array(5).fill(500)};
 const line={type:'photoLine',pics:[{photo:'blob:first',w:400,h:300}],line:525};
 const form={type:'form',rows:[['会','名','地','点'],['时','间'],['主','人','记','录']],widths:[1,2,1,2],heights:[500,500,500]};
 const sheet={type:'sheetPage',widths:[100],rows:[{height:500,cells:[{span:1,paras:[para('表格',{key:'cell'})]}]}]};
 const sign={type:'contractSign',signature:[['甲方'],['乙方']]};
 const instance={kind:'mixed',geo:{...doc.geo,h:1605},items:[
  para('初稿'),para('跨页𠮷'.repeat(16),{pageBefore:true}),table,form,sheet,line,sign,{type:'signBox',label:'签到',height:350}
 ]};
 const session=engine(false);
 const check=()=>{
  const hot=session.draw(instance,'rows');
  const fresh=engine(false).draw(instance,'rows');
  assert.equal(JSON.stringify(hot.pages),JSON.stringify(fresh.pages));
  return hot;
 };
 const start=check();
 const parts=start.pages.flat().filter(html=>html.includes('docGrid grid'));
 assert.equal(parts.length,4);
 assert(parts.every((html,i)=>html.includes('内容')&&html.includes(table.rows[i+1][1])));
 instance.items[0].text='定稿';
 const changed=check();
 assert.equal(changed.reads,1);
 assert(changed.pages.slice(1).every((page,i)=>page===start.pages[i+1]));
 assert.equal(check().reads,0);
 table.rows[2][1]='新';
 const edit=check();
 // One new row box and two different contiguous combinations containing
 // that row. Neither unchanged individual rows nor other pairs are read.
 assert.equal(edit.reads,3);
 assert(edit.pages.flat().join('').includes('新'));
 table.widths[1]=1600;check();
 table.rows.splice(3,1);check();
 line.pics[0].photo='blob:second';
 assert(!check().pages.flat().join('').includes('blob:first'));
 sheet.rows[0].cells[0].paras[0].text='复核';check();
 sign.signature[1][0]='见证人';check();
 instance.items[1].text='变更'.repeat(28);check();
 instance.items.splice(1,0,para('新增'));check();
 instance.items.splice(1,1);check();
 console.log('PASS mixed blocks, split replay, exact table fit, changed rows, photo swap and signature vs cold');
}

// Reverse rounding case: header 35, header+row 70.125. A pair of
// data rows estimates 105.25 yet the actual three-row table fits exactly.
{
 const table={type:'grid',field:'rows',indices:[0,1],widths:[500,900],
  rows:[['序','内容'],['1','甲'],['2','乙']],heights:[500,500,500]};
 const sample={kind:'grid-fit',geo:{...doc.geo,h:1605},items:[table]};
 const dimensions=n=>n===2?70.125:35*n;
 const session=engine(false,dimensions);
 const sameAsCold=(expected,headers=expected)=>{
  const hot=session.draw(sample,'rows');
  assert.equal(hot.pages.length,expected);
  assert.equal(JSON.stringify(hot.pages),JSON.stringify(engine(false,dimensions).draw(sample).pages));
  const text=hot.pages.flat().join('');
  for(const word of ['甲','乙'])assert.equal(text.split(word).length,2);
  assert.equal(text.split('内容').length-1,headers);
 };
 sameAsCold(1);
 assert.equal(session.draw(sample).reads,0);
 sample.geo.h--;sameAsCold(2);
 sample.geo.h++;sameAsCold(1);
 sample.items.unshift({...doc.items[0],text:'引言'});sample.geo.h+=525;
 sameAsCold(1);
 sample.items.push({...doc.items[1],text:'落款'});sameAsCold(2,1);
 console.log('PASS exact combined grid fit, one twip short, undo and surrounding paragraphs');
}
