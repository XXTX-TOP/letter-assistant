// Synthetic, capability-gated bridge checks. No WebView, real files or UI.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('src/mac-form-fields.js','utf8');
const {dateOK,levels}=require('../../src/letter.js');
vm.runInNewContext(source,{});
function fixture(){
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
     this.onInput?.();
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
 vm.runInNewContext(source,ctx);vm.runInNewContext(source,ctx);
 const send=(m={})=>ctx.letterFormFields.apply({session:messages.findLast(x=>x.op==='open')?.session,
  action:'change',seq:1,value:'甲新乙',start:2,length:0,...m});
 return {ctx,events,element,fire,click,tick,messages,send,entry,project};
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
console.log('Mac inline form bridge synthetic checks passed');
