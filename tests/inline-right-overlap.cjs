'use strict';
// Exercise the real schedule, chooser and Tab without a browser or model.
// Fixed candidates keep the overlap boundary independent of lexicon changes.
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const controller=new vm.Script(fs.readFileSync(require.resolve('../src/inline-completion.js'),'utf8'));
class Element {
 constructor(){this.listeners={};this.dataset={};this.children=[];this.classList={contains:()=>false,remove(){}}}
 setAttribute(){}
 addEventListener(name,fn){this.listeners[name]=fn}
 append(...items){this.children.push(...items)}
 replaceChildren(){this.children=[]}
 closest(){return null}
 getClientRects(){return [1]}
 insertAdjacentElement(_,panel){this.panel=panel}
}
function edit(left,right,primary,options,shared=false){
 const field=Object.assign(new Element(),{id:'body',value:left+right,selectionStart:left.length,
  selectionEnd:left.length,isConnected:true,maxLength:-1});
 const writes=[],document=Object.assign(new Element(),{activeElement:field,body:new Element(),createElement:()=>new Element()});
 document.execCommand=(cmd,ui,text)=>{
  assert.equal(cmd,'insertText');writes.push(text);
  field.value=left+text+right;field.selectionStart=field.selectionEnd=left.length+text.length;
  return true;
 };
 let idle;
 const decision={type:shared?'shared':primary?'unique':'choices',source:shared?'general-shared':'word',
  suffix:primary,alternatives:options,count:options.length};
 controller.runInNewContext({document,window:new Element(),HTMLTextAreaElement:Element,revision:0,projectUI:{active:false},
  getComputedStyle:()=>({direction:'rtl'}),setInterval:()=>0,clearInterval(){},
  setTimeout(fn){idle=fn;return 1},clearTimeout(){idle=null},
  letterCompletionPolicy:{hasKind:()=>true,shortWord:()=>({head:left.slice(-1)}),
   resolveInline:()=>decision,validSuffix:x=>typeof x==='string'&&x.length>0}});
 document.listeners.input({target:field,inputType:'insertText'});
 idle();
 return {field,writes,visible:!!field.panel&&!field.panel.hidden,
  tab(){let used=false;document.listeners.keydown({target:field,key:'Tab',preventDefault(){used=true},stopPropagation(){}});return used},
  click(value){field.panel.children[2].children.find(x=>x.textContent===value)?.listeners.click()}};
}
for(const row of [
 ['请联系施','单位到场。','工',['工','工单位']],
 ['设备故','复盘待办。','障',['障','障复盘']],
 ['请联系施','方案待定。',null,['工方案','工单位']],
 ['请联系施','安全管理。','工安全管理',['工安全管理']],
 ['请联系施','许可证到期。','工许可证',['工许可证']],
 ['请联系施','单位','工单位',['工单位']],
 ['请联系施','位到场。','工单位',['工单位']],
 ['施工','单据。',null,['单位','人员']],
 ['设备故','复盘待办。','障复盘',['障复盘表','障复盘单'],true]
]){
 test('abstain without promoting alternatives: '+row[0]+'｜'+row[1]+' '+row[2],()=>{
  const s=edit(...row);
  if(s.visible)for(const x of row[3])s.click(x);
  assert.equal(s.tab(),false);
  assert.equal(s.visible,false);
  assert.deepEqual(s.writes,[]);
  assert.equal(s.field.value,row[0]+row[1]);
  assert.equal(s.field.selectionStart,row[0].length);
 });
}
test('safe click and Tab preserve unrelated right text exactly',()=>{
 const right='到场，核对单位。😀\n第二行';
 const a=edit('请联系施',right,'工',['工','工单位']);
 assert(a.visible);a.click('工单位');assert.deepEqual(a.writes,['工单位']);
 assert.equal(a.field.value,'请联系施工单位'+right);
 const b=edit('设备故',right,'障',['障','障复盘']);
 assert(b.visible);assert(b.tab());assert.deepEqual(b.writes,['障']);
 assert.equal(b.field.value,'设备故障'+right);
});
