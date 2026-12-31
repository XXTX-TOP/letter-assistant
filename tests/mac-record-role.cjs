'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
// Use production catalogs and the in-place form bridge, without a model or a window.
const root=require('node:path').resolve(__dirname,'..');
const packed=execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'from completion_catalog import embed_completion',
 'root=Path.cwd()',
 "names='phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy inline-completion context-completion mac-form-fields'.split()",
 "print(embed_completion('\\n'.join((root/'src'/(n+'.js')).read_text(encoding='utf8') for n in names),root))"
].join('\n')],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
const title='关于设备台账',noun='消防水泵运行记录',line='档案中有'+noun;
const nothing=()=>{},no=()=>false;
class Area extends EventTarget{
 constructor(id,form){super();Object.assign(this,{id,form,tagName:id==='body'?'TEXTAREA':'INPUT',isConnected:true,maxLength:50000,
  selectionStart:0,selectionEnd:0,value:'',dataset:{}})}
 getClientRects(){return [this.getBoundingClientRect()]}
 getBoundingClientRect(){return {x:40,y:70,width:460,height:180}}
 matches(sel){return sel.startsWith('textarea,')}
 closest(){return null}
 contains(n){return n===this}
 setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}
}
const form={contains:node=>node.form===form},body=new Area('body',form),subject=new Area('subject',form);
const messages=[],timer=new Map();
let tick=0;
const runtime={
 projectUI:{kind:'工作联系函',active:false,stamp:0},letterIdentity:1,revision:0,pending:false,activeSaves:0,
 wordSession:{},dispatchHub:{},letterGuide:{},filing:{},photoDrafts:{checkWriter:nothing},
 previewSync:{read:el=>el.value,composing:no},formatUI:{fieldStyled:no,bodyStyled:no},
 letterDocumentCenter:{state:()=>({loaded:true,active:true,home:false})},
 webkit:{messageHandlers:{letterFormFields:{postMessage:m=>messages.push(m)}}},
 innerWidth:1100,innerHeight:800,crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000001'},
 HTMLTextAreaElement:Area,Event,InputEvent:Event,MutationObserver:class{observe(){}},
 document:{activeElement:body,body:{matches:no},documentElement:{matches:no},hasFocus:()=>true,elementFromPoint:()=>body,
  querySelector:()=>null,querySelectorAll:()=>[],addEventListener:nothing},
 $:id=>({entry:form,body,subject})[id],addEventListener:nothing,requestAnimationFrame:()=>1,
 setTimeout:fn=>{timer.set(++tick,fn);return tick},clearTimeout:k=>timer.delete(k)
};
runtime.window=runtime;
subject.value=title;
const js=vm.createContext(runtime);
new vm.Script(packed,{filename:'completion-production.js'}).runInContext(js);
const {letterCompletion:source,letterFormFields:fields}=runtime;
assert.ok(fields.enterFromCenter(body));
const {session}=messages.shift(),results=[];
let seq=0,confirmed=false;
body.addEventListener('input',e=>{runtime.revision++;confirmed=fields.confirmedTail(e)});
function change(value){
 const confirmedTail=value.startsWith(body.value)&&value.length===body.value.length+1;
 confirmed=false;
 assert.ok(fields.apply({action:'change',value,seq:++seq,start:value.length,length:0,nativeFocused:true,confirmedTail,session}));
 assert.equal(confirmed,confirmedTail);
 assert.equal(timer.size,1);
}
// A single string pins the first suggestion. An array pins all choices in order.
function type(text,expected){
 const start=text.length;
 messages.length=0;
 change(text);
 const context=fields.contextFor(body);
 assert.equal(context.heading,title);
 assert.equal(context.kind,'工作联系函');
 assert.equal(context.title,false);
 const hint=source.nativeContinuation(body,start,body.maxLength-start);
 for(const run of timer.values())run();
 timer.clear();
 assert.equal(body.value,text);
 assert.equal(subject.value,title);
 const offers=messages.filter(m=>m.op==='suggest');
 assert.equal(offers.length,1);
 const [shown]=offers;
 assert.equal(shown.session,session);
 assert.equal(shown.seq,seq);
 assert.equal(shown.start,start);
 assert.equal(shown.suffix,hint?.suffix||'');
 const options=h=>h?.alternatives?Array.from(h.alternatives):h?.suffix?[h.suffix]:[];
 assert.deepEqual(options(shown),options(hint));
 const ok=Array.isArray(expected)?JSON.stringify(options(hint))===JSON.stringify(expected):shown.suffix===expected;
 results.push({text,expected,confirmed,hint,form:{seq,start,suffix:shown.suffix,alternatives:shown.alternatives},ok});
}
// Type the first paragraph one character at a time and let the last two requests settle.
for(let n=1;n<line.length-1;n++)change(line.slice(0,n));
type(line.slice(0,-1),'录');
type(line,['表']);
type(line+'表',[]);
type(line+'\n请调取',noun);
type(line+'\n请调取消防','水泵运行记录');
type(line+'\n请调取'+noun,[]);
type('台账包括配电柜运行记录',['表']);
type('台账列有配电柜运行记录、'+noun,['表']);
type('存档资料：'+noun,['表']);
type('请归档'+noun,['表']);
type('请保存'+noun,['表']);
type('档案中有消防水泵维保记录',[]);
type('水泵记录','供水压力');
type('消防水泵记录','供水压力');
type('水泵房，请记录','供水压力');
type('请记录供水压','力');
type('档案中有消防水泵运行时请记录','供水压力');
type('设备台账已协调取消\n请调取消防',[]);
const failed=results.filter(r=>!r.ok).length;
console.log(JSON.stringify({title,total:results.length,failed,results},null,2));
assert.equal(failed,0,'record role or continuation mismatch');
