'use strict';
// Pure, synthetic model checks. DOCX and the host UI are tested in project.cjs
// and project-ui.cjs on the existing hosted jobs.
const assert=require('node:assert/strict');
const p=require('../src/project.js'),preset=require('../src/template-preset.js');
const {parseNumber,number,parse,kind}=p.dispatch;
const fresh=()=>p.blank(kind);
for(const [key,value,expected] of [
 ['prefix',' 示例办 ','示例办'],['prefix','示办〔2026〕1号',null],['year','２０２６','2026'],['year','026',null],
 ['serial','０００７','7'],['serial','0',null],['serial','第12号',null],['serial','', ''],['serial','5.0',null]
])assert.equal(p.dispatch.issuePart(key,value),expected);
const d={...fresh(),title:'巡查工作规定',issuer:'示例办公室',dept:'示例管理处',to:'各站：',
 date:'2026-02-06',body:'现将《巡查工作规定》印发给你们，请认真执行。',
 dispatch:{prefix:'示办发',year:'2025',serial:'0041',note:true}};
const code='示办发〔2025〕41号',main='关于印发《巡查工作规定》的通知';
const first='示例办公室　　示例管理处';
const original=JSON.stringify(d);
for(const source of [code,'示办发 [2025] 0041 号','发文字号：示办发（２０２５）第００４１号','示办发【2025】41号'])
 assert.deepEqual(parseNumber(source),{prefix:'示办发',year:'2025',serial:'41'});
for(const source of ['示办发〔2025〕0号','〔2025〕1号','示办发（2025]4号',code+code,'示办发〔2025〕1.5号',
 '示办发〔2025〕-1号','示办发〔25〕1号','示办发〔2025〕41','示办发〔2025〕41号\n另一单位',null])assert.equal(parseNumber(source),null);
const {m}=p.prepare(d),sig=m.items.find(i=>i.role==='signature');
assert.equal(JSON.stringify(d),original);
assert.equal(m.subject,first+main);
assert.equal(m.no,code);
assert.equal(m.header,null);
assert.equal(m.pageStyle,'dash');
assert.deepEqual(m.items.map(i=>i.text),[first,main,code,d.to,d.body,first+'\n2026年2月6日','（此件公开发布）']);
assert.equal(m.gov.fields.number,code);
assert(m.faceIDs.includes('fzSmall')&&m.faceIDs.includes('fang'),'title and body must both participate in font checks');
assert(!('classification' in m.gov.fields));
assert(m.items.slice(0,3).every(i=>i.align==='center'&&i.keep));
assert.equal(m.items[2].size,16);
assert(m.items[2].after===m.line&&!m.items[2].rule);
assert.equal(m.items[3].indent,0);
assert.equal(Math.round(m.items[4].indent*320),2*(320+m.items[4].tracking));
assert(sig.left>0&&sig.keep&&sig.together);
assert.equal(m.items.at(-1).align,'left');
assert.deepEqual(p.prepare(JSON.parse(original)).m,m);
assert.deepEqual(p.prepare({...d,title:m.subject}).m.items.map(i=>i.text),m.items.map(i=>i.text));
assert.equal(number({...d.dispatch,year:''},'2024-12-31'),'示办发〔2024〕41号');
assert.equal(number({...d.dispatch,year:''},'2025-01-01'),code);
assert.equal(number({...d.dispatch,serial:'9007199254740993'},''),'示办发〔2025〕9007199254740993号');
const short={...d,title:'《巡查工作规定》',dept:'',dispatch:{...d.dispatch,note:false,serial:'12',prefix:'示办函',year:''}};
const one=p.prepare(short).m;
assert.equal(one.subject,d.issuer+main);
assert.equal(one.no,'示办函〔2026〕12号');
assert.equal(one.items.at(-1).text,d.issuer+'\n2026年2月6日');
assert(!one.items.some(i=>i.role==='masthead'||i.field==='publicationNote'));
const pasted=p.prepare({...short,dispatch:fresh().dispatch,number:'示办函[2026]012号'});
assert.equal(pasted.m.no,one.no);
assert.equal(pasted.d.dispatch.year,'2026');
assert(!pasted.d.number);
const red=p.prepare({...d,layout:'red'}).m;
assert.equal(red.items[0].role,'masthead');
assert.equal(red.items[1].text,code);
assert(red.items[1].rule&&red.items[1].ruleGap>0);
assert.equal(red.items[2].role,'title');
for(const doc of [m,one,red]){
 const recovered=p.prepare(parse(doc.items.map(i=>i.text).join('\n'),fresh())).m;
 assert.deepEqual(recovered.items.map(i=>i.text),doc.items.map(i=>i.text));
 assert.equal(recovered.no,doc.no);
}
assert.throws(()=>parse([code,code,'甲'].join('\n'),fresh()),/文号|发文字号/);
const long=p.prepare({...short,title:'示例办公室关于印发《示例园区公共设施设备运行维护实施细则》的通知'}).m;
const rows=long.items.filter(i=>i.role==='title');
assert(rows.length>=2&&rows.every(r=>Array.from(r.text).length>1));
assert.equal(rows.map(i=>i.text).join(''),long.subject);
assert.equal(long.items[rows.length].text,one.no);
for(const q of [{year:'20'},{year:'0000'},{serial:''},{serial:'-1'},{serial:'000'},{serial:'1.2'},{prefix:''},{prefix:'!'}]){
 const draft={...d,dispatch:{...d.dispatch,...q}};
 assert.deepEqual(p.normalize(draft).dispatch,draft.dispatch);
 assert.equal(p.model(draft).no,'');
 assert.throws(()=>p.prepare(draft));
}
for(const change of [{number:'示办〔2024〕1号'},{layout:'table'},{standard:'company'},{showDate:false},
 {to:'：'},{date:'2026-02-29'},{issuer:''},{dispatch:null},{dispatch:{...d.dispatch,other:true}},{dispatch:{...d.dispatch,note:'true'}}])
 assert.throws(()=>p.prepare({...d,...change}));
// A manually supplied title can have a single wide space between two issuers.
const joined=first.replace('　　','　');
const manual=p.prepare({...d,title:joined+main});
assert.deepEqual(manual.m.items.slice(0,3).map(i=>i.text),[joined,main,code]);
const untouched=fresh(),fillable=p.dispatch.fillable(untouched,p.model);
assert.equal(untouched.title,'');
assert.equal(untouched.number,'');
assert.deepEqual(fillable.gov.fields,{});
assert.deepEqual(fillable.items.map(i=>i.text),['{{完整标题}}','{{机关代字}}〔{{年份}}〕{{发文序号}}号',
 '{{主送机关}}：','{{正文}}','{{发文机关}}\n{{成文日期}}']);
const joint=p.dispatch.fillable({...untouched,dept:'{{联合发文机关}}'},p.model);
assert.equal(joint.items.at(-1).text,'{{发文机关}}　　{{联合发文机关}}\n{{成文日期}}');
// ICU may offer an apparently balanced break just before 网. Keep the
// compound intact on both sides of the title split, including engines
// without word segmentation. Offsets still address the original text.
const wrap={...short,issuer:'示例市办公厅',title:'园区移动互联网应用程序规范化管理办法'};
const wrapRows=['示例市办公厅关于印发《园区移动互联网','应用程序规范化管理办法》的通知'];
assert.deepEqual(p.prepare(wrap).m.items.slice(0,3).map(i=>i.text),[...wrapRows,one.no]);
const segment=Intl.Segmenter;
try{
 Intl.Segmenter=undefined;
 assert.deepEqual(p.prepare(wrap).m.items.slice(0,2).map(i=>i.text),wrapRows);
}finally{Intl.Segmenter=segment}
const full={...wrap,title:wrapRows.join('')};
assert.deepEqual(p.prepare(full).m.items.slice(0,2).map(r=>r.offset),[0,wrapRows[0].length]);
const reusable=preset.start(preset.create(d,'印发样本',{organization:true}));
assert.deepEqual(reusable.dispatch,{prefix:'示办发',year:'',serial:'',note:false});
assert.deepEqual(preset.start(preset.create(d,'匿名印发样本')).dispatch,fresh().dispatch);
const form=p.emptyForm(d);
assert(!/示办发|示例|2025|2026|巡查|此件公开发布/.test(JSON.stringify(form)));
assert(form.m.items.some(i=>i.text.includes('〔____〕____号')));
assert(form.m.items.some(i=>i.text.includes('______年____月____日')));
const ordinary=p.model({...p.blank('通知'),number:code,title:'测试通知'});
assert(!ordinary.gov);
assert(ordinary.items.findIndex(i=>i.field==='number')<ordinary.items.findIndex(i=>i.role==='title'));
console.log('Dispatch notice: public, joint, red header, import, draft, blank, malformed and ordinary notice passed.');
