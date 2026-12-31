// node tests/mac-title-priority.cjs. No UI or model. Run the real queue,
// not a local copy of the production decision about which source wins.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const file=require.resolve('./native-suggestion-options.cjs'),src=fs.readFileSync(file,'utf8');
const end=src.indexOf('\nconst choices=');
assert(src.includes('function mount(')&&end>src.indexOf('function mount('),'native fixture missing');
const mount=vm.compileFunction(src.slice(0,end)+'\nreturn mount',['require','__dirname'],{filename:file})(require,__dirname);
const embedded=require('node:child_process').execFileSync('python3',['-B','-c',`
from completion_catalog import embed_mac_words
from pathlib import Path
print(embed_mac_words(Path("src/context-completion.js").read_text(encoding="utf8"),Path(".")))`],
 {cwd:require('node:path').resolve(__dirname,'..'),encoding:'utf8',maxBuffer:3*1024*1024});
assert(embedded.includes('const letterTitleContinuation='),'missing bundled title rules');
const setup=new vm.Script(embedded+'\n;letterContextCompletion');
const letter='工作联系函',construction=['单位','人员','现场','方案','方'];
const maintenance=['人员','回执','标识','记录'];
const water='关于组织施工单位现场检查给排';
const topic='关于共享读物轮换的';

// Field, kind, text, expected visible suffix (null = silent, '' = unselected),
// exact alternatives for shared/ambiguous cases, legacy native suffix if known.
const cases=[
 ['subject',letter,water,'水',null,'水'],
 ['subject',letter,'关于组织开展园区安全隐','患',null,'患'],
 ['subject',letter,'关于安排外墙渗漏排','查',null,'查'],
 ['subject',letter,'关于工程整改通','知',['知单','知书'],'知'],
 ['subject',letter,'关于工程验收移交清','',['单','册'],''],
 ['subject',letter,'关于施工','',construction,''],
 ['subject',letter,'关于施工单','位',null,'位'],
 ['subject',letter,'关于电梯维保','',maintenance,''],
 ['subject',letter,'关于协助核对项目工程验收资','料',null,'料'],
 ['subject',letter,topic,'函'],
 ['subject',letter,'关于工程现场徐工检查消防',null],
 ['subject',letter,'关于工程现场已完成检查消防',null],
 ['subject',letter,'关于工程现场联系人检查给排',null],
 ['docTitle','公告','关于开展消防设施专项检查和电梯维保','',maintenance,''],
 ['docTitle','公告','关于消防设施维护的','公告'],
 ['docTitle','公告',topic,'公告'],
 ['docTitle','公告',topic+'公告',null],
 ['docTitle','对外通知','关于施工','',construction,''],
 ['docTitle','对外通知','关于地下车库车道反','光',['光道钉','光镜'],'光'],
 ['docTitle','对外通知','关于组织开展施工现场消防通','道',null,'道'],
 ['docTitle','对外通知','关于园区电梯维保记','录',null,'录'],
 ['docTitle','对外通知','周末阅览室开放时段调整通','知'],
 ['docTitle','对外通知','关于工程整改通',null],
 ['docTitle','项目请示','关于施工','',construction,''],
 ['docTitle','项目请示','关于增设寄存架的请','示'],
 ['docTitle','会议记录','关于组织现场检查消防','系统',null,'系统'],
 // The short option completes the actual title. Keep the old raw callback
 // checked independently; "核对" would start another action after the genre.
 ['docTitle','会议纪要','关于园区公共设施设备管理工作会议纪','要',null,'要核对'],
 ['docTitle','会议纪要','关于工程施工现场警示标',null],
 ['docTitle','会议纪要','春季交流会议纪要',null],
 ['body',letter,water,'水',null,'水'],
 ['body',letter,'关于施工','',construction,''],
 ['body',letter,topic,null],
 ['docBody','公告',topic,null],
 ['body',letter,'排水管积水。请',/排水|管网|疏通/u],
 ['docBody','公告','排水管积水。请',/绕开|绕行|通行安全/u]
];

function run([id,kind,left,want,options,legacy]){
 const t=mount(id,180,kind),context=setup.runInContext(t.ctx);
 const room=t.el.maxLength-left.length,title=id==='subject'||id==='docTitle';
 t.send(left);
 const raw=t.ctx.letterCompletion.nativeOptions(t.el,left,room);
 const contextual=context.suggest({left,kind,title,room});
 t.tick();
 const messages=t.hints(),actual=messages[0];
 const detail=JSON.stringify({raw,contextual,visible:actual?.suffix??null});
 assert.equal(t.el.value,left);
 assert.deepEqual(t.edits,['beforeinput','input']);
 if(legacy!==undefined)assert.equal(raw?.suffix,legacy,detail);
 assert.equal(messages.length,want===null?0:1,detail);
 if(want===null)return;
 if(want instanceof RegExp)assert.match(actual.suffix,want,detail);
 else assert.equal(actual.suffix,want,detail);
 if(left===water)assert(!actual.alternatives?.some(s=>!s.startsWith('水')),detail);
 if(options){
  assert.deepEqual(actual.alternatives,options,detail);
  assert.notEqual(actual.ranked,true,detail);
  assert(options.every(s=>s.startsWith(actual.suffix)));
 }
 if(want===''){
  t.fire('keydown',{key:'Tab'});t.tick();
  assert.equal(t.el.value,left);
  assert.deepEqual(t.edits,['beforeinput','input']);
 }
}
let failures=0;
for(const row of cases){
 try{run(row)}
 catch(error){
  failures++;
  console.error(row.slice(0,3).join(' | '),error.message);
 }
}
// Check the message that the editor actually receives. A valid document
// ending in an intermediate list is useless if a later lookup replaces it.
const frames=[
 // kind, committed title, primary, must also offer, must not offer
 ['温馨提示','关于园区设备巡检','的温馨提示',['卡','情况'],/的通知$/u],
 [letter,'关于设备巡检','的函',['卡'],/^(?:查|修)/u],
 ['对外通知','关于电梯巡检','的通知',[],/^(?:查|修)/u],
 ['台账','消防设施巡检','台账',[],/^(?:查|修|测)/u],
 ['对外通知','关于楼道杂物清理','的通知',[],/楼道杂物/u],
 ['通告','关于屋顶排水沟清理','的通告',[],/排水沟|通知/u],
 [letter,'关于雨水口清理','的函',[],/雨水口/u],
 ['公告','关于小区排水管清理','的公告',[],/排水沟/u],
 ['公告','关于清理楼道杂物','的公告',[],/楼道杂物/u],
 ['温馨提示','关于公共区域清理楼道杂物','的温馨提示',[],/楼道杂物/u],
 [letter,'关于清理排水沟','的函',[],/清理/u],
 ['公告','关于公交线路调整','方案',['说明','的公告']],
 ['对外通知','关于公共区域照明维修','方案',['计划','安排','的通知']],
 ['通知','关于班车临时调整','出发时间',['集合地点','的通知']],
 ['温馨提示','关于设备巡检情','况',[],/的通知$/u],
 ['温馨提示','关于设备巡检的温','馨提示'],
 ['温馨提示','关于设备巡检的温馨提','示',[],/醒/u],
 [letter,'关于巡检记录的工作联','系函',[],/的函|编号|模板/u],
 ['会议通知','关于组织防台会议的通','知',[],/水试验/u],
 ['会议纪要','关于设备巡检计划的会议纪','要',[],/的会议纪要/u],
 ['会议记录','关于组织整改的会议记','录',[],/的会议记录/u],
 ['公告','关于照明维修方','案'],
 [letter,'关于园区设备巡检记','录']
];
for(const [kind,left,expected,other=[],exclude] of frames){
 try{
  const t=mount(kind===letter?'subject':'docTitle',180,kind);
  setup.runInContext(t.ctx);
  t.send(left);t.tick();
  const [m]=t.hints(),list=m?.alternatives??[m?.suffix];
  assert.equal(m?.suffix,expected,JSON.stringify(list));
  assert.ok(other.every(s=>list.includes(s)),JSON.stringify(list));
  if(exclude)assert.ok(!list.some(s=>exclude.test(s)),JSON.stringify(list));
  assert.ok(new Set(list).size===list.length&&list.length<=5);
  assert.equal(t.el.value,left);
  assert.deepEqual(t.edits,['beforeinput','input']);
 }catch(error){
  failures++;
  console.error(kind,left,error.message);
 }
}
// At the field limit only whole insertions may survive. In particular, a
// missing five-character genre is not permission to split 巡检 into 巡 + 检查.
for(const [left,room,first] of [
 ['关于设备巡检',1,'卡'],['关于电梯巡检',1,null],['关于消防设施巡检',2,'情况'],
 ['关于电梯巡检',4,'情况'],['关于电梯巡检',5,'的温馨提示']
]){
 const t=mount('docTitle',left.length+room,'温馨提示');
 setup.runInContext(t.ctx);
 t.send(left);t.tick();
 const [m]=t.hints();
 assert.equal(m?.suffix??null,first,left+' / '+room);
 assert.ok((m?.alternatives??[]).every(s=>s.length<=room));
 assert.equal(t.el.value,left);
}
console.log('mac-title-priority:',cases.length+frames.length-failures,'passed,',failures,'failed + 5 length checks');
if(failures)process.exitCode=1;
