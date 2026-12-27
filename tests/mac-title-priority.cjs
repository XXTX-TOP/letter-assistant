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
console.log('mac-title-priority:',cases.length-failures,'passed,',failures,'failed');
if(failures)process.exitCode=1;
