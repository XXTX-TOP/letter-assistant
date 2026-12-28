// Reuse the synthetic native receiver, compiled catalogue and real controllers
// without running the other suite. Fail closed if the fixture boundary moves.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm');
const file=require.resolve('./native-suggestion-options.cjs');
const src=require('node:fs').readFileSync(file,'utf8'),end=src.indexOf('\nconst choices=');
assert(end>src.indexOf('function mount(')&&src.includes('function mount('),'native fixture missing');
const {mount,resolve}=vm.compileFunction(src.slice(0,end)+
 '\nreturn {mount,resolve:vm.runInNewContext(policy+"\\nletterCompletionPolicy.resolveInline")}',
 ['require','__dirname'],{filename:file})(require,__dirname);

const examples=[
 ['subject','工作联系函','关于组织开展园区安全隐','患'],
 ['subject','工作联系函','关于工程整改通','知',['知单','知书']],
 ['subject','工作联系函','关于安排外墙渗漏排','查'],
 ['subject','工作联系函','关于工程验收移交清','',['单','册']],
 ['subject','工作联系函','关于组织施工单位现场检查给排','水'],
 ['docTitle','对外通知','关于园区电梯维保记','录'],
 ['docTitle','对外通知','关于地下车库车道反','光',['光道钉','光镜']],
 ['docTitle','对外通知','关于组织开展施工现场消防通','道'],
 ['docTitle','会议记录','关于组织现场检查消防','系统'],
 // Separate combinations of scope, action and document family.
 ['subject','工作联系函','关于协助核对项目工程验收资','料'],
 ['docTitle','公告','关于开展消防设施专项检查和电梯维保','',['人员','回执','标识','记录']],
 ['docTitle','会议纪要','关于园区公共设施设备管理工作会议纪','要核对']
];
for(const [id,kind,line,suffix,alternatives] of examples){
 const d=resolve(['会议记录','会议纪要'].includes(kind)?'纪要':kind,line);
 assert(d&&d.suffix===(suffix||null),'expected existing full-line match: '+line);
 if(alternatives)assert.deepEqual([...d.alternatives],alternatives);
 const t=mount(id,180,kind);
 t.send(line);t.check(suffix,alternatives);
 assert.equal(t.el.value,line);assert.equal(t.hints().length,1);
 assert.deepEqual(t.edits,['beforeinput','input']);
 t.fire('focusout');t.check('');
}
const lead='关于工程现场',tail='检查消防';
for(const id of ['subject','docTitle']){
 const t=mount(id);
 // Same local tail, unrelated identities and intent. Reject the entire title,
 // including unknown text before an otherwise legitimate work topic.
 for(const part of ['林某某','徐工','合成机电工程有限公司','物业管理处','南街路口','二单元','东区八号楼',
  '十五万元','付款','工程款','下周','年底前','十月','限期','已完成','承诺','确保','保证','必须',
  '拒绝','免于','暂不','严禁','不再','无需','禁止','取消','未通过','负责人','联 系 人：','账\u200b号',
  '编号','电话','令牌','项目A','\u2060','。','，','：','（内部）','😀','关于']){
  t.send(lead+part+tail);t.tick();
 }
 assert(resolve('工作联系函',lead+'徐工'+tail),'name test must exercise a real trailing hit');
 assert.deepEqual(t.hints(),[]);
 t.send(lead+tail+'的通知',(lead+tail).length);t.tick();
 t.send(lead+tail,2,2);t.tick();
 t.send('关于项目现场检查消防');t.el.setSelectionRange(0,0);t.tick();
 assert.deepEqual(t.hints(),[]);
 t.send(lead+tail);t.check('系统');
 t.send(lead+'不予'+tail);t.check('');
 assert.equal(t.ctx.letterCompletion.nativeOptions(t.el,lead+tail),null);
}
{
 const t=mount('subject'),line='关于'+'工程'.repeat(57)+'检查消防';
 assert.equal(line.length,120);t.send(line);t.check('系统');
 t.send('李'+line);t.check('');
 t.send('前文\n'+lead+tail);t.tick();assert.equal(t.hints().length,2);
 const capped=mount('subject',lead.length+tail.length+1);
 capped.send(lead+tail);capped.tick();assert.deepEqual(capped.hints(),[]);
}
// A catalogue hit cannot assert that anything is missing from the site.
const factual='关于工程施工现场警示标';
assert.equal(resolve('纪要',factual).suffix,'志缺失');
for(const [kind,text] of [['未知文种',lead+tail],['对外通知','关于工程整改通'],['会议纪要',factual]]){
 const t=mount('docTitle',180,kind);t.send(text);t.tick();assert.deepEqual(t.hints(),[]);
}
console.log('PASS scoped title context, compiled policy, native messages, selection, privacy, kind and limits');
