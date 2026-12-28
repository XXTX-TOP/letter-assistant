'use strict';
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const parts=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion',
 'completion-policy','adaptive-completion','inline-completion','context-completion','semantic-completion',
 'mac-native-body','mac-form-fields'];
const merged=parts.map(name=>fs.readFileSync('src/'+name+'.js','utf8')).join('\n');
const script=new vm.Script(execFileSync('python3',['-B','-c',
 'from completion_catalog import embed_completion; from pathlib import Path; import sys; print(embed_completion(sys.stdin.read(),Path(".")))'],
 {encoding:'utf8',maxBuffer:12*1024*1024,
  input:merged}),
 {filename:'mac-completion.js'});
async function editor(initial=''){
 const events={},messages=[],timers=new Map();
 const plain={matches:()=>false,classList:{contains:()=>false}};
 class TextArea{
  matches(selector){return selector.startsWith('textarea')}
  closest(){return null}
  getClientRects(){return [this.getBoundingClientRect()]}
  getBoundingClientRect(){return {x:5,y:5,width:500,height:260}}
  contains(el){return el===this}
  dispatchEvent(e){if(e.type==='input')ctx.revision++;return true}
  setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}
  setRangeText(s,a,b){this.value=this.value.slice(0,a)+s+this.value.slice(b)}
 }
 const body=Object.assign(new TextArea(),{id:'body',dataset:{},tagName:'TEXTAREA',type:'textarea',isConnected:true,
  maxLength:50000,value:initial,selectionStart:initial.length,selectionEnd:initial.length,form:{contains:x=>x===body}});
 const document={body:plain,documentElement:plain,hidden:false,activeElement:null,querySelector:()=>null,
  querySelectorAll:()=>[],elementFromPoint:()=>body,addEventListener:(name,fn)=>(events[name]??=[]).push(fn),
  createElement(){return {addEventListener(){},setAttribute(){}}}};
 let seq=0,token=0;
 const ctx=vm.createContext({
  document,ready:()=>true,addEventListener(){},innerWidth:1200,innerHeight:800,MutationObserver:class{observe(){}},
  crypto:{randomUUID:()=> 'test-session'},HTMLTextAreaElement:TextArea,Event,InputEvent:Event,requestAnimationFrame:()=>1,
  setTimeout(fn){timers.set(++token,fn);return token},clearTimeout:id=>timers.delete(id),
  webkit:{messageHandlers:{letterFormFields:{postMessage:m=>messages.push(m)},nativeBody:{postMessage:async()=>true}}},
  $:id=>id==='entry'?body.form:id==='body'?body:['count','docCount'].includes(id)?{before(){}}:null,letterIdentity:'draft',revision:0,activeSaves:0,pending:false,
  projectUI:{active:false,kind:'工作联系函',stamp:0},photoDrafts:{busy:false,checkWriter(){}},
  formatUI:{bodyStyled:()=>false,fieldStyled:()=>false},previewSync:{composing:()=>false,read:el=>el.value},
  wordSession:{},dispatchHub:{},letterGuide:{},filing:{}
 });
 ctx.window=ctx;
 script.runInContext(ctx);
 const api=ctx.letterNativeBody;
 assert(await api.openCurrent());
 assert.equal(ctx.letterFormFields.owns(body),false);
 return (inserted,want)=>{
   let n=body.value.length;
   const d={id:1,key:'edit',baseRevision:seq,revision:++seq,beforeLength:n,length:n+inserted.length,location:n,removed:'',inserted,start:n+inserted.length,count:0};
   const packet=api.applyWithOffer(d);
   assert.equal(ctx.revision,seq);assert.equal(body.value.length,d.length);
   assert.equal(ctx.letterFormFields.owns(body),false);
   assert.equal(ctx.letterFormFields.contextFor(body),null);assert.equal(messages.length,0);
   if(want)assert.equal(packet[1]?.suffix,want);else assert.equal(packet,true);
 };
}
(async()=>{
 const ask=await editor('合成稿。\n'.repeat(42)+'档案中有消防水泵运行记录。\n请先调取');
 ask('消','防水泵运行记录');ask('防','水泵运行记录');ask('水泵','运行记录');ask('运行记录',null);
 (await editor('档案中有消防水泵运行记录。\n请勿调取'))('消',null);
 (await editor('档案中有消防水泵运行记录。\n请协调取'))('消',null);
 console.log('PASS actual packaged resolver, synthetic WebKit field and synchronous native ownership');
})().catch(e=>{console.error(e);process.exitCode=1});
