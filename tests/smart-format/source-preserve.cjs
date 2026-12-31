'use strict';
// One synthetic Word cell, two paragraphs. Only the signature value changes.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=name=>fs.readFileSync(__dirname+'/../../src/'+name+'.js','utf8');
const no={isTitle:()=>false};
const host=vm.createContext({stripTo:s=>s,wordArchive:{ensure:assert.ok},layout:{profiles:{}},wordForms:{detect(){}},
 projectRequest:no,dailyReport:{...no,handover:{...no,group:no}},rectification:no,maintenance:no});
const reader=vm.runInContext(['word-style','word-source','word-letter','smart-format/source',
 'smart-format/detect','smart-format/plan','smart-format/engine'].map(code).join('\n;\n')+'\n;wordSource',host);
const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
function el(localName,...children){
 const node={namespaceURI:ns,localName,children,attributes:[],textContent:children.map(c=>c.textContent).join(''),
  getAttributeNS:()=>null,getElementsByTagName:()=>children.flatMap(c=>[c,...c.getElementsByTagName('*')]),
  getElementsByTagNameNS:(space,k)=>node.getElementsByTagName().filter(c=>(space==='*'||c.namespaceURI===space)&&c.localName===k)};
 for(const c of children)c.parentNode=node;
 return node;
}
const p=s=>el('p',el('r',Object.assign(el('t'),{textContent:s})));
function review(value){
 const lines=['关于泵房移交的通知','审批意见栏','签发人：'+value,'请按班次记录复核结果。'];
 const table=el('tbl',el('tr',el('tc',p(lines[1]),p(lines[2]))));
 const root=el('document',el('body',p(lines[0]),table,p(lines[3]),el('sectPr')));
 const types=el('Types',Object.assign(el('Override'),{getAttribute:k=>k==='PartName'?'/word/document.xml':
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'}));
 const model=reader.describe({doc:{documentElement:root,getElementsByTagNameNS:root.getElementsByTagNameNS},
  paths:['word/document.xml','[Content_Types].xml'],xml:path=>path==='[Content_Types].xml'?types:null,rels:new Map()});
 assert.equal(model.unsupported,0);
 const api=host.letterSmartFormat,doc=api.inspectWord(model,'synthetic.docx');
 const profile={format:'letter-styles/1',profile:{title:{size:18},body:{size:14}}};
 const edits=new Map(doc.blocks.map(b=>[b.id,{type:'body',use:true,confirmed:true}]));
 const changes=choices=>Array.from(api.plan(doc,'saved',profile,choices).changes,c=>c.id);
 const result={locked:Array.from(doc.blocks,b=>b.locked),normal:changes(new Map()),confirmed:changes(edits)};
 assert.deepEqual(Array.from(model.paras,b=>b.text()),lines);
 assert.equal(doc.blocks[1].text,'');
 assert.ok(!JSON.stringify(doc.prediction).includes(value));
 return result;
}
const filled=review('示例甲'),blank=review('______');
if(process.argv.includes('--evidence'))console.log(JSON.stringify({filled,blank},null,2));
assert.deepEqual(blank,{locked:[false,true,false],normal:['w:0','w:2'],confirmed:['w:0','w:2']});
assert.deepEqual(filled,{locked:[true,true,true],normal:[],confirmed:[]});
if(!process.argv.includes('--evidence'))console.log('PASS multi-paragraph approval cell and unfilled control');
