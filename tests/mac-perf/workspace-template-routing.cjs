// Run the real picker, choose/canSwitch and Mac adapter in one in-memory page.
// Synthetic DOM, catalog, persistence and rendering. Image verification is a
// controlled promise: this checks switch ordering, not the image decoder.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = name => fs.readFileSync(path.resolve(__dirname, '../../src', name), 'utf8');
// Exercise the expression actually used by WKWebView.callAsyncJavaScript,
// including its conversion to a boolean before the native acceptance callback.
const swift = fs.readFileSync(path.resolve(__dirname, '../../packaging/MacWorkspace.swift'), 'utf8');
const bridge = swift.match(/callAsyncJavaScript\("(return [^"\n]*macWorkspace\(command,key\)[^"\n]*)"/);
assert.ok(bridge, 'missing native choose call');
const letter = '工作联系函', notice = '对外通知', dispatch = '印发通知';
const residents = ['合成通知甲','合成通知乙'], engineering = ['合成表甲','合成表乙'];
const resident = '业主通知与提示', forms = '工程管理表单';
const prefix = 'bfwy.project.document.1.';
function fixture() {
  const nodes = new Map(), store = new Map(), frames = [], sent = [], prompts = [];
  const state = {blocked:false, failSave:false, composing:false, focus:'', paper:false};
  const element = id => ({
    id, textContent:'', value:'', dataset:{}, children:[], attrs:{},
    focus(){ state.focus=id; }, setAttribute(k,v){this.attrs[k]=v;},
    replaceChildren(...children){this.children=children;}, appendChild(el){this.children.push(el);},
    insertAdjacentHTML(){}, addEventListener(){},
    click(){if(!this.disabled)this.onclick();},
    querySelector(sel){
      if(sel==='[aria-pressed=true]')return this.children.find(el=>el.attrs['aria-pressed']==='true');
      return $(sel);
    },
    querySelectorAll(sel){
      if(sel==='button')return this.children;
      if(sel==='[data-doc]')return [body];
      return [];
    }
  });
  function $(id){if(!nodes.has(id))nodes.set(id,element(id));return nodes.get(id);}
  const body=$('docBody');body.dataset.doc='body';
  $('themeMenu').querySelector=()=>({dataset:{theme:'system'}});
  const pins=[letter,notice,dispatch,'突发事件处理记录表',...residents,...engineering];
  const items=new Map(pins.map(name=>[name,{guide:'',group:residents.includes(name)?resident:
    engineering.includes(name)?forms:'合成公文'}]));
  const blank=kind=>({kind,body:'',headers:[],rows:[]});
  const noop=()=>{}, stub=()=>({get:noop,write:noop,sync:noop});
  const document={createElement:element,body:{dataset:{},classList:{contains:()=>false,toggle:noop}},
    documentElement:{classList:{contains:k=>k==='macOffice'||state.paper,toggle:(k,v)=>{state.paper=v;}}},
    activeElement:body,querySelector:s=>s==='.editor'?$('editor'):null,querySelectorAll:()=>[],addEventListener:noop};
  const ctx={document,$,Option:function(){},clearTimeout:noop,setTimeout:noop,requestAnimationFrame:f=>frames.push(f),
    MutationObserver:class{observe(){}},window:{addEventListener:noop,letterPeers:{guard:()=>state.blocked,summary:noop,changed:noop},
      webkit:{messageHandlers:{letterDesktop:{postMessage:m=>sent.push(m)}}}},
    localStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)},
    projectDocs:{catalog:{items,pins,layouts:{},standards:{}},schema:{},dispatch:{kind:dispatch,
      verifyImages:()=>new Promise((done,fail)=>{state.verify=done;state.reject=fail;})},meetingNotice:{},blank,isMeeting:()=>false,
      ranges:{top:[0,1],bottom:[0,1],left:[0,1],right:[0,1]},normalize:d=>d},
    letterTools:{},projectContract:{kind:'合同'},officeFaces:{list:[]},dailyReport:{handover:{group:{},matches:()=>false}},
    workForms:{incident:'突发事件处理记录表',resident:{group:resident,kinds:residents,lift:residents[0],centers:[]},
      engineering:engineering.map(kind=>({kind})),records:new Map()},
    makeProjectSections:stub,makeNoticeBrand:stub,makeTeamEditor:stub,makeDispatchEditor:stub,makeNoticeEditor:stub,
    workspace:{arrange:noop,leave:noop},formatUI:{load:noop,forget:noop,collect:d=>({...d,sheet:{issuer:''}})},
    filing:{reset:noop},dispatchHub:{},letterGuide:{},revision:0,savedRevision:0,ready:()=>true,remember:noop,
    photoDrafts:{watchText:noop,resume:noop,active:()=>false,large:()=>false,
      saveText:(_,key,value)=>{if(state.failSave)throw Error('synthetic save failure');store.set(key,value);}},
    previewSync:{bind:noop,reset:noop,read:e=>e.value,held:()=>false,promptInput:noop,request:noop,
      get imePending(){return state.composing;},composing:()=>false},
    restoreBodyValue:(field,value)=>{field.value=value;},resetMetrics:noop,render:noop,resumeLetter:noop,
    schedulePreviewView:noop,showPendingDraft:noop,notify:noop,confirm:msg=>{prompts.push(msg);return false;}
  };
  vm.createContext(ctx);
  vm.runInContext(src('project-editor.js'),ctx,{filename:'project-editor.js'});
  vm.runInContext(src('mac-workspace.js'),ctx,{filename:'mac-workspace.js'});
  const send=vm.runInContext('(async (command,key)=>{'+bridge[1]+'})',ctx);
  function snapshot(){
    while(frames.length)frames.shift()();
    const {kind,pinned}=sent.at(-1);
    const pressed=$('quickTypes').children.filter(el=>el.attrs['aria-pressed']==='true').map(el=>el.textContent);
    assert.equal(kind,ctx.projectUI.kind);
    assert.deepEqual(pressed,[pinned]);
    return [kind,pinned,body.value,state.paper];
  }
  return {ctx,send,state,snapshot,store,prompts,edit(text){body.value=text;$('docEditor').oninput({target:body});}};
}

async function main(){
  {
    const f=fixture(), {ctx,send}=f, calls=[];
    const button=ctx.$('quickTypes').children.find(b=>b.textContent===notice);
    assert.ok(button);
    button.dataset.laOriginal=notice;
    button.textContent='External notice';
    assert.equal(await send('pinned','External notice'),false);
    assert.equal(await send('pinned',notice),true);
    assert.equal(ctx.projectUI.kind,notice);
    f.edit('编辑器的合成正文');
    ctx.$('laLocaleDialog').open=true;
    let fileCalls=0;
    ctx.$('save').onclick=()=>++fileCalls;
    assert.equal(await send('file','save'),false);
    assert.equal(await send('template',letter),false);
    assert.equal(fileCalls,0);
    ctx.$('laLocaleDialog').open=false;
    ctx.window.letterRegional={isOpen:()=>true,action:async id=>{calls.push(id);return false}};
    for(const file of ['open','save','printPdf','export','saveWord','fresh','importWord']){
      assert.equal(await send('file',file),false);
    }
    assert.deepEqual(calls,['open','save','print','export']);
    assert.equal(await send('template',letter),false);
    assert.equal(ctx.projectUI.kind,notice);
    ctx.window.letterRegional.isOpen=()=>false;
    ctx.window.letterAppLocale={open:()=>calls.push('settings')};
    f.state.composing=true;
    await send('language','');
    assert.equal(calls.includes('settings'),false);
    f.state.composing=false;
    await send('language','');
    assert.equal(calls.at(-1),'settings');
    console.log('PASS localized pin identity, cancelled regional actions, covered primary and composition');
  }
  const {ctx,send,state,snapshot,store,prompts,edit}=fixture();
  assert.deepEqual(snapshot(),[letter,letter,'',false]);
  const move=async(route,key,kind=key,pin=key,text='')=>{
    assert.equal(await send(route,key),true);
    assert.deepEqual(snapshot(),[kind,pin,text,false]);
  };
  await move('pinned','突发事件','突发事件处理记录表','突发事件');
  await move('template',notice);
  edit('合成原文');
  for(const [group,variants,focus] of [[resident,residents,'residentKind'],[forms,engineering,'sheetChoose']]){
    await move('pinned',group,variants[0],group);
    await move('template',variants[1],variants[1],group);
    edit('合成子稿'+group);
    await move('pinned',notice,notice,notice,'合成原文');
    await move('pinned',group,variants[1],group,'合成子稿'+group);
    await move('pinned',group,variants[1],group,'合成子稿'+group);
    assert.equal(state.focus,focus);
    await move('template',notice,notice,notice,'合成原文');
  }
  edit('未保存合成内容');
  state.failSave=true;state.paper=true;
  const before=snapshot(),files=[...store];
  for(const [route,key] of [['template',letter],['pinned',letter],['pinned',resident],['pinned',forms]]){
    assert.equal(await send(route,key),false);
    assert.deepEqual(snapshot(),before);
    assert.deepEqual([...store],files);
    assert.equal(ctx.projectUI.unwritten,true);
  }
  assert.equal(prompts.length,4);
  state.failSave=false;
  await move('pinned',forms,engineering[1],forms,'合成子稿'+forms);
  await move('template',notice,notice,notice,'未保存合成内容');
  console.log('PASS real choose, recent resident + engineering, cancel, original bytes and retry');
  state.blocked=true;state.paper=true;
  assert.equal(ctx.projectUI.choose(notice),false);
  assert.equal(await send('pinned',notice),false,'active PIN must not report success if choose refused');
  assert.deepEqual(snapshot(),[notice,notice,'未保存合成内容',true]);
  console.log('PASS rejected active PIN');
  const raw=JSON.stringify({kind:dispatch,body:'合成带图稿',headers:[],rows:[],blocks:[{}]});
  for(const route of ['pinned','template'])for(const test of ['ok','failed','changed','ime','cancel','newer']){
    const f=fixture();
    f.store.set(prefix+dispatch,raw);
    f.state.paper=true;
    if(test==='cancel')f.ctx.revision++;
    const result=f.send(route,dispatch);
    assert.deepEqual(f.snapshot(),[letter,letter,'',true]);
    if(test==='changed')f.store.set(prefix+dispatch,raw+' ');
    if(test==='ime')f.state.composing=true;
    if(test==='newer')assert.equal(await f.send('template',notice),true);
    if(test==='failed')f.state.reject(Error('合成解码失败'));
    else f.state.verify();
    const accepted=await result;
    assert.equal(accepted,test==='ok',route+' '+test);
    assert.deepEqual(f.snapshot(),test==='ok'?[dispatch,dispatch,'合成带图稿',false]:
      test==='newer'?[notice,notice,'',false]:[letter,letter,'',true]);
    assert.equal(f.prompts.length,test==='cancel'?1:0);
    assert.equal(f.store.get(prefix+dispatch),test==='changed'?raw+' ':raw);
  }
  const legacy=fixture();
  legacy.store.set(prefix+dispatch,raw);
  assert.equal(legacy.ctx.projectUI.choose(dispatch),false);
  legacy.state.verify();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(legacy.ctx.projectUI.kind,dispatch);
  console.log('PASS verified draft, failure, storage change, IME, cancel, supersession and legacy synchronous return');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
