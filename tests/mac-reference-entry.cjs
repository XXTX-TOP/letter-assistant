'use strict';
// Only the form, host and event loop are stand-ins. Exercise the packaged
// dictionaries, entry point, fallback and outgoing message together.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const parts=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion',
 'completion-policy','adaptive-completion','inline-completion','context-completion','semantic-completion',
 'mac-native-body','mac-form-fields'];
const script=new vm.Script(execFileSync('python3',['-B','-c',
 'from completion_catalog import embed_completion; from pathlib import Path; import sys; print(embed_completion(sys.stdin.read(),Path(".")))'],
 {cwd:root,encoding:'utf8',maxBuffer:12*1024*1024,
  input:parts.map(name=>fs.readFileSync(path.join(root,'src',name+'.js'),'utf8')).join('\n')}),
 {filename:'mac-completion.js'});

function editor(initial='',prepareCore){
 const events={},messages=[],timers=new Map();
 const plain={matches:()=>false};
 class TextArea{
  matches(selector){return selector.startsWith('textarea')}
  closest(){return null}
  getClientRects(){return [this.getBoundingClientRect()]}
  getBoundingClientRect(){return {x:5,y:5,width:500,height:260}}
  contains(el){return el===this}
  dispatchEvent(e){if(e.type==='input')ctx.revision++;return true}
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}
 }
 const body=Object.assign(new TextArea(),{id:'body',dataset:{},tagName:'TEXTAREA',type:'textarea',isConnected:true,
  maxLength:50000,value:initial,selectionStart:initial.length,selectionEnd:initial.length,form:{contains:x=>x===body}});
 const document={body:plain,documentElement:plain,hidden:false,activeElement:body,querySelector:()=>null,
  querySelectorAll:()=>[],elementFromPoint:()=>body,addEventListener:(name,fn)=>(events[name]??=[]).push(fn)};
 let seq=0,token=0;
 const ctx=vm.createContext({
  document,addEventListener(){},innerWidth:1200,innerHeight:800,MutationObserver:class{observe(){}},
  crypto:{randomUUID:()=> 'test-session'},HTMLTextAreaElement:TextArea,Event,InputEvent:Event,requestAnimationFrame:()=>1,
  setTimeout(fn){timers.set(++token,fn);return token},clearTimeout:id=>timers.delete(id),
  webkit:{messageHandlers:{letterFormFields:{postMessage:m=>messages.push(m)}}},
  $:id=>id==='entry'?body.form:id==='body'?body:null,letterIdentity:'draft',revision:0,activeSaves:0,pending:false,
  projectUI:{active:false,kind:'工作联系函',stamp:0},photoDrafts:{busy:false,checkWriter(){}},
  formatUI:{bodyStyled:()=>false,fieldStyled:()=>false},previewSync:{composing:()=>false,read:el=>el.value},
  wordSession:{},dispatchHub:{},letterGuide:{},filing:{}
 });
 ctx.window=ctx;
 prepareCore?.(ctx);
 script.runInContext(ctx);
 for(const fn of events.click)fn({isTrusted:true,button:0,detail:1,target:body});
 assert.equal(messages[0]?.op,'open');
 const {session}=messages[0],api=ctx.letterFormFields;
 function flush(){for(const [id,fn] of timers){timers.delete(id);fn()}}
 function change(value,start=value.length,wait=true){
  const first=messages.length;
  assert.equal(api.apply({session,seq:++seq,value,start,length:0,action:'change',nativeFocused:true}),true);
  if(wait)flush();
  assert.equal(body.value,value,'unaccepted hints must not edit the document');
  assert.equal(body.selectionStart,start);
  assert.equal(body.selectionEnd,start);
  const sent=messages.slice(first);
  assert.ok(sent.length<=1);
  const m=sent[0];
  if(m){
   assert.deepEqual([m.op,m.session,m.seq,m.start],['suggest',session,seq,start]);
   if(m.ranked)assert.equal(m.alternatives[0],m.suffix);
  }
  return m;
 }
 return {change,flush,messages,body,cancel:n=>api.cancelHint(session,n)};
}
function walk(term,action='请调取'){
 const e=editor(),history='档案中有'+term+'。\n';
 e.change(history);
 for(let n=0;n<term.length;n++){
  const text=history+action+term.slice(0,n);
  assert.equal(e.change(text)?.suffix,term.slice(n),text);
 }
}
function noHint(m){
 assert.ok(!m||m.suffix===''&&!m.alternatives,'unexpected offer '+JSON.stringify(m));
}
test('follow the previous record through each committed prefix',()=>{
 for(const term of ['消防水泵运行记录','消防巡检记录','消毒记录','清洗消毒记录','消毒台账'])walk(term);
});
test('keep both named records until a committed character resolves the choice',()=>{
 for(const terms of [['消毒记录','消杀记录'],['消杀记录','消毒记录']]){
  const history='档案中有'+terms.join('和')+'。\n',e=editor(history),text=history+'请调取消';
  const m=e.change(text);
  assert.deepEqual([...(m?.alternatives??[])].sort(),['杀记录','毒记录'].sort());
  assert.equal(e.change(text+terms[0][1])?.suffix,'记录');
 }
});
test('recognise shorter public record names, not arbitrary substrings',()=>{
 for(const [full,short] of [
  ['备用钥匙领用登记表','钥匙领用登记表'],['生活水箱清洗消毒记录','水箱清洗消毒记录'],
  ['生活水箱清洗消毒记录','消毒记录'],['车行道闸运行记录','道闸运行记录'],['排烟风机调试记录','风机调试记录']
 ]){
  const h='档案中有'+full+'。\n',e=editor(h);
  assert.equal(e.change(h+'请调取')?.suffix,full);
  for(let i=1;i<short.length;i++){
   const text=h+'请调取'+short.slice(0,i);
   assert.equal(e.change(text)?.suffix,short.slice(i),text);
  }
 }
 const both='档案中有生活水箱清洗消毒记录和水箱维修记录。\n请调取水箱';
 assert.equal(editor().change(both)?.suffix,'维修记录');
 for(const text of ['现有资料包括清洗消毒记录。\n请调取洗','档案中有备用钥匙领用登记表。\n请调取匙',
  '档案中有备用钥匙领用登记表。\n请勿调取钥匙','本次安排清洗消毒。\n请调取消毒'])noHint(editor().change(text));
});
test('the history reader preserves 取消 after 协调 or 空调',()=>{
 const ref=vm.runInNewContext(fs.readFileSync(path.join(root,'src/mac-reference-continuation.js'),'utf8')+'\nmacReferenceContinuation');
 for(const history of ['请协调取消防水工程施工记录的报送要求。','空调取消防水工程的额外检查。']){
  assert.equal(ref.suggest({history,clause:'请查阅'}).length,0);
 }
 assert.equal(ref.suggest({history:'请协助调取消防巡检记录。',clause:'请查阅'})[0],'消防巡检记录');
});
test('a neutral records request must not infer a fault in the equipment name',()=>{
 for(const [lead,term] of [['档案里有','消防水泵运行记录'],['技术资料包括','电梯限速器校验报告'],['台账内有','备用钥匙领用登记表']]){
  const h=lead+'《'+term+'》。\n',e=editor(h);
  const m=e.change(h+'请');
  assert.deepEqual([...(m?.alternatives??[])],['查阅'+term,'核对'+term]);
  assert.equal(e.change(h+'请协助')?.suffix,'查阅'+term);
  assert.equal(e.change(h+'请协助调')?.suffix,'取'+term);
  assert.equal(e.change(h+'请协助调取')?.suffix,term);
  noHint(e.change(h+'请勿调取'));
 }
 const ref=vm.runInNewContext(fs.readFileSync(path.join(root,'src/mac-reference-continuation.js'),'utf8')+'\nmacReferenceContinuation');
 const record='档案中有消防水泵运行记录。';
 for(const history of ['档案中有消防水泵。',record+'\n本次已取消。',record+'\n另就门禁。',record+'\n联系人为王某。',
  '现场出现漏水，'+record,record+'\n出现渗漏。'])assert.equal(ref.suggest({history,clause:'请'}).length,0);
 assert.equal(ref.suggest({history:record,clause:'请',room:2}).length,0);
});
test('no revival after withdrawal, a new subject or a private field',()=>{
 const h='档案中有消防水泵运行记录。\n';
 for(const text of ['请协调取消','空调取消','请勿调取消防','本次申请已撤回。\n请调取',
  '另就电梯限速器校验报告。\n请调取消','联系人为王某。\n请调取消'])noHint(editor(h).change(h+text));
 for(const noun of ['消毒剂领用量','清洗消毒安排'])noHint(editor().change('现场涉及'+noun+'。\n请调取消'));
});
test('cancel pending work, ignore stale cancellation and preserve the following paragraph',()=>{
 const h='档案中有消防水泵运行记录。\n',right='\n另有电梯校验报告。',e=editor(h+right);
 const one=h+'请调取',two=one+'消',three=two+'防';
 e.change(one+right,one.length,false);
 assert.equal(e.cancel(1),true);
 e.flush();
 assert.equal(e.messages.length,1);
 e.change(two+right,two.length,false);
 assert.equal(e.cancel(1),false);
 const m=e.change(three+right,three.length);
 assert.equal(m?.suffix,'水泵运行记录');
 assert.equal(e.messages.length,2);
 assert.equal(e.cancel(m.seq),true);
 noHint(e.messages.at(-1));
 assert.equal(e.body.value,three+right);
});
test('an actual retrieval keeps its action boundary, including partial 消火栓',()=>{
 walk('消火栓测试记录');
});
test('a modifier or addressee before 调取 does not change it to 取消',()=>{
 for(const action of ['请及时调取','请贵单位调取','请各部门调取','请配合调取'])walk('消防水泵运行记录',action);
});
test('the final 记录 in the requested record is not an instruction to take readings',()=>{
 const h='档案中有消防水泵运行记录。\n',e=editor(h);
 assert.equal(e.change(h+'请调取消防水泵运行记')?.suffix,'录');
 noHint(e.change(h+'请调取消防水泵运行记录'));
});
test('a completed request does not repeat its verb via a word fallback',()=>{
 const h='本次交付涉及承接查验问题清单。\n',e=editor(h);
 assert.equal(e.change(h+'请更新承接查验问题清')?.suffix,'单');
 noHint(e.change(h+'请更新承接查验问题清单'));
});
test('a single 先 or 再 belongs to the retrieval, not to a cancellation',()=>{
 const h='档案中有消防水泵运行记录。\n';
 for(const lead of ['请先','请再']){
  const e=editor(h),stem=h+lead+'调取';
  assert.equal(e.change(stem)?.suffix,'消防水泵运行记录');
  assert.equal(e.change(stem+'消')?.suffix,'防水泵运行记录');
  assert.equal(e.change(stem+'消防水泵')?.suffix,'运行记录');
  noHint(e.change(stem+'消防水泵运行记录'));
  for(const stop of ['取消','协调取消','不要调取消防'])noHint(editor(h).change(h+lead+stop));
 }
});

if(process.argv.includes('--hosted-core')){
 require('./hosted-only.cjs');
 test('Rust indexes coexist in one actual form bridge before and after idle',async()=>{
  const crypto=require('node:crypto');
  const bytes=fs.readFileSync(path.join(root,'src/rust/document.wasm'));
  const source=fs.readFileSync(path.join(root,'src/document-core.js'),'utf8')
   .replace('%%DOCUMENT_WASM%%',bytes.toString('base64'))
   .replace('%%DOCUMENT_DIGEST%%',crypto.createHash('sha256').update(bytes).digest('hex'));
  const built=[],seen={},instances=[];
  let ctx;
  const control=editor(),tested=editor('',env=>{
   ctx=env;
   env.crypto.subtle=crypto.webcrypto.subtle;
   env.from64=s=>Buffer.from(s,'base64');
   env.requestIdleCallback=setImmediate;
   env.WebAssembly={Module:WebAssembly.Module,compile:WebAssembly.compile,Instance:class{
    constructor(module){
     const api=new WebAssembly.Instance(module).exports;
     instances.push(api);
     this.exports={...api};
     for(const key of ['build_index','stems','cue','lookup','phrase','sentence']){
      this.exports[key]=(...args)=>{
       if(key==='build_index')built.push(args[0]);
       seen[key]=(seen[key]||0)+1;
       return api[key](...args);
      };
     }
    }
   }};
   vm.runInContext(source,env);
  });
  const core=vm.runInContext('letterDocumentCore',ctx);
  const query=()=>vm.runInContext(`[
   letterGeneralOfficeLexicon.resolve('消防联动控制'),
   letterOriginalOfficeCompletion.matchPhrase('函','请协助核实相关'),
   letterCompletionPolicy.resolve('工作联系函','烦请贵单位协助核实')
  ]`,ctx);
  const first=JSON.stringify(query());
  const inputs=['档案中有消防水泵运行记录。\n请先调取消','请协助核实相关',
   '现场电梯出现异响。请提供','园区将分区消杀。请提前告知','本次议题涉及业态调整。请整理发言',
   '涉及电梯，请核对','请协调取消本次会议','账号信息请核实','请核实消防联动控制','关于会务服务，请提供'];
  const replay=()=>{
   for(const input of inputs)assert.equal(JSON.stringify(tested.change(input)),JSON.stringify(control.change(input)),input);
  };
  replay();
  await core.prepare();
  await new Promise(r=>setImmediate(()=>setImmediate(r)));
  replay();
  assert.equal(instances.length,1);
  assert.deepEqual(built.sort(),[0,1,2,3,4]);
  assert.equal(query()[0]?.suffix,'盘');
  assert.equal(query()[2]?.suffix,'相关情况。');
  const api=instances[0];
  const clean=()=>assert(new Uint16Array(api.memory.buffer,api.input(),api.capacity()).every(x=>!x));
  clean();
  const persistent=new Uint8Array(api.memory.buffer,api.input()+api.capacity()*2);
  const reference=Buffer.from(persistent);
  assert.equal(core.characters('甲𠮷乙 '.repeat(8000)),24000);
  const zip=Buffer.alloc(131079,71);
  assert.equal(core.crc(zip,-1),~require('node:zlib').crc32(zip));
  assert.equal(JSON.stringify(query()),first);
  replay();
  clean();
  assert(reference.equals(persistent));
  for(const key of ['stems','cue','lookup','phrase','sentence'])assert(seen[key],key);
  console.log('PASS shared Rust form entry, text, CRC and unchanged input',seen);
 });
}
