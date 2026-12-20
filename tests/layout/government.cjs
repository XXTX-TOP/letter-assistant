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
