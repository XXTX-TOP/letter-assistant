'use strict';
const A=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const sha=b=>createHash('sha256').update(b).digest('hex');
const unique=a=>[...new Set(a)];
const files=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion',
  'completion-policy','adaptive-completion','inline-completion','context-completion','semantic-completion',
  'mac-native-body','mac-form-fields'].map(x=>x+'.js');
const cleanEnv=()=>({PATH:process.env.PATH,LANG:'en_US.UTF-8',LC_ALL:'C',GIT_NO_LAZY_FETCH:'1',
  GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0',GIT_PAGER:'cat'});
function compile(root){
  const read=p=>fs.readFileSync(path.join(root,p),'utf8');
  const build=read('build.py'),sequence=build.slice(build.indexOf("'phrase-index.js'"),build.indexOf("html='\\n'.join"));
  A.deepEqual([...sequence.matchAll(/'([^']+\.js)'/g)].map(m=>m[1]),files,'review changed bundle order');
  const sw=read('packaging/NativeFormControl.swift');
  // Stop for a new contract review on any Swift host change. This is a JS
  // eligibility proxy and cannot simulate TextKit placement or visual latency.
  A.equal(sha(sw),'d1a6e6002a1e5e4035e3575a978c3cbd91709a8fc532401f2089bbca6410bdb9','review changed host');
  const py=['import sys','from pathlib import Path','sys.path.insert(0,str(Path.cwd()))',
      'from completion_catalog import embed_completion','sys.stdout.buffer.write(embed_completion(sys.stdin.buffer.read().decode("utf-8"),Path(".")).encode("utf-8"))'].join('\n');
  const source=execFileSync('python3',['-IB','-c',py],{cwd:root,env:cleanEnv(),
    maxBuffer:32*1024*1024,input:files.map(f=>read('src/'+f)).join('\n'),encoding:'utf8'});
  const script=new vm.Script(source,{filename:'embedded-mac-completion.js'});
  const documentCatalog=require(path.join(root,'src/catalog.js'));
  const projectDocs=require(path.join(root,'src/project.js'));
  A.equal(projectDocs.schema.title,180); A.equal(projectDocs.schema.body,50000);
  A.match(read('src/header.html'),/<textarea id="subject"[^>]*maxlength="180"/);
  A.match(read('src/header.html'),/<textarea id="body"[^>]*maxlength="50000"/);
  A.match(read('src/project-panel.html'),/<input data-doc="title" id="docTitle"/);
  A.match(read('src/project-panel.html'),/<textarea data-doc="body" id="docBody"/);
  return {evidence:{source:sha(source),files,swift:sha(sw),build:sha(build)},
   editor:row=>editor(script,{documentCatalog,projectDocs},row)};
}
function clock(){
  let now=0,n=0; const tasks=new Map();
  function add(fn,delay=0,...args){
    const id=++n;tasks.set(id,{due:now+Math.max(0,Number(delay)||0),fn:()=>fn(...args)});return id;
  }
  async function settle(){
    for(let i=0;i<200;i++){
      await new Promise(resolve=>setImmediate(resolve));
      if(!tasks.size)return;
      const [id,job]=[...tasks].sort((a,b)=>a[1].due-b[1].due||a[0]-b[0])[0];
      tasks.delete(id);now=job.due;job.fn();
    }
    throw Error('unbounded synthetic event queue');
  }
  const clear=id=>tasks.delete(id);
  return {settle,wiring:{setTimeout:add,clearTimeout:clear,requestAnimationFrame:fn=>add(()=>fn(now),16),
    cancelAnimationFrame:clear,queueMicrotask,clearInterval:clear}};
}
// NativeFormControl.swift FormSuggestion.reply/offer, FormOffer.insertion/
// clickedSuffix. A new field has no choice history. Never infer Tab from row 1.
function eligible(message,request){
  const {session,seq,start,value,limit}=request;
  if(message.session!==session||message.seq!==seq||message.start!==start||typeof message.suffix!=='string')return {state:'unrelated'};
  const fits=s=>typeof s==='string'&&s.length<=Math.min(64,limit-value.length)&&
    !/[^\u3400-\u9fff，。；：！？、（）《》“”‘’…—]/u.test(s);
  const {suffix,alternatives,ranked}=message;
  if(!fits(suffix))return {state:'invalid'};
  if(!Object.hasOwn(message,'alternatives')){
    if(Object.hasOwn(message,'ranked'))return {state:'invalid'};
    if(!suffix)return {state:'withdrawn'};
    return {state:'offered',primary:suffix,menu:[suffix]};
  }
  if(!Array.isArray(alternatives)||alternatives.length<2||alternatives.length>5||
     !alternatives.every(x=>x&&fits(x))||unique(alternatives).length!==alternatives.length)return {state:'invalid'};
  if(Object.hasOwn(message,'ranked')?ranked!==true||!suffix||alternatives[0]!==suffix:
        !alternatives.every(x=>x.startsWith(suffix)))return {state:'invalid'};
  return {state:'offered',primary:suffix,menu:alternatives};
}
function parse(sent,request,mode,beforeIntervention){
  const wire=[],late=[],seen=[];
  let current=null,closed=false,conflict=false;
  for(const [i,m] of sent.entries()){
    if(m.op==='invalidate'){
      if(m.session===request.session){current=null;closed=true}
      wire.push({state:'invalidate'}); continue;
    }
    A.equal(m.op,'suggest','unrecognized bridge event');
    const o=eligible(m,request),freshUndo=mode==='undo'&&m.seq===request.seq+1&&m.session===request.session;
    wire.push({...o,seq:m.seq,start:m.start,before:i<beforeIntervention,freshUndo,
     raw:{suffix:m.suffix,alternatives:m.alternatives,ranked:m.ranked}});
    if(o.state==='unrelated'){
      if(!freshUndo&&(m.suffix||m.alternatives?.length))late.push({seq:m.seq,start:m.start,suffix:m.suffix,alternatives:m.alternatives});
      continue;
    }
    if(o.state!=='offered'){current=null;closed=true;continue}
    if(mode!=='direct'&&i>=beforeIntervention)late.push(o);
    if(closed)continue;
    if(current&&JSON.stringify(o)!==JSON.stringify(current)){current=null;closed=true;conflict=true;continue}
    current=o;seen.push(...[o.primary,...o.menu].filter(Boolean));
  }
  const primary=current?.primary||'',menu=current?.menu||[];
  const visible=unique([primary,...menu].filter(Boolean));
  // A pending cancellation makes the *old* request ineligible. A response
  // nevertheless emitted for that request afterwards is audited separately.
  return {primary,menu,visible,seen:unique(seen),late,wire,conflict,
          malformed:wire.filter(x=>x.state==='invalid').length};
}
function editor(script,models,row){
  const {kind,surface,left,subject}=row;
  const other=kind!=='工作联系函';
  A.ok(models.documentCatalog.items.has(kind),'unknown kind');
  A.ok(['title','body'].includes(surface)&&!!left);
  const initial=Array.from(left).slice(0,-1).join('');
  const {settle,wiring}=clock(),events={},messages=[],plain={matches:()=>false},nodes={};
  let seq=0,context;
  class Input{
    matches(selector){return selector.startsWith('textarea,input')||this.tagName==='TEXTAREA'&&selector==='textarea'}
    closest(){return null}
    getClientRects(){return [this.getBoundingClientRect()]}
    getBoundingClientRect(){return {x:15,y:this.field==='title'?10:95,width:700,height:this.field==='title'?48:300}}
    contains(el){return this===el}
    dispatchEvent(e){if(e.type==='input'){if(other)context.projectUI.stamp++;else context.revision++}return true}
    setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}
  }
  class Area extends Input{}
  const form={contains:el=>el?.form===form,querySelector:selector=>form.elements.find(e=>selector==='[data-doc="'+e.dataset.doc+'"]')||null};
  nodes[other?'docEditor':'entry']=form;
  function field(key,value){
    const title=key==='title',multiline=!(other&&title);
    const id=title?(other?'docTitle':'subject'):(other?'docBody':'body');
    const el=Object.assign(multiline?new Area():new Input(),{field:key,id,form,dataset:other?{doc:key}:{},
      type:multiline?'textarea':'text',tagName:multiline?'TEXTAREA':'INPUT',isConnected:true,hidden:false,
      value,selectionStart:value.length,selectionEnd:value.length,maxLength:models.projectDocs.schema[key]});
    nodes[id]=el;return el;
  }
  const header=field('title',surface==='title'?initial:subject),body=field('body',surface==='body'?initial:'');
  form.elements=[header,body];
  const target=surface==='title'?header:body;
  const document={body:plain,documentElement:plain,hidden:false,activeElement:target,
    elementFromPoint:()=>target,querySelector:()=>null,querySelectorAll:()=>[],
    addEventListener:(k,fn)=>(events[k]??=[]).push(fn)};
  const fire=(name,extra={})=>{for(const fn of events[name]||[])fn({target,type:name,isTrusted:true,...extra})};
  context=vm.createContext({...models,...wiring,document,innerWidth:1200,innerHeight:800,addEventListener(){},
    MutationObserver:class{observe(){}},crypto:{randomUUID:()=> 'a543edca-61f5-4fc2-940f-ed4ee14b7182'},
    HTMLInputElement:Input,HTMLTextAreaElement:Area,Event,InputEvent:Event,
    webkit:{messageHandlers:{letterFormFields:{postMessage:m=>messages.push(structuredClone(m))}}},
    $:id=>nodes[id]||null,letterIdentity:Symbol('draft'),revision:0,activeSaves:0,pending:false,
    projectUI:{active:other,kind,stamp:0},photoDrafts:{busy:false,checkWriter(){}},
    formatUI:{bodyStyled:()=>false,fieldStyled:()=>false},previewSync:{composing:el=>!!el?.marked,read:el=>el.value},
    wordSession:{},dispatchHub:{},letterGuide:{},filing:{}});
  context.window=context;script.runInContext(context);
  fire('click',{button:0,detail:1});
  A.equal(messages.length,1); const open=messages[0];
  A.equal(open.op,'open'); A.equal(open.value,initial); A.equal(open.start,initial.length); A.equal(open.length,0);
  A.equal(open.limit,target.maxLength);A.equal(open.kind,target===header&&other?'text':'multiline');
  const {session,limit}=open,api=context.letterFormFields;
  A.ok(session&&api.owns(target),'field not bound');
  A.equal(api.contextFor(target)?.title,surface==='title');A.equal(api.contextFor(target)?.kind,kind);
  function commit(value){
    const request={session,seq:++seq,value,start:value.length,length:0,action:'change',nativeFocused:true};
    A.equal(api.apply(request),true,'native commit rejected');
    return {...request,limit};
  }
  return async (value,mode='direct')=>{
    const from=messages.length,request=commit(value),before=messages.length-from;
    let expected=value,start=value.length,end=start;
    switch(mode){
      case 'direct':break;
      case 'marked': target.marked=true;fire('compositionstart',{isComposing:true,data:''});break;
      case 'blur':document.activeElement=null;fire('focusout');break;
      case 'selection':start--;target.setSelectionRange(start,end);fire('selectionchange');break;
      case 'cancel':A.equal(api.cancelHint(session,seq),true);break;
      case 'switch':context.letterIdentity=Symbol('new-draft');break;
      case 'undo':expected=initial;start=end=initial.length;commit(initial);break;
      default:throw Error('unrecognized intervention');
    }
    await settle();
    A.equal(target.value,expected,'unaccepted suggestion changed text');
    A.equal(target.selectionStart,start,'unexpected selection start');A.equal(target.selectionEnd,end,'unexpected selection end');
    if(surface==='body')A.equal(header.value,subject,'unexpected title edit');
    if(mode==='direct'){
      A.equal(document.activeElement,target);A.equal(api.owns(target),true);
      A.equal(api.contextFor(target)?.title,surface==='title');A.equal(api.contextFor(target)?.kind,kind);
    }
    return parse(messages.slice(from),request,mode,before);
  };
}
module.exports={compile,eligible,parse,sha,unique,cleanEnv};
