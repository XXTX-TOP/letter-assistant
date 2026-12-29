'use strict';
// Exercise the production source parser and style resolver on one synthetic
// Word paragraph. Count XML lookups, not elapsed time or browser memory.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const isTitle=()=>false;
const context=vm.createContext({
 wordArchive:{ensure:assert.ok},layout:{profiles:{}},stripTo:s=>s,
 projectRequest:{isTitle},rectification:{isTitle},maintenance:{isTitle},
 dailyReport:{isTitle,handover:{isTitle}},wordForms:{detect(){}}
});
const load=(name,key)=>vm.runInContext(fs.readFileSync('src/'+name+'.js','utf8')+'\n'+key,context);
load('word-style','wordStyle');
const parser=load('word-source','wordSource');
const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
let fontReads=0,propertyLists=0;
function el(localName,attrs={},...content){
 const children=content.filter(part=>typeof part!=='string');
 const descendants=()=>children.flatMap(c=>[c,...c.getElementsByTagName('*')]);
 const node={localName,namespaceURI:ns,
  get children(){if(localName==='rPr')propertyLists++;return children},
  get textContent(){return content.map(part=>typeof part==='string'?part:part.textContent).join('')},
  getAttributeNS(space,key){
   if(localName==='rFonts'&&key==='eastAsia')fontReads++;
   return space===ns?attrs[key]??null:null;
  },
  getElementsByTagName:key=>descendants().filter(c=>key==='*'||key===c.localName),
  getElementsByTagNameNS:(space,key)=>descendants().filter(c=>(space==='*'||space===c.namespaceURI)&&key===c.localName)
 };
 for(const c of children)c.parentNode=node;
 return node;
}
const text=value=>el('t',{},value);
const props=(fonts,bold,color)=>el('rPr',{},el('rFonts',fonts),el('sz',{val:'24'}),el('b',{val:bold}),el('color',{val:color}));
const other={eastAsia:'楷体'};
const paragraph=el('p',{},
 el('r',{},props({eastAsia:'仿宋'},'1','143650'),text('现场'),text('A'),el('tab'),text('检查'),el('sym',{char:'F0FE'}),el('br'),text('B'),text('𠀀')),
 el('r',{},props(other,'0','EE1100'),text('另行'),text('记录。')));
const root=el('document',{},el('body',{},paragraph));
const pkg={doc:{documentElement:root,getElementsByTagNameNS:root.getElementsByTagNameNS},xml:()=>null};
const {fields,paras}=parser.describe(pkg);
const units=Array.from(fields).flatMap(f=>f.units);
assert.equal(paras[0].text(),'现场A\t检查☑\nB𠀀另行记录。');
assert.deepEqual(units.map(u=>u.original),['现场','A','检查','☑','B','𠀀','另行','记录。']);
assert.deepEqual(units.map(u=>paragraph.getElementsByTagName('*')[u.at].localName),['t','t','t','sym','t','t','t','t']);
for(const [i,u] of units.entries())assert.deepEqual({...u.style},{
 font:i<6?'仿宋':'楷体',color:i<6?'143650':'EE1100',size:12,bold:i<6,underline:false,italic:false
});
assert.equal(new Set(units.map(u=>u.style)).size,units.length);
units[0].style.font='黑体';
assert.equal(units[1].style.font,'仿宋');
parser.editText(fields[2],'B𠀁另行记录。',[1,3]);
assert.deepEqual(Array.from(parser.distribute(fields[2])),['B','𠀁','另行','记录。']);
assert.equal(paragraph.textContent,'现场A检查B𠀀另行记录。');
console.log({units:units.length,fontReads,propertyLists});
// One paragraph base face, then one resolution per XML run.
assert.equal(fontReads,3);
other.eastAsia='宋体';
assert.equal(parser.describe(pkg).fields[2].units[2].style.font,'宋体');
Object.defineProperty(other,'eastAsia',{get(){throw Error('invalid style')}});
assert.throws(()=>parser.describe(pkg),/invalid style/);
