'use strict';
// Only the synthetic form host loads. No app, model, competing test cases or network.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {test}=require('node:test');
const code=fs.readFileSync(__dirname+'/form-semantic.cjs','utf8');
const cut=code.indexOf("\ntest('");assert(cut>0);
const page=vm.runInNewContext(code.slice(0,cut)+'\npage',{require,__dirname,Event,AbortController,setImmediate});
function granted(id='body'){
 const f=page({id,local:true,enabled:false}),a=f.c.letterSemanticCompletion;
 const grant=a.registration();assert.match(grant,/^[0-9a-f]{32}$/);
 assert.equal(a.beginPrediction(grant),grant);
 return {f,a,grant};
}
function observe(p,value){
 const n=p.hints().length;
 p.edit(value,{nativeFocused:true});p.advance(0);
 assert.equal(p.el.value,value);
 assert.equal(p.requests.length,0,'ordinary semantic route must stay off');
 return Array.from(p.hints().slice(n).filter(x=>x.prediction),x=>x.prediction.prefix);
}
for(const [name,value] of [
 ['credential','门禁口令：样例文本'],
 ['identity label','项目负责人：甲某'],
 ['person after role','请值班长王某检查'],
 ['person after department','工程部陈某跟进'],
 ['addressed person','请张经理核对清单']
]){
 test('preview excludes '+name,()=>{
  const {f}=granted();
  assert.deepEqual(observe(f,value),[]);
 });
}
test('ordinary title and equipment text still get committed predictions',()=>{
 const {f}=granted('subject'),{f:b}=granted();
 const title='关于分公司消防设施维护',body='请核对门禁卡领用记录';
 assert.deepEqual(observe(f,title),[title]);
 assert.deepEqual(observe(b,body),[body]);
 assert.deepEqual(observe(b,'门禁密码：仅为样例'),[]);
});
test('check variant spellings across the privacy window without transforming the request',()=>{
 for(const id of ['subject','body']){
  const {f}=granted(id);
  for(const text of ['請核對門禁密碼','銀行帳戶','驗收結論','負責人：甲某','手 機　號碼',
                     '稅號','請聯繫趙某']){
   assert.deepEqual(observe(f,text),[],text);
  }
  for(const text of ['請張貼安全提醒','請核對電梯維修紀錄']){
   assert.deepEqual(observe(f,text),[text]);
  }
 }
});
test('respect a withdrawn task and preserve the original spelling of a new task',()=>{
 const {a,grant}=granted(),predict=a.predictor();
 const query=text=>predict('工作联系函','body',text,text.length);
 for(const p of ['原通知已作廢。請核對','請勿轉發通告','暫緩發佈通知','原定會議已經取消。\n請確認']){
  assert.equal(query(p),null,p);
 }
 const fresh='現改為查驗屋面防水層的細部';
 for(const p of ['原通知已撤銷。','原通知已作廢。\n','原停水通知已撤回。']){
  const result=query(p+fresh);
  assert.equal(result?.prefix,fresh,p);
  assert.equal(result.grant,grant);
 }
 assert.equal(query('聯絡人姓名已撤銷。'+fresh),null);
 assert.equal(query('請先調取消防水泵')?.prefix,'請先調取消防水泵');
});
test('revocation and resume discard a queued edit, even when reusing the editor receipt',()=>{
 const {f,a,grant}=granted(),armed=a.predictor();
 f.edit('请核对图样',{nativeFocused:true});
 a.setReady(false,grant);
 assert.equal(a.beginPrediction(grant),grant);
 f.advance(0);
 assert.equal(armed('工作联系函','body','请核对图样',5),null);
 assert.equal(f.hints().some(x=>x.prediction),false);
 assert.deepEqual(observe(f,'请核对图样资料'),['请核对图样资料']);
});
for(const [label,tail,secret] of [
 ['门禁口令：','样例文本',true],
 ['项目负责人：','甲某',true],
 ['门禁密码：','演示文字',true],
 ['門禁密碼：','演示文字',true],
 ['驗收結論：','請核對附件',true],
 ['主要任務：','核對圖紙',false],
 ['主要任务：','复核图纸',false]
]){
 test('privacy is checked before isolating the current line after '+label,()=>{
  const left=label+'\n';
  const f=page({id:'body',local:true,enabled:false,initial:left+tail.slice(0,-1)});
  const a=f.c.letterSemanticCompletion,grant=a.registration();
  assert.match(grant,/^[0-9a-f]{32}$/);
  assert.equal(a.beginPrediction(grant),grant);
  assert.deepEqual(observe(f,left+tail),secret?[]:[tail]);
 });
}
