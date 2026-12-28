// One offline event trace using the same compiled policy and textarea handlers as the editor.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const policy=require('node:child_process').execFileSync('python3',['-B','-c',`
from pathlib import Path
from completion_catalog import embed_completion
parts=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion','completion-policy']
print(embed_completion(chr(10).join(Path('src',p+'.js').read_text(encoding='utf8') for p in parts),Path('.')))
`],{cwd:root,encoding:'utf8',maxBuffer:2*1024*1024});
class Element{
 constructor(){this.listeners={};this.children=[];this.dataset={};this.classList={contains:()=>false,remove(){}}}
 setAttribute(){}
 append(...items){this.children.push(...items)}
 replaceChildren(){this.children=[]}
 addEventListener(type,fn){this.listeners[type]=fn}
}
class Area extends Element{
 closest(){return null}
 getClientRects(){return [1]}
 getBoundingClientRect(){return {}}
 insertAdjacentElement(where,panel){this.panel=panel}
}
const field=Object.assign(new Area(),{id:'body',isConnected:true,maxLength:-1});
const document=Object.assign(new Element(),{activeElement:field,body:new Element(),createElement:()=>new Element()});
const pending=new Map(),writes=[];
let id=0;
const env={AbortController,document,HTMLTextAreaElement:Area,window:new Element(),projectUI:{active:false},revision:0,
 getComputedStyle:()=>({direction:'rtl'}),setInterval:()=>0,clearInterval(){},
 setTimeout(fn){pending.set(++id,fn);return id},clearTimeout:key=>pending.delete(key)};
vm.runInNewContext(policy+'\n'+fs.readFileSync(path.join(root,'src/inline-completion.js'),'utf8'),env);
vm.runInNewContext(fs.readFileSync(path.join(root,'src/semantic-completion.js'),'utf8'),env);
const resolve=vm.runInNewContext("line=>letterCompletionPolicy.resolveInline('工作联系函',line)",env);
function send(type,data={}){
 let prevented=false;
 document.listeners[type]({target:field,preventDefault(){prevented=true},stopPropagation(){},...data});
 return prevented;
}
function settle(){
 for(let turn=0;pending.size&&turn<5;turn++)for(const [key,fn] of [...pending])if(pending.delete(key))fn();
 assert.equal(pending.size,0);
}
function place(left,right=''){
 field.value=left+right;field.selectionStart=field.selectionEnd=left.length;
}
document.execCommand=(cmd,ui,text)=>{
 assert.equal(cmd,'insertText');assert.equal(field.selectionStart,field.selectionEnd);
 writes.push(text);place(field.value.slice(0,field.selectionStart)+text,field.value.slice(field.selectionEnd));
 env.revision++;send('input',{inputType:'insertText'});return true;
};
function type(left,right=''){place(left,right);send('input',{inputType:'insertText'});settle()}
const tab=extra=>send('keydown',{key:'Tab',...extra});
const visible=()=>!!field.panel&&!field.panel.hidden;
// Moving to an equally eligible line, selecting text or switching to a
// different draft before the next task cannot trigger a new suggestion.
for(const change of [
 ()=>{field.selectionStart=field.selectionEnd=1},
 ()=>{field.selectionStart=0},
 ()=>{env.revision++},
 ()=>{place('请检查消')}
]){
 place('消\n消');send('input',{inputType:'insertText'});change();settle();
 assert(!visible(),'queued for an obsolete caret or revision');assert(!tab());
}
for(const [left,word] of [['消','消防'],['存','存在'],['现场仍存','现场仍存在'],['故','故障'],['设备故','设备故障'],
 ['施工单','施工单位'],['给排','给排水'],['往后余','往后余生']]){
 type(left);assert(visible(),left);assert(tab(),left);assert.equal(field.value,word);
}
for(const [left,option] of [['施工','单位'],['请施工','单位'],['请联系施工','单位'],['空','调'],['往后','余生']]){
 type(left);assert(visible(),left);assert(!tab());assert.equal(field.value,left);
 const tail=left.startsWith('往')?'。':left==='空'?'待检。':'到场。';
 type(left,tail);assert(visible(),left);
 const choice=field.panel.children[2].children.find(el=>el.textContent===option);
 assert(choice,left);choice.listeners.click();assert.equal(field.value,left+option+tail);
}
for(const [left,right] of [['给排','设备正常。'],['消','，请核实。'],['存','\n下一段']]){
 type(left,right);assert(tab());assert.equal(field.value,left+resolve(left).suffix+right);
}
for(const [left,right] of [['消','防通道'],['消防','系统正常'],['请施工','单位到场'],['给排','水管网'],['往后','余生'],['空','调正常'],
 ['请联系施工','单'],['消防','统正常'],['故','障'],['存','在'],['请施工','施工单位到场，后续保留。']]){
 type(left,right);assert(!visible(),left);assert(!tab());assert.equal(field.value,left+right);
}
for(const line of ['姓名，施工','电话，存','无需联系施工','库存','事故','保存','故障编号','往后余生','设备故障'])assert(!resolve(line),line);
assert.equal(resolve('文件存').suffix,'储');
assert.equal(resolve('往后').suffix,null);
assert.notEqual(resolve('往后').alternatives[0],'余生');
assert(!resolve('关于安排，往后')?.alternatives.includes('余生'));
place('');send('compositionstart');place('给排');send('compositionend',{data:'给排'});
send('input',{});settle();assert(visible());assert.equal(field.value,'给排');assert(tab());assert.equal(field.value,'给排水');
// The next character may be typed or accepted. Both paths must preserve
// the previous edit. A held Tab must not commit two consecutive hints.
type('消');assert(tab());settle();assert(visible(),'next hint after accepting 防');
assert(field.panel.children[0].textContent.includes('系统'));
assert(!tab({repeat:true}));assert.equal(field.value,'消防');
type('请联系施');assert(visible());
type('请联系施工');assert(visible());
const staleChoice=field.panel.children[2].children.find(el=>el.textContent==='单位');
assert(staleChoice);type('请联系施工单');staleChoice.listeners.click();
assert.equal(field.value,'请联系施工单');assert(tab());assert.equal(field.value,'请联系施工单位');
type('现场存');assert(tab());assert.equal(field.value,'现场存在');
type('现场存在故');assert(tab());assert.equal(field.value,'现场存在故障');
for(const [left,end] of [['请联系维保人','员'],['照明灯','具'],['检查供水设','备']]){
 type(left);assert(visible(),left);assert(tab(),left);assert.equal(field.value,left+end);
}
// An existing ambiguous open term takes precedence over a narrower family.
type('检查供水管');assert(visible());assert(!tab());assert.equal(field.value,'检查供水管');
type('施工');assert(send('keydown',{key:'Escape'}));assert(!visible());assert(!tab());
const count=writes.length;
for(const opts of [{isComposing:true},{keyCode:229},{shiftKey:true},{repeat:true},{defaultPrevented:true}]){
 type('消');assert(!tab(opts));
}
type('消');send('compositionstart');place('消fang');send('input',{inputType:'insertCompositionText',isComposing:true});
assert(!tab());place('消防');send('compositionend',{data:'防'});assert(!tab());settle();assert(!visible());
type('消');send('compositionstart');send('compositionend',{data:''});settle();assert(!tab());
type('消');place('消','防');assert(!tab());
type('消');field.selectionStart=0;assert(!tab());
type('消');env.revision++;assert(!tab());
type('消');send('focusout');assert(!tab());
assert.equal(writes.length,count);
field.id='docBody';env.projectUI={active:true,kind:'对外通知',stamp:1};
type('消','设施');assert(visible());assert(!tab());
type('消','设施');field.panel.children[2].children.find(el=>el.textContent==='防').listeners.click();
assert.equal(field.value,'消防设施');
type('请联系施工单','到场。');assert(tab());assert.equal(field.value,'请联系施工单位到场。');
// No model or process: hold a synthetic reply at the actual provider seam.
(async()=>{
 const calls=[];
 assert(env.letterCompletion.registerProvider({enabled:()=>true,
  suggest:(ctx,signal)=>new Promise(reply=>calls.push({ctx,signal,reply}))}));
 type('关于项目事项，','\n合成右侧内容。');assert.equal(calls.length,1);
 assert.equal(calls[0].ctx.prefix,'关于项目事项，');assert(!calls[0].ctx.recent);
 type('请联系施工单');assert(calls[0].signal.aborted);
 // Drain the provider's cross-realm Promise and its finally handler before
 // simulating the next keyboard event. This does not advance the fake timers.
 calls[0].reply('迟到文字。');await new Promise(setImmediate);
 assert(tab());assert.equal(field.value,'请联系施工单位');settle();assert.equal(calls.length,1);
 type('关于项目事项，');assert.equal(calls.length,2);
 env.projectUI.stamp++;calls[1].reply('迟到文字。');await new Promise(setImmediate);
 assert(!visible());assert(!tab());assert.equal(field.value,'关于项目事项，');
 type('账号待核实，');assert.equal(calls.length,2);
 console.log('PASS short Chinese completions, explicit choices, retained tail, duplicate prevention, Tab, IME, stale provider and draft');
})().catch(e=>{console.error(e);process.exitCode=1});
