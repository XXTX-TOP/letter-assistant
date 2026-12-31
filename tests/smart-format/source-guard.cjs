'use strict';
// Synthetic in-memory OOXML, using the actual model reader and bulk style planner.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=name=>fs.readFileSync(__dirname+'/../../src/'+name+'.js','utf8');
const no={isTitle:()=>false};
const host=vm.createContext({stripTo:s=>s,wordArchive:{ensure:assert.ok},layout:{profiles:{}},wordForms:{detect(){}},
 projectRequest:no,dailyReport:{...no,handover:{...no,group:no}},rectification:no,maintenance:no});
const reader=vm.runInContext(['word-style','word-source','word-letter','smart-format/source','smart-format/plan']
 .map(code).join('\n;\n')+'\n;wordSource',host);
const {fromWord,fromText}=host.letterFormatSource;
const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
function el(localName,...children){
 const node={namespaceURI:ns,localName,children,attributes:[],textContent:children.map(c=>c.textContent).join(''),
  getAttributeNS:()=>null,getElementsByTagName:()=>children.flatMap(c=>[c,...c.getElementsByTagName('*')]),
  getElementsByTagNameNS:(space,k)=>node.getElementsByTagName().filter(c=>(space==='*'||c.namespaceURI===space)&&c.localName===k)};
 for(const c of children)c.parentNode=node;
 return node;
}
const run=s=>el('r',Object.assign(el('t'),{textContent:s}));
const para=s=>el('p',run(s));
function word(...lines){
 const root=el('document',el('body',...lines.map(x=>typeof x==='string'?para(x):x),el('sectPr')));
 return reader.describe({doc:{documentElement:root,getElementsByTagNameNS:root.getElementsByTagNameNS},xml:()=>null,rels:new Map()});
}
// Even a manual reclassification of every block as confirmed body text must respect locks.
function selected({blocks}){
 const rows=blocks.map(({id})=>({id,role:'body',uncertain:false}));
 const result=host.letterFormatPlan.plan(blocks,rows,{body:{size:14}},rows.map(r=>r.id));
 return Array.from(result.changes,c=>Number(c.id.slice(2)));
}
const title='关于核对清单的通知',body='请归档，签收后送回。';
function both(lines,expected){
 const raw=lines.join('\r\n'),t=fromText(raw);
 assert.equal(t.blocks.map(b=>b.text+b.eol).join(''),raw);
 const m=word(...lines),v=fromWord(m);
 assert.deepEqual(Array.from(m.content,p=>p.text()),lines);
 assert.deepEqual(selected(t),expected,'text '+lines.join('/'));
 assert.deepEqual(selected(v),expected,'Word '+lines.join('/'));
}
both([title,body,'签发人：测试甲'],[]);
both([title,body,'负责人（签名）：测试乙'],[]);
both([title,body,'签字：______','甲方（盖章）'],[0,1]);
both([title,body,'附件：复查清单','一、原始项目','请保留原版。'],[0,1]);
both([title,body,'附件已核对。','关于归档工作的说明','待定稿','尚未签发','请定稿后归档。'],[0,1,2,3,4,5,6]);
for(const marker of ['已签发','定稿','归档','【文稿状态：已定稿】','签发状态：已签署','（归档稿）','文件状态： 已 归 档'])
 both([title,body,marker],[]);
both([title,'附件一并送回。','附件一经核对请归档。',body],[0,1,2,3]);
both(['【定稿】'+title,body],[]);
both([title+'（归档）',body],[]);
both([title,body,'签发人：测试甲，签发日期：示例日期'],[]);
both([title,'请归档、签收后送回。','签发人：待签发','尚未归档'],[0,1,3]);
both([title,body,'附件 １ 清单','请勿重新编号。'],[0,1]);
both([title,body,'附件 １ 已另行发出','请核对。'],[0,1,2,3]);
both([title,body,'附件 １ 已发出清单','保留原样。'],[0,1]);
both([title,body,'附件：附件目录','附件 １ 已另行发出','保留原样。'],[0,1]);
assert.equal(fromText('附件 1 复核清单').blocks[0].attachmentHeading,true);
assert.equal(fromText('附件 1 复核清单\n已签发').blocks[0].attachmentHeading,undefined);
const right=word(title,body,el('p',run('已'),run('签署')));
right.content[2].role='signature';
right.content[2].text=()=>assert.fail('do not expose a signature paragraph');
assert.deepEqual(selected(fromWord(right)),[]);
const cell=s=>el('tc',para(s));
const table=value=>el('tbl',el('tr',cell('签发'),cell(value)));
assert.deepEqual(selected(fromWord(word(title,table('测试丙'),body))),[]);
assert.deepEqual(selected(fromWord(word(title,table('____'),body))),[0,2]);
assert.deepEqual(selected(fromWord(word(title,body,el('p',el('r',el('signatureLine')))))),[]);
const soft=el('p',run('示例说明'),el('r',el('br')),run('【定稿】'));
assert.deepEqual(selected(fromWord(word(title,soft,body))),[]);
const raw=title+'\r\n𠮷\u2028归档\u2029'+body+'\n';
const snapshot=fromText(raw);
assert.equal(snapshot.blocks.map(b=>b.text+b.eol).join(''),raw);
assert(snapshot.blocks.every(b=>b.locked));
console.log('PASS signature and status guards, attachment boundary, ordinary instructions, forced bulk selection and unchanged text');
