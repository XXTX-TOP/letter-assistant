// Only synthetic values and stub controls. No WebKit, IndexedDB, host or model.
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const privateFields={text:'合成正文_LA09',name:'虚构姓名_LA09',path:'/fiction/LA09.docx',key:'fake_key_LA09'};
const clean=x=>assert(!JSON.stringify(x).includes('LA09'),'synthetic marker crossed diagnostic boundary');
const severe=['PROCESS','JS','PROMISE','STALE','FAILED','DIFF','WRITE','WORD_FAIL','FILE_FAIL'];
const drain=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const nodes=new Map(),calls=[],files=[];
 const get=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
 function element(){
  return {style:{},value:'',options:[{}],children:[],add(){},setAttribute(){},addEventListener(){},
   showModal(){this.open=true},querySelectorAll(){return [tab]},replaceChildren(){this.children=[]},
   append(...children){this.children.push(...children)},createTHead:element,createTBody:element,
   insertRow:element,insertCell:element};
 }
 const tab={...element(),dataset:{logtab:'diagnosis'}};
 const ctx={navigator:{platform:'other'},performance,Blob,Option:function(){},
  setTimeout:()=>1,clearTimeout(){},window:{addEventListener(){}},
  document:{getElementById:get,createElement:element,body:element(),addEventListener(){}},
  download:blob=>files.push(blob)};
 for(const name of ['diagnostics','log-ui']){
  vm.runInNewContext(fs.readFileSync('src/'+name+'.js','utf8').replace('%%VERSION%%','1.2.3')
   .replace('%%DIAGNOSTIC_COMMIT%%','unknown'),ctx,{filename:name+'.js'});
 }
 const log=ctx.letterLog;
 return {ctx,log,get,files,calls,open(){get('logButton').onclick();tab.onclick()},
  body:()=>get('logList').children.map(n=>n.textContent).join('\n'),
  toggle:checked=>get('logAIEnable').onchange({target:{checked}}),
  connect(reply){ctx.window.webkit={messageHandlers:{letterDiagnosticAI:{
   postMessage(m){calls.push(m);return Promise.resolve(reply)}}}}}};
}
test('only severe events enter the latest six buckets within 64 records',()=>{
 const {log}=fixture();
 assert.deepEqual(Object.keys(log.rules).filter(k=>['ERROR','FATAL'].includes(log.rules[k][2])).sort(),severe.slice().sort());
 for(const code of ['constructor','UNKNOWN','MARK','SAVE','RESOURCE','PDF_FAIL'])log.add(code,privateFields);
 assert.equal(log.hasDiagnostic,false);
 assert.equal(log.diagnosticSnapshot().length,0);
 for(const code of severe)log.add(code,privateFields,99);
 assert.deepEqual(Array.from(log.diagnosticSnapshot(),r=>r.code),severe.slice(-6));
 for(let j=0;j<63;j++)log.add('SAVE',{count:j});
 assert.equal(log.hasDiagnostic,true);
 assert.deepEqual(Array.from(log.diagnosticSnapshot(),r=>r.code),['FILE_FAIL']);
 log.add('SAVE',{count:63});
 assert.equal(log.hasDiagnostic,false);
 assert.equal(log.diagnosticSnapshot().length,0);
});
test('completion-only logging keeps the preview scheduler and promptly detaches on opt-out',()=>{
 const {ctx,log}=fixture();
 let args,enabled=true,listeners=0;
 const original=(...a)=>{args=a};
 const hooks={addEventListener(){listeners++},removeEventListener(){listeners--}};
 Object.assign(ctx.document,hooks);
 Object.assign(ctx,{letterPersonal:{enabled:()=>enabled},previewSync:{request:original},$:()=>hooks,
  cancelAnimationFrame(){},revision:1,projectUI:{active:false}});
 vm.runInNewContext(fs.readFileSync('src/log-trace.js','utf8'),ctx);
 log.configure(1,'补全');
 assert.equal(ctx.previewSync.request,original);assert.equal(listeners,0);
 const action=ctx.letterCompletionLog.begin('body');
 action.shown(1);
 const proof=log.report().proof;
 assert(proof.some(e=>e.code==='CP_SHOWN'&&e.trace>0));
 log.configure(1,'预览');
 assert.notEqual(ctx.previewSync.request,original);assert(listeners>0);
 ctx.previewSync.request(()=>{},'body',true,privateFields);
 assert.equal(args[3],privateFields);clean(log.report());
 log.configure(1,'补全');assert.equal(ctx.previewSync.request,original);assert.equal(listeners,0);
 log.configure(1);assert(listeners>0);
 const before=log.events().length;
 enabled=false;log.configure(0);
 assert.equal(ctx.previewSync.request,original);assert.equal(listeners,0);
 action.end('CP_CANCEL','cancel');
 assert.equal(log.events().length,before);
});
test('duplicate severe events keep the slowest bucket',()=>{
 const {log}=fixture();
 log.add('WRITE',null,1000);log.add('WRITE',null,1);
 for(let j=0;j<5;j++)log.add('JS',{},100);
 assert.equal(JSON.stringify(log.diagnosticSnapshot()),JSON.stringify([
  {code:'WRITE',count:'few',latency:'slow'},{code:'JS',count:'many',latency:'medium'}]));
});
test('export only reads whitelisted numeric inputs once',()=>{
 const {log}=fixture();let calls=0;
 log.add('WRITE',{get count(){return ++calls===1?1:privateFields.key}});
 clean(log.report());
});
test('archived records retain only checked primitive values',()=>{
 const {log}=fixture();log.add('WRITE');
 const prior=log.report();let reads=0;
 const event={...prior.events.at(-1),get trace(){return ++reads===1?0:privateFields.key}};
 clean(log.report({...prior,events:[event]}));
});
test('public event views cannot inject strings into subsequent JSON or summary exports',async()=>{
 const x=fixture(),{log}=x;log.add('WRITE',privateFields);x.open();
 for(const view of [log.events(),log.incident(),log.report().events,log.report().incident]){
  const e=view.find(v=>v.code==='WRITE');
  Reflect.set(e.values,'count',privateFields.name);Reflect.set(e,'path',privateFields.path);
  Reflect.set(e,'id',privateFields.key);Reflect.set(e,'text',privateFields.text);
 }
 x.get('logExport').onclick();x.get('logSummary').onclick();
 assert.equal(x.files.length,2);
 for(const blob of x.files){const text=await blob.text();assert.match(text,/WRITE/);clean(text)}
 clean(log.report(log.report()));
});
test('fixed advice stays available without a provider and on explicit denial',async()=>{
 const x=fixture();x.log.add('WRITE',privateFields);x.log.add('JS',privateFields);x.open();
 assert.equal(x.get('logAIEnable').disabled,true);assert.match(x.body(),/草稿保存失败/);
 x.connect({ok:false,...privateFields});x.open();await drain();assert.equal(x.calls.length,0);
 x.toggle(true);await drain();x.open();await drain();assert.equal(x.calls.length,1);
 clean(x.calls);clean(x.body());assert.match(x.body(),/固定排查建议仍可使用/);
 assert.equal(JSON.stringify(x.calls[0]),JSON.stringify({op:'review',events:[
  {code:'WRITE',count:'one',latency:'short'},{code:'JS',count:'one',latency:'short'}]}));
});
test('withdrawal before queued dispatch prevents review',async()=>{
 const x=fixture();x.log.add('WRITE');x.log.add('JS');x.connect({ok:true,order:['JS','WRITE']});
 x.open();x.toggle(true);x.toggle(false);await drain();
 assert.deepEqual(x.calls.map(m=>m.op),['cancel']);assert.doesNotMatch(x.body(),/JS → WRITE/);
});
test('only an exact ordering survives, never text, tool fields or unrelated codes',async()=>{
 for(const extra of [{order:['JS','WRITE'],action:'send',...privateFields},{order:['JS','DIFF']},
  {order:['JS','JS']},{order:['WRITE']},{order:['JS','WRITE']}]){
  const x=fixture();x.log.add('WRITE');x.log.add('JS');x.connect({ok:true,...extra});
  x.open();x.toggle(true);await drain();clean(x.body());
  assert.equal(x.body().includes('实验排查顺序'),!extra.action&&extra.order.join()==='JS,WRITE');
  assert.deepEqual(x.calls.map(m=>m.op),['review']);
 }
});

test('marking an incident cancels a pending review and rejects a valid late order',async()=>{
 const x=fixture();x.log.add('WRITE');x.log.add('JS');
 let finish;x.connect(new Promise(resolve=>{finish=resolve}));
 x.open();x.toggle(true);await drain();
 assert.deepEqual(x.calls.map(m=>m.op),['review']);
 x.get('logMark').onclick();
 assert(x.log.incident().some(e=>e.code==='MARK'));
 finish({ok:true,order:['JS','WRITE']});await drain();x.open();await drain();
 assert.doesNotMatch(x.body(),/JS → WRITE/);
 assert.deepEqual(x.calls.map(m=>m.op),['review','cancel']);
 assert.match(x.body(),/草稿保存失败/);
});
