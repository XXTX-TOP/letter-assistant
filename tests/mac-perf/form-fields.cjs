// Synthetic, capability-gated bridge checks. No WebView, real files or UI.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('src/mac-form-fields.js','utf8');
const {dateOK,levels}=require('../../src/letter.js');
vm.runInNewContext(source,{});
function fixture(withInline=false){
 const messages=[],events=[],frames=[],listeners={},later=[];
 function on(type,fn){(listeners[type]??=[]).push(fn)}
 function fire(type,target,attrs={}){
  const event={target,type,isTrusted:true,button:0,detail:1,preventDefault(){this.defaultPrevented=true},
   stopImmediatePropagation(){this.stopped=true},...attrs};
  for(const fn of listeners[type]||[])fn(event);
  return event;
 }
 const nodes={},form=id=>nodes[id]={id,elements:[],contains:el=>el.form===nodes[id],
  querySelector:selector=>nodes[id].elements.find(el=>Object.entries(el.dataset).some(([k,v])=>selector==='[data-'+k+'="'+v+'"]'))};
 const entry=form('entry'),project=form('docEditor');
 const document={body:{matches:()=>!!ctx.reading},documentElement:{matches:()=>false},addEventListener:on,
  querySelector:()=>ctx.modal,querySelectorAll:()=>[],elementFromPoint:()=>ctx.hit};
 const ctx={document,crypto,letterTools:{levels,dateOK},Event,InputEvent:Event,innerWidth:1024,innerHeight:720,
  webkit:{messageHandlers:{letterFormFields:{postMessage:m=>messages.push(m)}}},
  addEventListener:on,MutationObserver:class{observe(){}},requestAnimationFrame:f=>frames.push(f),
  removeEventListener(type,fn){listeners[type]=(listeners[type]||[]).filter(f=>f!==fn)},clearTimeout(){},
  setTimeout:f=>later.push(f),queueMicrotask:f=>later.push(f),
  $:id=>nodes[id],previewSync:{read:el=>el.value,composing:el=>!!el?.marked},
  formatUI:{bodyStyled:()=>!!ctx.styles,fieldStyled:()=>false},photoDrafts:{checkWriter(){if(ctx.conflict)throw Error()}},dispatchHub:{},letterGuide:{},filing:{},wordSession:{},
  pending:0,activeSaves:0,letterIdentity:Symbol(),revision:1,projectUI:{kind:'工作联系函',stamp:0,active:false}};
 function element(id,value='甲𠮷乙',attrs={}){
  const el={id,form:entry,isConnected:true,tagName:'INPUT',type:'text',value,dataset:{},selectionStart:1,selectionEnd:3,
   maxLength:90,tabIndex:0,y:100,getClientRects(){return this.hidden?[]:[{}]},
   getBoundingClientRect(){return {x:20,y:this.y,width:220,height:38}},
   matches(selector){return selector.startsWith(':')?!!this.disabled||!!this.readOnly:
    ['text','textarea','date','radio'].includes(this.type)},
   closest(selector){
    if(selector==='#entry'||selector==='#docEditor')return selector==='#'+this.form.id?this.form:null;
    if(selector.includes('radiogroup'))return this.group;
    if(selector==='#materials .item')return this.material;return selector===this.container?{}:null},
   contains(hit){return hit===this},focus(){document.activeElement=this;ctx.hit=this;fire('focusin',this)},
   scrollIntoView(){},setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b},
   dispatchEvent(event){
    events.push([event.type,this.value,this.selectionStart,this.selectionEnd]);
    if(event.type==='beforeinput')this.before?.();
    if(event.type==='input'){
     if(this.form===entry)ctx.revision++;else ctx.projectUI.stamp++;
     if(this.onInput)Object.defineProperty(event,'target',{value:this,configurable:true});
     this.onInput?.(event);
    }
    if(event.type==='blur'&&id==='seq')this.value=this.value.padStart(3,'0');
    return true;
   },...attrs};
  el.form.elements.push(el);
  if(id)nodes[id]=el;
  return el;
 }
 const click=(el,props)=>{ctx.hit=el.group||el;return fire('click',el,props)};
 const tick=()=>{while(later.length)later.shift()();while(frames.length)frames.shift()()};
 if(withInline){
  Object.assign(ctx,{HTMLTextAreaElement:class{},window:{addEventListener:on},clearTimeout(){},clearInterval(){}});
  document.body.classList={contains:()=>false};
  // Deliberately deliver cancelled timers too. A stale callback must be harmless.
  const controller=fs.readFileSync('src/inline-completion.js','utf8');
  vm.runInNewContext(inline,ctx);
  const count=listeners.input.length;
  vm.runInNewContext(controller,ctx);
  assert.equal(listeners.input.length,count);
  ctx.modelCalls=0;
  ctx.letterCompletion.registerProvider({enabled(){ctx.modelCalls++;return true},suggest(){ctx.modelCalls++}});
 }
 vm.runInNewContext(source,ctx);vm.runInNewContext(source,ctx);
 const send=(m={})=>ctx.letterFormFields.apply({session:messages.findLast(x=>x.op==='open')?.session,
  action:'change',seq:1,value:'甲新乙',start:2,length:0,...m});
 return {ctx,events,element,fire,click,tick(){tick();if(withInline)assert.equal(ctx.modelCalls,0)},messages,send,entry,project};
}
// A trip through the native document centre may retain the one original
// text editor. A matching string is not permission to reuse it elsewhere.
for(const mode of ['resume','new','identity','revision','field','text','conflict','marked','changedFocus']){
 const t=fixture(),api=t.ctx.letterFormFields;
 let home=false;
 t.ctx.letterDocumentCenter={state:()=>({home,loaded:true,active:true})};
 const el=t.element('body','设备台',{tagName:'TEXTAREA',type:'textarea',maxLength:50000,selectionStart:3,selectionEnd:3});
 el.focus();t.click(el);
 assert(t.send({value:'设备台账',start:4}));
 const session=t.messages[0].session;
 assert.equal(api.beginCenter(),el);
 assert.equal(t.messages.at(-1).op,'pauseCenter');
 assert.equal(t.messages.at(-1).seq,1);
 home=true;t.ctx.document.hidden=true;t.fire('scroll',el);t.tick();
 assert.equal(t.messages.at(-1).op,'pauseCenter');
 assert.equal(api.contextFor(el),null);
 assert.equal(t.send({seq:2,value:'拒绝',start:2}),false);
 assert.equal(el.value,'设备台账');
 api.endPDF();t.tick();assert.equal(t.messages.at(-1).op,'pauseCenter');
 home=false;t.ctx.document.hidden=false;
 if(mode==='identity')t.ctx.letterIdentity=Symbol();
 if(mode==='revision')t.ctx.revision++;
 if(mode==='field')el.disabled=true;
 if(mode==='text')el.value+='变更';
 if(mode==='conflict')t.ctx.conflict=true;
 if(mode==='marked')t.ctx.previewSync.imePending=true;
 if(mode==='changedFocus')t.ctx.document.activeElement=t.element('other');
 api.endCenter(mode==='new'?null:el);t.tick();
 const last=t.messages.at(-1);
 assert.equal(last.session,session,mode);
 assert.equal(last.op,mode==='resume'?'resumeCenter':'invalidate',mode);
 if(mode==='resume')assert.equal(last.seq,1);
 assert.equal(t.send({seq:2,value:'设备台',start:3}),mode==='resume',mode);
 if(mode==='resume')assert.equal(el.value,'设备台');
}
// The first WebKit frame can still have the hidden content size. The old
// native view may only reattach once focus, geometry and ownership agree.
for(const mode of ['settle','clipped','covered','moved','rev','intent','inactive','stale','other','expired','blur','untrusted']){
 const t=fixture(),api=t.ctx.letterFormFields;
 const el=t.element('body','甲乙',{tagName:'TEXTAREA',type:'textarea',maxLength:50000,selectionStart:2,selectionEnd:2});
 el.focus();t.click(el);
 const session=t.messages[0].session;
 assert.equal(api.beginCenter(),el);
 t.ctx.document.hasFocus=()=>false;t.ctx.innerHeight=60;
 assert.equal(api.endCenter(el),true,mode);
 assert.equal(t.messages.at(-1).op,'pauseCenter',mode);
 t.ctx.document.hasFocus=()=>mode!=='inactive';
 if(mode!=='clipped')t.ctx.innerHeight=720;
 if(mode==='covered')t.ctx.hit=null;
 if(mode==='moved')el.setSelectionRange(1,1);
 if(mode==='rev')t.ctx.revision++;
 if(mode==='intent')t.fire('keydown',el,{key:'Escape'});
 if(mode==='stale')t.ctx.conflict=true;
 if(mode==='other')t.element('subject').focus();
 if(mode==='blur')t.fire('blur',t.ctx);
 if(mode!=='expired')t.fire('focus',t.ctx,{isTrusted:mode!=='untrusted'});
 t.tick();
 t.fire('focus',t.ctx);t.tick();
 assert.equal(t.messages.at(-1).op,mode==='settle'?'resumeCenter':'invalidate',mode);
 assert.equal(t.messages.at(-1).session,session);
 assert.equal(t.messages.filter(x=>x.op==='resumeCenter').length,mode==='settle'?1:0);
 assert.equal(el.value,'甲乙');
}
// A print operation must not turn the next change into a new editing session.
function printingField(){
 const t=fixture(), el=t.element('body','设备台',{tagName:'TEXTAREA',type:'textarea',maxLength:50000,selectionStart:3,selectionEnd:3});
 t.click(el);
 assert(t.send({value:'设备台账',start:4}));
 const api=t.ctx.letterFormFields;
 api.beginPDF();api.beginPDF();
 t.ctx.filing.printing=true;t.fire('scroll',el);t.tick();
 assert.deepEqual(t.messages.map(m=>m.op),['open','pausePDF']);
 assert.equal(t.messages[1].seq,1);
 assert.equal(api.contextFor(el),null);
 assert.equal(t.send({seq:2,value:'拒绝',start:2}),false);
 assert.equal(el.value,'设备台账');
 return {t,el,api};
}
// The post-save status in a short window straddled the bottom right hit
// point. Keep the notice readable and the edit live; never ignore a hit.
for(const mode of ['right','above','no-room','covered','subsequent']){
 const {t,el,api}=printingField();
 const wide=mode==='right'||mode==='covered'||mode==='subsequent';
 t.ctx.innerWidth=wide?820:415;t.ctx.innerHeight=460;
 el.getBoundingClientRect=()=>({x:18,y:mode==='no-room'?2:232,width:370,height:mode==='no-room'?410:180});
 const base={x:wide?305:103,y:391,width:210,height:44};
 const flash=t.element('flash','',{style:{},hidden:true,getBoundingClientRect(){
  const [dx=0,dy=0]=(this.style.translate||'').split(' ').map(x=>parseFloat(x)||0);
  return {...base,x:base.x+dx,y:base.y+dy};
 }});
 const hits=[];
 t.ctx.document.elementFromPoint=(x,y)=>{
  const {x:u,y:v,width:w,height:h}=flash.getBoundingClientRect();
  hits.push([x,y]);
  if(x>=u&&x<u+w&&y>=v&&y<v+h)return flash;
  return mode==='covered'&&x>380&&y>400?{}:el;
 };
 const preview=fs.readFileSync('src/preview.js','utf8');
 const timer=t.ctx.setTimeout;
 t.ctx.setTimeout=(fn,ms)=>ms===4300?1:timer(fn,ms);
 t.ctx.clearTimeout=()=>{};t.ctx.flashTimeout=0;
 const from=preview.indexOf('function notify('),end=preview.indexOf('function getDraft()',from);
 assert(from>=0&&end>from,'preview notification implementation');
 vm.runInNewContext(preview.slice(from,end),t.ctx);
 t.ctx.filing.printing=false;api.endPDF();
 t.ctx.notify('PDF 已保存并归档，可在发文台账中查看。');
 assert.equal(flash.hidden,false);
 const box=flash.getBoundingClientRect();
 assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=t.ctx.innerWidth&&box.y+box.height<=t.ctx.innerHeight);
 hits.length=0;t.tick();
 if(mode==='covered'||mode==='no-room'){
  assert.equal(t.messages.at(-1).op,'invalidate',mode);
 }else{
  assert.equal(t.messages.at(-1).op,'resumePDF',mode);
  assert.equal(hits.length,9);
  assert.equal(el.value,'设备台账');
  assert(t.send({seq:2,value:'设备台',start:3}));
  if(mode==='subsequent'){
   api.release(t.messages[0].session);
   t.ctx.notify('后续提示');
   assert.equal(flash.style.translate,'');
  }
 }
}
{
 const {t,el,api}=printingField();
 t.ctx.filing.printing=false;api.endPDF();t.tick();
 const [start,hold,done]=t.messages;
 assert.equal(done.op,'resumePDF');
 assert.equal(done.seq,hold.seq);
 assert.equal(done.session,start.session);
 assert.equal(t.events.length,2);
 assert(t.send({seq:2,value:'设备台',start:3}));
 assert.equal(el.value,'设备台');
 api.endPDF();t.tick();
 assert.equal(t.messages.filter(m=>m.op==='resumePDF').length,1);
}
for(const stale of [
 ({t})=>t.ctx.letterIdentity=Symbol(),({t})=>t.ctx.revision++,({t})=>t.ctx.projectUI.stamp++,
 ({el})=>el.isConnected=false,({el})=>el.value='新正文',({t})=>t.ctx.styles=true,
 ({t})=>t.ctx.conflict=true,({t})=>t.ctx.modal=true,({t})=>t.ctx.hit=null
]){
 const state=printingField(),{t,api}=state;stale(state);
 t.ctx.filing.printing=false;api.endPDF();t.tick();
 assert.equal(t.messages.at(-1).op,'invalidate');
 assert(!t.send({seq:2,value:'设备台',start:3}));
}
{
 const t=fixture(),el=t.element('body',undefined,{tagName:'TEXTAREA',type:'textarea',maxLength:50000});
 t.click(el);
 const first=t.messages[0];
 assert.equal(t.messages.length,1);
 assert.deepEqual([first.op,first.kind,first.limit,first.start,first.length,first.rect.y],['open','multiline',50000,1,2,100]);
 for(const bad of [{seq:2},{seq:0},{session:'old'},{action:'save'},{start:-1},{length:-1},{value:'𠮷',start:1},
  {value:'\uD800字'},{value:'字'.repeat(50001)},{value:'甲\r乙'},{value:'甲\0乙'},{action:'cancel',value:'旧稿'}]){
  assert.equal(t.send(bad),false);
 }
 assert.equal(t.events.length,0);
 assert(t.send());
 assert.deepEqual(t.events,[['beforeinput','甲𠮷乙',1,3],['input','甲新乙',2,2]]);
 assert(!t.send());
 assert(t.send({seq:2,start:0,length:1})); // selection only
 assert.equal(t.events.length,2);
 el.y=160;t.fire('scroll');t.tick();
 assert.equal(t.messages.at(-1).op,'move');assert.equal(t.messages.at(-1).rect.y,160);
 assert(!('value' in t.messages.at(-1)));
 assert(t.send({seq:3,action:'cancel'}));assert.equal(el.value,'甲新乙');assert.equal(t.events.at(-1)[0],'change');
 assert(!t.send({seq:4}));
 t.click(el);assert.notEqual(first.session,t.messages.at(-1).session);
 assert(!t.send({session:first.session}));
}
for(const block of [(t,e)=>e.type='password',(t,e)=>e.disabled=true,(t,e)=>e.readOnly=true,(t,e)=>e.hidden=true,
 (t,e)=>e.marked=true,(t,e)=>e.richSource={},(t,e)=>e.id='packPass',t=>t.ctx.modal={},t=>t.ctx.reading=true,
 t=>t.ctx.letterPeers={summary:()=>'协作'},t=>t.ctx.conflict=true,t=>t.ctx.previewSync.imePending=true,
 t=>t.ctx.wordSession.busy=true,t=>t.ctx.pending=1,t=>t.ctx.activeSaves=1,t=>t.ctx.projectUI.active=true]){
 const t=fixture(),el=t.element('to');block(t,el);
 Object.defineProperty(el,'value',{get(){throw Error('must not read excluded field')}});
 t.click(el);assert.equal(t.messages.length,0);
}
for(const displace of [(t,e)=>e.value='另一个版本',t=>t.ctx.letterIdentity=Symbol(),t=>t.ctx.revision++,
 t=>t.ctx.projectUI.stamp++,t=>t.ctx.modal={},(t,e)=>e.isConnected=false,(t,e)=>e.type='password',
 (t,e)=>t.fire('compositionstart',e),t=>{t.ctx.conflict=true;t.fire('storage')}]){
 const t=fixture(),el=t.element('closing');t.click(el);displace(t,el);
 assert(!t.send());assert.equal(t.events.length,0);assert.equal(t.messages.at(-1).op,'invalidate');
}
{
 const t=fixture(),el=t.element('subject');t.click(el);t.ctx.hit=null;t.fire('scroll');t.tick();
 assert.equal(t.messages.at(-1).op,'invalidate');assert(!t.send());
}
{
 const t=fixture(),el=t.element('to');t.click(el);el.before=()=>{t.ctx.letterIdentity=Symbol();el.value='新稿'};
 assert(!t.send());assert.equal(el.value,'新稿');
}
{
 const t=fixture(),el=t.element('seq','9',{selectionStart:1,selectionEnd:1,maxLength:3}),next=t.element('closing');
 t.fire('keydown',el,{key:'Tab'});el.focus();t.tick();
 assert.equal(t.messages[0].label,'流水号');
 assert(t.fire('blur',el).stopped);
 assert(!t.send({value:'1234'}));
 assert(t.send({action:'next',value:'13'}));assert.equal(el.value,'013');
 assert.equal(t.messages.at(-1).label,'结语');
 assert(t.send({action:'previous',value:next.value,start:1}));assert.equal(t.messages.at(-1).label,'流水号');
}
{
 const t=fixture(),el=t.element('date','2024-02-29',{type:'date',selectionStart:null,selectionEnd:null});
 assert(t.click(el).defaultPrevented);
 assert(!t.send({value:'2025-02-29',start:0}));
 assert(t.send({value:'2028-02-29',start:0}));assert(t.send({value:'',start:0,seq:2,action:'done'}));
 assert.equal(el.value,'');
}
{
 const t=fixture(),group=t.element('priority'),options=levels.map(value=>t.element('',value,
  {group,checked:true,type:'radio',selectionStart:null,selectionEnd:null}));
 group.querySelectorAll=()=>options;
 t.click(options[0],{detail:0});t.tick();
 assert.equal(t.messages[0].kind,'level');
 assert(!t.send({value:'重要',start:0}));assert(t.send({value:levels[1],start:0,action:'done'}));
 assert.deepEqual(t.events.map(e=>e[0]),['input','change']);
}
{
 const t=fixture(),el=t.element('',undefined,{material:true,dataset:{richPath:'blocks.3.advice',k:'advice'},type:'textarea',tagName:'TEXTAREA'});
 t.click(el);assert.equal(t.messages[0].label,'建议');assert(t.send({value:'甲\n乙'}));
}
for(const key of ['title','body','theme','period','issuer','attachments']){
 const t=fixture(),el=t.element(key==='body'?'docBody':'',undefined,{form:t.project,dataset:{doc:key}});
 t.ctx.projectUI={active:true,kind:'对外通知',stamp:5};
 t.click(el);assert(t.send());assert.equal(t.ctx.projectUI.stamp,6);
 t.ctx.projectUI.kind='公告';assert(!t.send({seq:2}));
}
{
 const t=fixture(),el=t.element('seq','',{selectionStart:0,selectionEnd:0,maxLength:3});
 t.click(el);assert(t.send({value:'7',start:1}));
 t.ctx.hit=null;t.fire('scroll');t.tick();
 assert.equal(el.value,'007');assert.equal(t.messages.at(-1).op,'invalidate');
}
{
 const t=fixture(),el=t.element('body','甲甲甲',{selectionStart:0,selectionEnd:1});
 const marks=require('../../src/marks.js');
 let runs=[[0,1,1,'FF0000']],selection;
 el.before=()=>{selection=[el.selectionStart,el.selectionEnd]};
 el.onInput=()=>{runs=marks.edit(runs,'甲甲甲',el.value,null,selection)};
 t.click(el);assert(t.send({value:'甲甲',start:0}));
 assert.deepEqual(runs,[],'deleting the first repeated character must remove its own marks');
}
{
 const t=fixture(),el=t.element('body');
 t.fire('compositionstart',el);t.fire('pointerdown',el);t.fire('compositionend',el);t.click(el);
 assert.equal(t.messages.length,0,'do not steal the click used to finalize composition');
 t.fire('pointerdown',el);t.click(el,{isTrusted:false});assert.equal(t.messages.length,0);
 t.click(el);assert.equal(t.messages.length,1);
}
{
 const t=fixture();t.ctx.projectUI={active:true,kind:'工程整改进度汇报',stamp:2};
 const area=t.element('',undefined,{form:t.project,container:'#jobAreas .jobArea',dataset:{area:'progress',richPath:'job.areas.1.progress'},
  tagName:'TEXTAREA',type:'textarea',maxLength:20000});
 t.click(area);assert.equal(t.messages[0].label,'本期进度');assert(t.send({action:'done'}));
 const cell=t.element('',undefined,{form:t.project,container:'#gridRows .gridLine',dataset:{richPath:'rows.1.0'},onpaste(){}});
 t.click(cell);assert.equal(t.messages.length,1);cell.dataset.richPath='rows.1.1';t.click(cell);assert(t.send());
}
{
 const t=fixture(),el=t.element('seq','6',{maxLength:3,selectionStart:0,selectionEnd:0});
 const {release,setEnabled}=t.ctx.letterFormFields;
 assert(!setEnabled('true'));assert(setEnabled(false));
 t.click(el);t.fire('keydown',el,{key:'Tab'});el.focus();t.tick();
 assert.equal(t.messages.length,0);assert(setEnabled(true));
 t.click(el,{altKey:true});t.click(el,{shiftKey:true});assert.equal(t.messages.length,0);
 t.click(el);const first=t.messages[0];
 assert.equal(first.start,0);assert.equal(first.length,0);
 assert(!setEnabled(false));assert(!release('foreign'));assert(release(first.session));assert(!release(first.session));
 assert(!t.fire('blur',el).stopped);assert.equal(el.value,'6');assert.equal(t.events.length,0);
 assert(!t.send({value:'7',start:1}));assert.equal(t.messages.length,1);
 t.click(el);assert(!release(first.session));assert(t.send({value:'9',start:1}));
 t.fire('compositionstart',el);assert(!setEnabled(false));t.fire('compositionend',el);assert(setEnabled(false));
}
{
 const t=fixture(),el=t.element('body');t.ctx.styles=true;t.click(el);assert.equal(t.messages.length,0);
 t.ctx.styles=false;t.click(el);assert.equal(t.messages.length,1);t.ctx.styles=true;
 assert(!t.send());assert.equal(t.events.length,0);
 const to=t.element('to');t.ctx.formatUI.fieldStyled=x=>x===to;t.click(to);assert.equal(t.messages.length,2);
}
{
 const t=fixture(),el=t.element('to');
 for(const [a,b] of [[null,null],[0,null],[2,2],[0,2],[4,5],[-1,0],[3,1]]){
  el.selectionStart=a;el.selectionEnd=b;t.click(el);
 }
 el.selectionStart=el.selectionEnd=4;
 for(const text of ['甲\ufffc甲乙','甲\u2028甲乙','甲\u0085甲乙']){el.value=text;t.click(el)}
 assert.equal(t.messages.length,0);
 el.value='甲𠮷乙';t.click(el);assert.equal(t.messages[0].start,4);assert.equal(t.messages[0].length,0);
}
{
 // Exercise the actual editor's read-only range and pending-style checks.
 const t=fixture(),ctx=t.ctx,ui={},lookup=ctx.$;
 ctx.$=id=>lookup(id)??(ui[id]??={contains:()=>false,querySelectorAll:()=>[],getAttribute(){},setAttribute(){}});
 ctx.makePreviewSelection=()=>({dismiss(){}});ctx.personalFonts={close(){}};
 ctx.textMarks=require('../../src/marks.js');
 ctx.document.querySelector=key=>key==='.editor'?ctx.document:null;
 vm.runInNewContext(fs.readFileSync('src/marks-ui.js','utf8')+'\nglobalThis.realMarks=formatUI;',ctx);
 const marks=ctx.realMarks;
 const letter={body:'正文',to:'单位',subject:'标题',marks:{body:[[0,1,1,'']],to:[[0,2,2,'FF0000']]}};
 marks.load(letter,false);
 const to=t.element('to','单位',{selectionStart:0,selectionEnd:0}),subject=t.element('subject','标题',{selectionStart:0,selectionEnd:0});
 assert(marks.fieldStyled(to));assert(!marks.fieldStyled(subject));
 t.click(to);assert.equal(t.messages.length,0);
 assert.equal(JSON.stringify(marks.collect({body:letter.body,to:letter.to,subject:letter.subject},false).marks),JSON.stringify(letter.marks));
 subject.focus();marks.command('bold');assert(marks.fieldStyled(subject));t.click(subject);assert.equal(t.messages.length,0);
 marks.forget();assert(!marks.fieldStyled(subject));t.click(subject);assert.equal(t.messages[0].label,'函件主题');
 const title=t.element('docTitle','通知',{form:t.project,dataset:{doc:'title'}});
 marks.load({title:'通知',marks:{title:[[0,1,1,'']]}},true);
 assert(marks.fieldStyled(title));assert(marks.fieldStyled(to));
}
{
 // Mount the actual input kinds and maxlengths, including the unbounded HTML
 // attachment control (the portable letter schema still imposes 50000).
 const html=fs.readFileSync('src/header.html','utf8').split('<form id="entry"')[1].split('</form>')[0];
 const tags=html.match(/<(?:textarea|input) [^>]*>/g);
 for(const id of ['subject','to','org','branch','agent','receiver','numberYear','numberMonth','seq','date','signDate','stem','body','closing','attachment']){
  const tag=tags.find(line=>line.includes('id="'+id+'"'));assert(tag,id);
  const tagName=tag.startsWith('<textarea')?'TEXTAREA':'INPUT';
  const type=tag.match(/type="([^"]+)"/)?.[1]||tagName.toLowerCase().replace('input','text');
  const maxLength=Number(tag.match(/maxlength="(\d+)"/)?.[1]??-1);
  const t=fixture(),el=t.element(id,'',{tagName,type,maxLength,selectionStart:0,selectionEnd:0});
  t.click(el);const open=t.messages[0];assert(open,id);
  assert.equal(open.kind,type==='textarea'?'multiline':type);
  assert.equal(open.limit,type==='date'?10:maxLength<0?50000:maxLength);
  assert(t.send({value:'',action:'done',start:0}));
 }
 assert.deepEqual(tags.filter(x=>x.includes('name="level"')).map(x=>x.match(/value="([^"]+)"/)[1]),['普通','紧急','加急']);
}
// Real offline policies, no model, WebView, DOM overlay or real user input.
const inline=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion',
 'completion-policy','inline-completion'].map(name=>fs.readFileSync('src/'+name+'.js','utf8')).join('\n');
function native(id='body',attrs={}){
 const t=fixture(true),{ctx}=t;
 const other=id==='docBody';
 if(other)ctx.projectUI={active:true,kind:'对外通知',stamp:5};
 const el=t.element(id,'',{tagName:'TEXTAREA',type:'textarea',maxLength:50000,selectionStart:0,selectionEnd:0,
  ...(other?{form:t.project,dataset:{doc:'body'}}:{}),...attrs});
 Object.setPrototypeOf(el,ctx.HTMLTextAreaElement.prototype);
 ctx.document.activeElement=el;
 t.click(el);
 let seq=0;
 const edit=(value,extra={})=>t.send({seq:++seq,value,start:value.length,...extra});
 const hints=()=>t.messages.filter(m=>m.op==='suggest');
 return {...t,el,edit,hints};
}
// Use the actual preview scheduler with the form bridge, including its synchronous
// Event dispatch. A confirmation is a scheduling hint for only this event.
for(const id of ['body','docBody']){
 const old='一二三四'.repeat(600),t=native(id,{value:old,selectionStart:old.length,selectionEnd:old.length});
 const {ctx,el}=t,code=fs.readFileSync('src/preview.js','utf8');
 ctx.webkit.messageHandlers.letterDesktop={};ctx.window.webkit=ctx.webkit;
 ctx.bodyPlan={plainKey:'test',source:old};
 const sync=vm.runInNewContext(code.slice(code.indexOf('function createLivePreview('),code.indexOf('const previewSync='))+'\ncreateLivePreview()',ctx);
 let sent,fast;
 el.onInput=e=>{
  sent=e;fast=sync.promptInput(e);
  assert.equal(sync.promptInput({target:el,type:'input',confirmedTail:true}),false);
  assert.equal(e.isTrusted,false);
 };
 const commit=(suffix,expected,extra={})=>{
  const value=el.value+suffix;
  fast=undefined;
  assert.equal(t.edit(value,{nativeFocused:true,confirmedTail:true,...extra}),true);
  assert.equal(fast,expected,id+' '+suffix);
  assert.equal(sync.promptInput(sent),false,'no replay after dispatch');
  assert.equal(el.value,value);ctx.bodyPlan.source=value;
 };
 commit('设备',true);commit('台',true);commit('账',true);
 commit('甲',false,{nativeFocused:false});commit('乙',false,{confirmedTail:false});
 commit('\n',false);commit('原样粘贴',false);
 commit('选',false,{start:el.value.length,length:1});
 commit('𠮷',true);
 const replacement='异'+el.value.slice(1)+'字';
 assert.equal(t.edit(replacement,{nativeFocused:true,confirmedTail:true}),true);
 assert.equal(fast,false,'bulk update with a small length delta');
}
{
 const t=native(),value='𠮷\n消',session=t.messages[0].session;
 assert.equal(t.edit(value),true);
 t.tick();
 assert.equal(t.hints().length,1,'confirmed native Han needs a candidate without another keystroke');
 assert.deepEqual({...t.hints()[0]},{op:'suggest',session,seq:1,start:4,suffix:'防'});
 assert.equal(t.el.value,value);
 assert.deepEqual(t.events.map(x=>x[0]),['beforeinput','input']);
 assert.equal(t.ctx.revision,2);
 assert(!t.send({seq:1,value:'故',start:1}));
 assert(t.edit(value,{start:3}));t.tick();
 assert.deepEqual({...t.hints().at(-1)},{op:'suggest',session,seq:2,start:3,suffix:''});
 assert.equal(t.events.length,2);
 assert(t.edit('施工单'));assert(t.edit('给排'));t.tick();
 assert.deepEqual(t.hints().filter(x=>x.suffix).map(x=>x.suffix),['防','水']);
 assert.equal(t.hints().at(-1).seq,4);
 assert(t.edit('给排水',{action:'done'}));t.tick();
 assert.equal(t.hints().at(-1).suffix,'');
 assert.deepEqual(t.events.map(x=>x[0]),['beforeinput','input','beforeinput','input','beforeinput','input','beforeinput','input','change']);
}
{
 const t=native('docBody');
 assert(t.edit('感谢您的理解'));t.tick();
 assert.equal(t.hints().at(-1)?.suffix,'与配合。');
 assert.equal(t.ctx.projectUI.stamp,6);
}
for(const [text,start=text.length,length=0] of [['消防',1],['施工单位',3],['消，后文',1],['消\n后段',1],
 ['消',0,1],['电话，消'],['联系人，消'],['账 号，消'],['验证码，消'],['邮箱，消'],['密钥，消'],['设备编号，消'],['收件人，消'],['给排A'],['施工'],['请联系施工'],['无匹配无匹配']]){
 const t=native();assert(t.edit(text,{start,length}));t.tick();
 assert(!t.hints().some(x=>x.suffix),text);
}
for(const cancel of [t=>t.fire('compositionstart',t.el),t=>t.fire('focusout',t.el),
 t=>t.fire('blur',t.ctx.window),t=>t.ctx.letterIdentity=Symbol(),t=>t.ctx.projectUI.stamp++,
 t=>t.ctx.previewSync.imePending=true,t=>t.el.marked=true,t=>t.ctx.styles=true,
 t=>t.el.readOnly=true,t=>t.ctx.document.hidden=true,t=>t.ctx.letterFormFields.release(t.messages[0].session),
 t=>t.el.setSelectionRange(0,0),t=>t.ctx.letterPeers={summary:()=>true}]){
 const t=native();assert(t.edit('消'));cancel(t);t.tick();
 assert(!t.hints().some(x=>x.suffix),'stale native suggestion');
}
for(const [id,attrs] of [['agent'],['subject'],['closing'],['body',{maxLength:1}]]){
 const t=native(id,attrs);assert(t.edit('消'));t.tick();assert(!t.hints().some(x=>x.suffix));
}
{
 const t=native();assert(t.edit('消'));t.tick();
 assert(t.edit('电话，消'));t.tick();
 assert.deepEqual(t.hints().map(x=>x.suffix),['防','']);
 assert(t.edit('故'));t.tick();
 assert.equal(t.hints().at(-1).suffix,'障');
 t.fire('compositionstart',t.el);t.fire('compositionend',t.el,{data:''});t.tick();
 assert.equal(t.hints().at(-1).suffix,'');
 assert.equal(t.el.value,'故');
}
{
 const t=native(),start=t.messages[0].session;
 t.el.onInput=()=>t.fire('input',t.el,{inputType:'insertText'});
 assert(t.edit('甲'.repeat(49000)+'\n故'));
 t.tick();assert.deepEqual({...t.hints()[0]},{op:'suggest',session:start,seq:1,start:49002,suffix:'障'});
 t.fire('focusout',t.el);assert.equal(t.hints().at(-1).suffix,'');
 assert(t.edit('消'));t.fire('pagehide');t.click(t.el);
 const next=t.messages.at(-1).session;assert.notEqual(start,next);
 assert(t.send({value:'存',start:1}));t.tick();
 assert.deepEqual(t.hints().filter(x=>x.suffix).map(x=>[x.session,x.seq,x.suffix]),[[start,1,'障'],[next,1,'在']]);
}
{
 const t=native();
 t.el.before=()=>{t.ctx.projectUI.stamp++};
 assert(!t.edit('消'));t.tick();
 assert.equal(t.hints().length,0);
}
{
 const t=native();
 t.ctx.webkit.messageHandlers.letterFormFields.postMessage=()=>{throw Error('host unavailable')};
 assert(t.edit('消'));t.tick();assert.equal(t.el.value,'消');assert.equal(t.ctx.revision,2);
}
console.log('Mac inline form bridge synthetic checks passed');
