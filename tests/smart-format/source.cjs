'use strict';
// node tests/smart-format/source.cjs — no Word, browser or user documents.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=name=>fs.readFileSync(__dirname+'/../../src/'+name+'.js','utf8');
const api=require('../../src/smart-format/source.js');
assert.equal(api,globalThis.letterFormatSource);
const {fromText,fromWord}=api;
const ids=blocks=>blocks.map(b=>b.id);
for(const text of ['', '  ', '\r\n', '\uFEFF  一、标题  \r\n\r第二行\n\n1. 内容\t \r\n', '（一）甲\u2028乙\u2029𠮷']){
 const {blocks}=fromText(text);
 assert.equal(blocks.map(b=>b.text+b.eol).join(''),text);
 assert.equal(blocks.length,text.split(/\r\n|[\r\n\u2028\u2029]/).length);
 assert(blocks.every(b=>b.kind==='paragraph'&&!b.locked&&!('level' in b)));
 assert.equal(new Set(ids(blocks)).size,blocks.length);
 assert.deepEqual(ids(blocks),ids(fromText(text).blocks));
}
assert.throws(()=>fromText(null),TypeError);
assert.throws(()=>fromWord({paras:[]}),TypeError);

// Tiny in-memory elements. The repository's own source/style readers build
// the model, including table cells, protected field state and native counters.
const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
function el(localName,attrs={},...children){
 const node={namespaceURI:ns,localName,children,attributes:[],
  textContent:attrs.text??children.map(c=>c.textContent).join(''),
  getAttributeNS:(space,k)=>space===ns?attrs[k]??null:null,
  getElementsByTagName:()=>children.flatMap(c=>[c,...c.getElementsByTagName('*')]),
  getElementsByTagNameNS:(space,k)=>node.getElementsByTagName().filter(c=>c.namespaceURI===space&&c.localName===k)};
 for(const c of children)c.parentNode=node;
 return node;
}
const tag=(type,...nodes)=>el(type,{},...nodes),val=(k,v)=>el(k,{val:v});
const p=(s,...props)=>tag('p',tag('pPr',...props),tag('r',el('t',{text:s})));
const styles=tag('styles',el('style',{type:'paragraph',styleId:'custom'},val('name','标题 2')));
const nums=tag('numbering',el('abstractNum',{abstractNumId:'0'},
 el('lvl',{ilvl:'0'},val('numFmt','decimal'),val('start','1'),val('lvlText','%1.'))),
 el('num',{numId:'5'},val('abstractNumId','0')));
const no={isTitle:()=>false};
const context={stripTo:s=>s,wordArchive:{ensure:assert.ok},layout:{profiles:{}},wordForms:{detect(){}},
 projectRequest:no,dailyReport:{...no,handover:{...no,group:no}},rectification:no,maintenance:no};
const [reader,browser]=vm.runInNewContext(['word-style','word-source','word-letter','smart-format/source']
 .map(read).join('\n;\n')+'\n;[wordSource,globalThis.letterFormatSource]',context);
function model(...nodes){
 const root=tag('document',tag('body',...nodes,tag('sectPr')));
 return reader.describe({doc:{documentElement:root,getElementsByTagNameNS:root.getElementsByTagNameNS},
  xml:path=>({'word/styles.xml':styles,'word/numbering.xml':nums})[path],rels:new Map()});
}
const list=()=>tag('numPr',val('numId','5'),val('ilvl','0'));
const doc=model(p('  一、原样保留  '),p('小标题',val('pStyle','custom')),p('列表',list()),p('列表',list()),
 p(''),tag('p',tag('r',el('t',{text:'甲'}),tag('tab'),tag('br'),el('t',{text:'乙'}))),
 p('大纲',val('outlineLvl','2')),p('正文',val('outlineLvl','9')));
const before=JSON.stringify(doc.content.map(b=>[b.role,b.style.prefix,b.text()]));
const {blocks}=fromWord(doc);
assert.equal(blocks.length,8);
assert.equal(blocks[0].text,'  一、原样保留  ');
assert.deepEqual(blocks.map(b=>b.level),[undefined,2,undefined,undefined,undefined,undefined,3,undefined]);
assert.equal(blocks[2].text,'列表');
assert.deepEqual(blocks.slice(2,4).map(b=>b.numbering),['1. ','2. ']);
assert.equal(blocks[4].text,'');
assert.equal(blocks[5].text,'甲\t\n乙');
assert(blocks.every(b=>!b.locked));
assert.equal(JSON.stringify(browser.fromWord(doc)),JSON.stringify(fromWord(doc)));
assert.equal(before,JSON.stringify(doc.content.map(b=>[b.role,b.style.prefix,b.text()])));
const complex=model(p('正文'),tag('tbl',tag('tr',tag('tc',p('单元格')))),
 tag('p',tag('r',tag('drawing'))),p('示例服务中心'),p('签字：________'),
 tag('p',tag('r',tag('fldChar'),el('t',{text:'域结果'}))),
 p('分节',tag('sectPr')),tag('sdt',p('不展开')),p('尾段'));
for(const b of complex.content){
 if(b.kind==='table'||b.role==='signature'||!b.editable||b.pictures().length)
  b.text=()=>assert.fail('read a protected block');
}
const locked=fromWord(complex).blocks;
assert(locked.every(b=>b.locked));
assert.deepEqual(locked.map(b=>b.kind),['paragraph','table','image','protected','protected',
 'protected','protected','protected','paragraph','protected']);
assert(locked.every(b=>b.kind==='paragraph'||b.text===''));
assert.equal(new Set(ids(locked)).size,locked.length);
assert(!JSON.stringify(locked).includes('单元格'));
const unsafe=model(p('正文'),tag('p',tag('r',tag('rPr',tag('vanish')),el('t',{text:'隐藏'}))));
assert.deepEqual(fromWord(unsafe).blocks.map(b=>b.locked),[false,true]);
assert.equal(fromWord({content:[{kind:'future'}]}).blocks[0].locked,true);
const signed=model(p('负责人签字：_______'),p('甲方（盖章）'),p('签字人：_______'));
assert(fromWord(signed).blocks.every(b=>b.locked&&b.kind==='protected'));
const conflict=model(p('编号样式冲突',val('pStyle','custom'),val('outlineLvl','3')));
assert.equal(fromWord(conflict).blocks[0].level,undefined);
const field=model(tag('p',tag('r',el('fldChar',{fldCharType:'begin'}))),p('跨段域'),
 tag('p',tag('r',el('fldChar',{fldCharType:'end'}))));
assert(fromWord(field).blocks.every(b=>b.locked&&b.text===''));
const mixed=model(p('前段'),tag('p',tag('r',el('t',{text:'随图文字'}),tag('drawing'))),p('后段'));
assert.deepEqual(fromWord(mixed).blocks.map(b=>[b.kind,b.text,b.locked]),
 [['paragraph','前段',false],['image','',true],['paragraph','后段',false]]);
const original=fromWord(doc);
original.blocks[0].text='仅在投影中变化';
assert.equal(doc.content[0].text(),'  一、原样保留  ');
const section=model(p('节末',tag('sectPr')),p('下一节'));
assert(fromWord(section).blocks.every(b=>b.locked));
const missing=model(p('没有编辑许可'));
delete missing.content[0].editable;
assert.equal(fromWord(missing).blocks[0].locked,true);
assert.throws(()=>fromWord({...doc,released:true}),TypeError);
assert.throws(()=>fromWord({...doc,content:doc.content.slice(1)}),TypeError);
console.log('PASS text round-trip, Word model, numbering, styles, protected blocks, global script (Node vm) and CommonJS');
