// MAC-COMP-D. node tests/mac-completion-experience.cjs [--json]
// Offline reporting only. No historical drafts, real keyboard, model or network.
// Compare policy results against separately captured JS -> native messages.
// Never give the editor our reference answers, IDs or explanatory backgrounds.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),file='tests/fixtures/mac-experience.json';
const text=fs.readFileSync(path.join(root,file),'utf8');
const digest=crypto.createHash('sha256').update(text).digest('hex');
assert.equal(digest,'2f75fb475b3f2a531d1e3c706a9b8aef06270ba26208abc56d0a3e2bb207fdd1','frozen sample changed');
const {positive,negative,fields}=JSON.parse(text),lines=text.split('\n');
assert.equal(new Set(positive.map(r=>r[3])).size,60);
assert.equal(new Set(negative.map(r=>r[3])).size,30);
assert.equal(new Set([...positive,...negative].map(r=>r[0])).size,90);
const compiled=require('node:child_process').execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'from completion_catalog import embed_completion',
 'names="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy context-completion".split()',
 'print(embed_completion(chr(10).join(Path("src",n+".js").read_text(encoding="utf8") for n in names),Path(".")))'
].join('\n')],{cwd:root,encoding:'utf8',maxBuffer:3*1024*1024});
const policy=vm.runInNewContext(compiled+'\nletterCompletionPolicy');
const host=new vm.Script([compiled,...['inline-completion','mac-form-fields'].map(name=>
 fs.readFileSync(path.join(root,'src',name+'.js'),'utf8'))].join('\n'));

// Minimal host model. One synthetic edit in a fresh session per case, using
// production field, title, selection, length, privacy and suffix filters.
class Area {}
class Input {}
function mount(id){
 const other=id.startsWith('doc'),single=id==='docTitle',title=single||id==='subject';
 const timers=new Map(),events=new Map(),offers=[];
 let serial=0,session,providerCalls=0;
 function listen(k,f){if(!events.has(k))events.set(k,[]);events.get(k).push(f)}
 function fire(type,props={}){for(const f of events.get(type)||[])f({type,target:field,...props})}
 function delay(f){timers.set(++serial,f);return serial}
 const form={contains:x=>x===field,querySelector:()=>field};
 const field=Object.assign(single?new Input():new Area(),{
  id,form,dataset:other?{doc:title?'title':'body'}:{},tagName:single?'INPUT':'TEXTAREA',
  ...(id==='subject'?{rows:1}:{}),type:single?'text':'textarea',maxLength:title?180:50000,
  isConnected:true,value:'',selectionStart:0,selectionEnd:0,closest:()=>null,
  matches:q=>q.startsWith('textarea'),contains:x=>x===field,getClientRects:()=>[{}],
  getBoundingClientRect:()=>({x:10,y:10,width:400,height:80}),
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
  dispatchEvent(e){
   fire(e.type);
   if(e.type==='input'){if(other)ctx.projectUI.stamp++;else ctx.revision++}
   return true;
  }
 });
 const nodes={[id]:field,[other?'docEditor':'entry']:form};
 const document={activeElement:field,addEventListener:listen,elementFromPoint:()=>field,
  body:{matches:()=>false,classList:{contains:()=>false}},documentElement:{matches:()=>false},
  querySelector:()=>null,querySelectorAll:()=>[]};
 function postMessage(m){
  if(m.op==='open')session=m.session;
  if(m.op==='suggest')offers.push(structuredClone(m));
 }
 const ctx={HTMLTextAreaElement:Area,HTMLInputElement:Input,document,Event,InputEvent:Event,
  crypto:crypto.webcrypto,addEventListener:listen,MutationObserver:class{observe(){}},
  innerWidth:900,innerHeight:700,webkit:{messageHandlers:{letterFormFields:{postMessage}}},
  $:k=>nodes[k],setTimeout:delay,clearTimeout:k=>timers.delete(k),clearInterval(){},requestAnimationFrame:delay,
  previewSync:{read:el=>el.value,composing:()=>false},formatUI:{bodyStyled:()=>false,fieldStyled:()=>false},
  photoDrafts:{checkWriter(){}},pending:0,activeSaves:0,wordSession:{},letterGuide:{},dispatchHub:{},filing:{},
  letterIdentity:Symbol(),revision:0,projectUI:{active:other,kind:fields[id],stamp:0}};
 ctx.window=ctx;host.runInNewContext(ctx);
 const bridge=ctx.letterFormFields;
 assert(ctx.letterCompletion.registerProvider({enabled(){providerCalls++;return false},suggest(){providerCalls++}}));
 return (left,right)=>{
  const prev=session,value=left+right;
  offers.length=0;ctx.letterIdentity=Symbol();field.value='';field.setSelectionRange(0,0);
  fire('click',{isTrusted:true,button:0,detail:1});
  assert(session&&session!==prev&&bridge.owns(field),'field not mounted: '+id);
  assert(bridge.apply({session,seq:1,action:'change',value,start:left.length,length:0}));
  for(let n=0;n<40&&timers.size;n++){
   const [k,f]=timers.entries().next().value;timers.delete(k);f();
  }
  assert.equal(timers.size,0);assert.equal(providerCalls,0);
  assert.equal(field.value,value);assert.equal(field.selectionStart,left.length);
  assert.equal(field.selectionEnd,left.length);assert(bridge.release(session));
  assert(offers.length<=1,'multiple offers for a single edit');
  const m=offers[0];if(!m)return null;
  assert(m.session===session&&m.seq===1&&m.start===left.length);
  assert.equal(typeof m.suffix,'string');
  const a=m.alternatives;
  assert.deepEqual(Object.keys(m).sort(),[...(a?['alternatives']:[]),'op',...(m.ranked?['ranked']:[]),'seq','session','start','suffix']);
  if(a)assert(Array.isArray(a)&&a.length>=2&&a.length<=5&&new Set(a).size===a.length);
  if(m.ranked)assert(m.ranked===true&&a&&m.suffix&&m.suffix===a[0]);
  else if(a)assert(a.every(x=>x.startsWith(m.suffix)));
  for(const x of options(m))assert(policy.validSuffix(x)&&value.length+x.length<=field.maxLength);
  return m;
 };
}
function options(m){return [...new Set([m?.suffix,...(m?.alternatives||[])].filter(Boolean))]}
require('./mac-compound-offers.cjs')(mount);
const controllers=new Map(),length=s=>Array.from(s).length;
const han=s=>Array.from(s).filter(c=>/\p{Script=Han}/u.test(c)).length;
function measure([id,field,background,left,target,right],safety){
 assert(background&&fields[field]&&left&&safety===(target===''));
 const line=lines.findIndex(s=>s.trimStart().startsWith('["'+id+'"'))+1;assert(line>0);
 if(!controllers.has(field))controllers.set(field,mount(field));
 const raw=options(policy.resolveInline(fields[field],left));
 const message=controllers.get(field)(left,right),shown=options(message),primary=message?.suffix||'';
 // Longest fully insertable reference prefix, at most one offer per row.
 // Do not credit merely sharing the first character of a longer wrong reply.
 const best=list=>list.filter(s=>target.startsWith(s)).sort((a,b)=>length(b)-length(a))[0]||'';
 const use=best(shown),direct=best([primary].filter(Boolean));
 const status=safety?(shown.length?'FAIL':'SAFE'):use?(use===target?'FULL':'PARTIAL'):shown.length?'OFF_TARGET':'NONE';
 return {id,field,at:file+':'+line,caretUTF16:left.length,safety,status,raw,rawBest:best(raw),
  shown,primary,use,chars:length(use),tabChars:length(direct),targetChars:length(target),
  bestHan:han(use),directHan:han(direct),targetHan:han(target)};
}
const pos=positive.map(r=>measure(r,false)),neg=negative.map(r=>measure(r,true));
function stats(rows){
 const count=f=>rows.filter(f).length,sum=f=>rows.reduce((n,r)=>n+f(r),0);
 return {n:rows.length,raw:count(r=>r.raw.length),rawUseful:count(r=>r.rawBest),
  offered:count(r=>r.shown.length),useful:count(r=>r.chars),full:count(r=>r.status==='FULL'),
  offTarget:count(r=>r.status==='OFF_TARGET'),directUseful:count(r=>r.tabChars),
  oneChar:count(r=>r.chars===1),bestChars:sum(r=>r.chars),directChars:sum(r=>r.tabChars),
  targetChars:sum(r=>r.targetChars),bestHan:sum(r=>r.bestHan),directHan:sum(r=>r.directHan),
  targetHan:sum(r=>r.targetHan)};
}
const failed=neg.filter(r=>r.status==='FAIL');
const report={digest,positive:stats(pos),byField:Object.fromEntries(Object.keys(fields).map(k=>[k,stats(pos.filter(r=>r.field===k))])),
 safety:{n:neg.length,raw:neg.filter(r=>r.raw.length).length,failed:failed.length,
  direct:failed.filter(r=>r.primary).length,menuOnly:failed.filter(r=>!r.primary).length},
 rows:[...pos,...neg]};
if(process.argv.includes('--json'))console.log(JSON.stringify(report,null,2));
else{
 console.log('Frozen SHA-256',digest);console.table({total:report.positive,...report.byField});
 console.log('No-offer cases',report.safety);
 for(const r of failed)console.log('FAIL',r.id,r.at,r.field,'UTF16',r.caretUTF16,r.primary?'direct':'menu',r.shown);
}
// No minimum hit rate, character gain or default acceptance requirement.
// Only explicit no-offer violations and harness/contract failures are errors.
if(failed.length)process.exitCode=1;
