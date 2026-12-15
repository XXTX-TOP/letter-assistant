// Host-independent state checks. These minimal nodes have no renderer or
// input method. Real WebKit geometry and marked-text behavior need WindowCheck.
'use strict';
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict'),vm=require('node:vm');
const read=name=>readFileSync(join(__dirname,'../../packaging/documents',name),'utf8');
const document=new EventTarget(), events=[], notices=[], nodes={}, buttons=[], commits=[];
let focusCalls=0,rangeCalls=0,deny=false;
function node(id,parentElement) {
  const n=nodes[id]=Object.assign(new EventTarget(),{id,parentElement,children:[],attributes:new Set(),
    classList:new Set(),value:'',scrollTop:23,scrollLeft:7,selectionStart:2,selectionEnd:4,
    selectionDirection:'backward',closest:()=>null,matches:()=>false,getClientRects:()=>[1],
    setAttribute(key){this.attributes.add(key)},removeAttribute(key){this.attributes.delete(key)},
    hasAttribute(key){return this.attributes.has(key)},focus(){focusCalls++;document.activeElement=this},
    setSelectionRange(a,b,d){rangeCalls++;this.selectionStart=a;this.selectionEnd=b;this.selectionDirection=d},
    setRangeText(s,a,b){this.value=this.value.slice(0,a)+s+this.value.slice(b)},
    querySelector(){return {prepend:b=>buttons.push(b)}}});
  n.classList.contains=n.classList.has;n.classList.remove=n.classList.delete;
  if(parentElement)parentElement.children.push(n);
  return n;
}
document.documentElement=node('root');
document.body=node('page',document.documentElement);
const editor=node('editor',document.body), preview=node('preview',document.body);
const panel=node('panel',editor), area=node('body',panel), project=node('docBody',panel);
const attachment=node('attachment',editor), old=node('locked',editor);
old.setAttribute('inert');
for(const id of ['state','open','fresh','save','attachdetails'])node(id,editor);
document.createElement=()=>node('button'+buttons.length);
document.querySelector=sel=>sel==='.editor'?editor:null;
document.activeElement=area;
const long='请按附件核对四个位置。📄\n'+Array.from({length:24},(_,i)=>(i+1)+'、现场项目第'+(i+1)+
  '项。收到记录后，请逐项复核证据、登记材料并确认下一次检查的时间。').join('\n');
area.value=long;project.value='项目测试正文';
const env={document,$:id=>nodes[id],projectUI:{active:false},pending:0,letterDocumentID:'demo',
  webkit:{messageHandlers:{documentSession:{postMessage:async message=>{
    events.push(message.op);return !deny;
  }}}},notify:v=>notices.push(v), Event,officeFaces:{list:[]},blocks:[],
  formatUI:{selectionStyle:()=>({bold:false}),commitInput:(field,base)=>commits.push({field,base})},requestAnimationFrame:()=>1,
  getDraft:()=>({body:area.value,blocks:env.blocks,attachment:attachment.value})};
env.window=env;
env.addEventListener=document.addEventListener.bind(document);
const context=vm.createContext(env);
for(const name of ['EditorSession.js','EditorFocus.js'])vm.runInContext(read(name),context,{filename:name});
const {letterDoc:doc,letterFocus:ui}=env;
const value=()=>JSON.stringify(env.getDraft());
const selection=()=>[area.selectionStart,area.selectionEnd,area.selectionDirection,area.scrollTop,area.scrollLeft];
function composition(type,target=area){
  const event=new Event('composition'+type);
  Object.defineProperty(event,'target',{value:target});
  document.dispatchEvent(event);
}
async function run(){
  await doc.start(false,'','');
  const initial=value(), range=selection();
  assert.equal(buttons.length,2);
  assert.equal(await ui.toggle(),true);
  assert.ok(preview.hasAttribute('inert')&&!area.hasAttribute('inert'));
  assert.equal(document.activeElement,area);
  const t=ui.snapshot();assert.ok(t.selected);
  assert.equal(ui.release(t.id),true);
  assert.equal(await ui.toggle(),true);
  assert.equal(value(),initial);
  assert.deepEqual(selection(),range);
  assert.ok(!preview.hasAttribute('inert')&&old.hasAttribute('inert'));
  assert.deepEqual(events,['ready','focusBody','focusBody']);
  assert.equal(doc.generation,0);
  deny=true;assert.equal(await ui.toggle(),false);deny=false;
  assert.ok(!ui.expanded&&!preview.hasAttribute('inert')&&old.hasAttribute('inert'));
  composition('start');
  assert.equal(ui.composing,true);
  assert.equal(await ui.toggle(),true);
  assert.equal(ui.snapshot(),null);
  assert.throws(()=>doc.begin('candidate',0));
  assert.equal(await ui.toggle(),true);
  composition('end');
  assert.equal(ui.composing,false);
  assert.equal(rangeCalls+focusCalls,0);
  assert.equal(value(),initial);
  env.projectUI.active=true;document.activeElement=project;
  assert.equal(await ui.toggle(),true);
  assert.ok(project.classList.contains('la-current')&&!area.classList.contains('la-current'));
  assert.equal(ui.snapshot().photos,false);
  assert.equal(await ui.toggle(),true);
  assert.equal(doc.generation,0);
  assert.ok(!events.includes('save')&&!events.includes('edited'));
  console.log('PASS long letter and project editor, no save/edit on switch, reverse selection, rejected switch and simulated composition');
  env.projectUI.active=false;document.activeElement=area;
  assert.ok(await ui.toggle());
  env.changed=()=>doc.changed();
  env.showBlocks=()=>{};
  attachment.addEventListener('input',()=>doc.changed());
  env.Image=class {
    // Only model successful completion of a decode here. ImageIO separately
    // reads genuine PNG and JPEG bytes in AttachmentCheck.
    async decode(){this.naturalWidth=2;this.naturalHeight=2}
  };
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const cancelled=ui.snapshot().id;
  assert.ok(ui.release(cancelled));
  assert.ok(!ui.attachNames(cancelled,['取消.pdf']));
  const bad=ui.snapshot().id;
  for(const names of [[],['/tmp/其他.pdf'],['文档\n标题'],['合法.pdf',' '],['C:\\目录\\文件'],['a'.repeat(50001)]])
    assert.equal(ui.attachNames(bad,names),false);
  ui.release(bad);
  const id=ui.snapshot().id;
  assert.ok(ui.beginImages(id,-1,2)&&ui.pushImage(id,png));
  assert.ok(await ui.decodeImage(id,'png'));
  assert.ok(!ui.commitImages(id)&&!await ui.toggle());
  assert.ok(ui.pushImage(id,'iVBORw0KGgo?'));
  assert.equal(await ui.decodeImage(id,'png'),false);
  assert.equal(ui.release(id),true);
  assert.equal(ui.commitImages(id),false);
  assert.equal(value(),initial);
  assert.deepEqual(selection(),range);
  assert.equal(doc.generation,0);
  const camera=ui.snapshot().id;
  assert.ok(ui.release(camera,true));
  area.setSelectionRange(5,6,'forward');
  assert.equal(ui.resumeCapture(camera),false);
  ui.release(camera);
  assert.equal(value(),initial);
  const first=ui.snapshot().id;
  assert.ok(ui.beginImages(first,-1,1)&&ui.pushImage(first,png));
  assert.ok(await ui.decodeImage(first,'png')&&ui.commitImages(first));
  assert.equal(doc.generation,1);
  assert.equal(ui.commitImages(first),false);
  const group=env.blocks[0];
  group.caption='原位图注';
  const second=ui.snapshot().id;
  assert.ok(ui.beginImages(second,0,1)&&ui.pushImage(second,png));
  assert.ok(await ui.decodeImage(second,'png')&&ui.commitImages(second));
  assert.equal(group.pics.length,2);
  assert.equal(group.caption,'原位图注');
  assert.equal(ui.snapshot().groups.length,0);
  const full=ui.snapshot().id;
  assert.equal(ui.beginImages(full,0,1),false);ui.release(full);
  assert.ok(ui.attachNames(ui.snapshot().id,['资料.pdf','现场记录.mov']));
  assert.equal(attachment.value,'资料.pdf\n现场记录.mov');
  assert.equal(doc.generation,3);
  assert.equal(area.value,long);
  assert.ok(await ui.toggle());
  console.log('PASS menu cancel, missing/invalid names, partial batch rollback, stale camera reply, group limit, caption and file names');
  env.projectUI.changeStyle=name=>{assert.equal(name,'docBody');doc.changed()};
  for(const target of [area,project]){
    env.projectUI.active=target===project;
    document.activeElement=target;
    const initial=target.value,g=doc.generation,count=commits.length;
    const initialSelection=[target.selectionStart,target.selectionEnd];
    let resumed=0;
    const previousSave=()=>{resumed++;assert.equal(target.value,initial)};
    composition('start',target);
    assert.equal(ui.deferBody(target===project?area:project),false);
    target.value+='tong';
    assert.equal(ui.compositionBase(target===project).text,initial);
    assert.equal(ui.compositionBase(target!==project),undefined);
    assert.deepEqual([...ui.compositionBase(target===project).selection],initialSelection);
    assert.ok(ui.deferBody(target)&&ui.deferBody(target,previousSave));
    assert.ok(await ui.toggle()&&await ui.toggle());
    assert.equal(doc.generation,g);
    assert.equal(resumed,0);
    target.value=initial;
    composition('end',target);
    assert.equal(ui.compositionBase(target===project),undefined);
    assert.equal(resumed,1,'restore previous save after cancellation');
    assert.equal(doc.generation,g);
    assert.equal(commits.length,count,'cancelling composition must preserve the formatting undo step');
    composition('start',target);
    for(const suffix of ['t','tong','通知']){
      target.value=initial+suffix;
      target.setSelectionRange(target.value.length,target.value.length);
      assert.ok(ui.deferBody(target));
    }
    assert.ok(ui.deferBody(target,previousSave));
    composition('end',target);
    assert.equal(resumed,1,'no stale save on commit');
    assert.equal(commits.length,count+1);
    assert.equal(commits[count].field,target);
    assert.equal(commits[count].base.old,initial);
    assert.deepEqual([...commits[count].base.selection],initialSelection);
    assert.equal(doc.generation,g+1);
    assert.equal(ui.deferBody(target),false);
  }
  console.log('PASS letter and notice commit one revision, never cache marked text, resume prior edit after cancellation');
  let resolveFlush;
  env.letterFinishWrites=()=>new Promise(resolve=>{resolveFlush=resolve});
  const closing=doc.finishWrites();
  const prior=events.length;
  composition('start',project);
  assert.equal(ui.confirmed(),false);
  nodes.save.onclick();
  assert.equal(events.length,prior,'save signal during composition');
  assert.equal(await doc.finishWrites(),false);
  resolveFlush('');
  assert.equal(await closing,false,'composition started during write');
  composition('end',project);
  env.letterFinishWrites=async()=>'存档未完成';
  assert.equal(await doc.finishWrites(),'存档未完成');
  env.letterFinishWrites=async()=>'';
  assert.equal(await doc.finishWrites(),'');
  nodes.save.onclick();
  assert.equal(events.at(-1),'save');
  console.log('PASS close preflight protects composition before and during flush, with original errors intact');
}
run().catch(error=>{console.error(error);process.exitCode=1});
