'use strict';
// One synthetic red-head notice and an unmodified company template for comparison.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const profile=require('../../src/government.js'),project=require('../../src/project.js');
const makeDocx=require('../../src/docx.js'),kit=require('../../src/letter.js');
const writer=makeDocx(kit,{projectWriter:require('../../src/project-docx.js'),packageWriter:entries=>new Map(entries)});
const draft={...project.blank('公告'),standard:'government',layout:'red',gov:{...profile.defaults(),signer:'示例甲',urgency:'加急',reserve:true},
 title:'关于开展年度公共设施巡检及各项安全排查工作的公告',number:'示办〔2026〕1号',to:'各单位:',issuer:'示例办公室',dept:'',
 date:'2026-08-02',body:'一、工作安排\n（一）检查范围\n1.设备与管线\n（1）工作要求\n请于 8 月 3 日核对 A4 版 & 第二稿。\n3.14 为小数。',embed:false};
async function main(){
 const {m,d}=project.prepare(draft);
 assert.deepEqual(d,draft);
 assert.deepEqual(project.prepare(JSON.parse(JSON.stringify(d))).m,m);
 const {geo:g}=m;
 const mm=n=>Math.round(n*1440/25.4);
 assert.deepEqual([g.w,g.h,g.t,g.l,g.width,g.h-g.t-g.b],[mm(210),mm(297),mm(37),mm(28),mm(156),mm(225)]);
 assert.equal(Math.floor((g.h-g.t-g.b)/m.line),22);
 assert.equal(m.pageStyle,'dash');assert(!m.header);
 const body=m.items.filter(b=>b.field==='body');
 assert.deepEqual(body.map(b=>b.level),[1,2,3,4,0,0]);
 assert.deepEqual(body.map(b=>b.font),['黑体','楷体_GB2312',...Array(4).fill('仿宋_GB2312')]);
 assert.equal(Math.floor(g.width/(320+body[4].tracking)),28);
 assert.equal(m.items.find(b=>b.field==='to').text,'各单位：');
 const issue=m.items.find(b=>b.field==='number');
 assert.equal(issue.text,'示办〔2026〕1号签发人：示例甲');
 assert.equal(issue.issue.font,'楷体_GB2312');
 assert.equal(m.items.find(b=>b.role==='masthead').before+issue.line,mm(35));
 assert.equal(issue.ruleGap,mm(4));
 const {book}=profile;
 assert.equal(book.inspect(d,m).filter(f=>['format','error'].includes(f.level)).length,0);
 const pageSetup=Object.fromEntries(Object.entries({pageWidth:210,pageHeight:297,topMargin:37,
  rightMargin:26,bottomMargin:35,leftMargin:28}).map(([k,v])=>[k,v*72/25.4]));
 const host=(page=pageSetup,pt='pt')=>book.forHost({metadata:{unit:pt,pageSetup:page},paragraphs:[
  {index:0,role:'body',firstLineIndent:31.5,fontSize:16,font:'仿宋_GB2312'},
  {index:1,role:'heading2',fontSize:14,font:'宋体',text:'不应出现在报告里的正文'}]});
 assert.deepEqual(host().map(f=>f.id),['indent','grid']);
 assert.equal(host()[0].index,1);
 assert(!host().map(book.format).join('').includes('不应出现在报告里的正文'));
 assert(host({...pageSetup,leftMargin:0}).some(i=>i.level==='format'));
 for(const evidence of [host({},'twip'),host(pageSetup,'mm'),host({...pageSetup,pageWidth:null})])
  assert(evidence.some(i=>i.id==='box'&&i.level==='review'));
 assert(book.inspect({...d,number:'错误'},{...m,gov:{...m.gov,fields:{...m.gov.fields,number:'错误'}}}).some(i=>i.level==='error'));
 assert.equal(m.items.filter(b=>b.role==='title').map(b=>b.text).join(''),d.title);
 assert(m.items.filter(b=>b.role==='title').every(b=>b.text.length>=2&&b.size===22&&b.font==='方正小标宋简体'));
 const parts=await writer(m),xml=parts.get('word/document.xml');
 assert.equal(parts.size,[...parts.keys()].length);
 for(const side of [1,2]){
  const footer=parts.get('word/footer'+side+'.xml');
  assert(footer.includes(' PAGE ')&&!footer.includes('NUMPAGES'));
  assert(footer.includes('w:val="'+(side===1?'right':'left')+'"')&&footer.includes('w:sz w:val="28"'));
  assert(footer.includes('w:ascii="宋体"')&&footer.includes('—'));
 }
 assert(parts.get('word/settings.xml').includes('<w:evenAndOddHeaders/>'));
 assert(parts.get('_rels/.rels').includes('custom-properties'));
 assert(parts.get('[Content_Types].xml').includes('/word/footer2.xml'));
 assert(xml.includes('w:color w:val="FF0000"')&&xml.includes('w:firstLineChars="200"'));
 assert(xml.includes('w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="仿宋_GB2312"'));
 for(const t of ['title','number','urgency','signer','issuer'])assert(xml.includes('LA.gov.'+t),t);
 const row=xml.match(/<w:p>[\s\S]*?<\/w:p>/g).find(p=>p.includes('LA.gov.number'));
 assert(row.includes('LA.gov.signer')&&row.includes('w:firstLineChars="100"')&&row.includes('<w:tab/>'));
 assert(row.includes('w:val="right" w:pos="'+(g.width-issue.issue.inset)+'"'));
 assert(row.includes('w:space="11" w:color="FF0000"')&&row.includes('楷体_GB2312'));
 const adjusted=grid=>({...d,gov:{...d.gov,grid}});
 const grid={rows:20,columns:26,reason:'仅限内部的合成例外说明'};
 const custom=project.prepare(adjusted(grid));
 assert.equal(Math.floor((g.h-g.t-g.b)/custom.m.line),20);
 assert.equal(Math.floor(g.width/(custom.m.items.find(b=>b.field==='body').tracking+320)),26);
 assert(book.inspect(custom.d,custom.m).some(e=>e.id==='grid'));
 assert(![...(await writer(custom.m)).values()].join('').includes(grid.reason));
 for(const v of [{rows:1},{columns:90},{reason:''},{reason:[]},{x:true}])
  assert.throws(()=>project.prepare(adjusted({...grid,...v})),/依据/);
 assert.throws(()=>project.prepare({...d,number:null}),/字段/);
 assert.throws(()=>project.prepare({...d,gov:{...d.gov,signer:'甲'.repeat(28)}}),/同排/);
 for(const [k,v] of Object.entries(m.gov.fields)){
  const props=parts.get('docProps/custom.xml');
  assert(props.includes('name="'+m.gov.names[k]+'"')&&props.includes(kit.esc(v)),k);
 }
 assert.equal([...parts.values()].some(x=>typeof x==='string'&&x.includes('TargetMode="External"')),false);
 const {gov,...old}=draft;
 const legacy=await writer(project.prepare({...old,standard:'company',branding:false}).m);
 for(const k of ['word/footer2.xml','docProps/custom.xml'])assert(!legacy.has(k));
 assert(!legacy.get('word/document.xml').includes('LA.gov.'));
 for(const number of ['示办[2026]1号','示办(2026)1号','示办〔2026〕01号','示办〔2026〕0号',''])assert.throws(()=>project.prepare({...d,number}),/发文字号/);
 assert.equal(profile.formatNumber('示办(2026)1号'),draft.number);
 assert.throws(()=>project.prepare({...d,gov:{...gov,classification:'机密'}}),/非涉密/);
 assert.throws(()=>project.prepare({...d,layout:'minutes'}),/普通公文/);
 assert.throws(()=>project.prepare({...d,gov:{...gov,reserve:1}}),/公文属性/);
 assert.throws(()=>project.prepare({...d,gov:{...gov,signer:{}}}),/公文属性/);
 assert.deepEqual(profile.decode(Uint8Array.of(0xd6,0xd0,0xce,0xc4)),{text:'中文',encoding:'gb18030'});
 assert.equal(profile.decode(new TextEncoder().encode('\ufeff中文\r\n正文')).text,'中文\n正文');
 assert.throws(()=>profile.decode(Uint8Array.of(0x81)),/无法/);
 assert.throws(()=>profile.decode(Uint8Array.of(0x41,0,0x42)),/纯文本/);
 if(process.argv[2]){
  const full=makeDocx(kit,{projectWriter:require('../../src/project-docx.js')});
  fs.writeFileSync(process.argv[2],new Uint8Array(await (await full(m)).arrayBuffer()));
 }
 console.log('PASS opt-in government notice, A4 and 22 x 28 grid, 4 levels, page parity, field tags, metadata, GB18030 and unchanged company defaults');
}
main().catch(e=>{console.error(e);process.exitCode=1});
