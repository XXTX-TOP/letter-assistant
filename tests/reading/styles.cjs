// node tests/reading/styles.cjs — no browser, storage, original document or network.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=name=>fs.readFileSync(path.resolve(__dirname,'../../src',name+'.js'),'utf8');
class Element {
 constructor(tag,ns){
  this.tagName=tag.toUpperCase();this.localName=tag;this.namespaceURI=ns;this.style={};this.attrs={};
  this.children=[];this.value='';this.validity={valid:true};this.clientWidth=360;
 }
 get firstChild(){return this.children[0]}
 setAttribute(k,v){this.attrs[k]=v}
 setAttributeNS(ns,k,v){this.setAttribute(k,v)}
 removeAttributeNS(ns,k){delete this.attrs[k]}
 insertBefore(el){this.append(el)}
 append(...items){for(const el of items){this.children.push(el);el.parentNode=this}}
 replaceChildren(...items){this.children=[];this.append(...items)}
 get ownerDocument(){return document}
 showModal(){this.open=true}
 close(){this.open=false;this.onclose()}
 remove(){this.parentNode.children=this.parentNode.children.filter(x=>x!==this)}
 focus(){} select(){} addEventListener(){}
 *all(){yield this;for(const el of this.children)yield* el.all()}
}
const document={body:new Element('body'),createElement:t=>new Element(t),createElementNS:(ns,t)=>new Element(t,ns)};
const table=new Map(),localStorage={get length(){return table.size},key:n=>[...table.keys()][n],
 getItem:k=>table.get(k)??null,removeItem:k=>table.delete(k),setItem:(k,v)=>table.set(k,v)};
let output;
function boot(){
 const ctx=vm.createContext({document,localStorage,Blob,northLayout:require('../../src/layout.js'),
  download:(blob,name)=>{output={blob,name}}});
 for(const name of ['word-style','word-review','word-view','smart-format/plan','smart-format/engine','reading/styles'])
  vm.runInContext(src(name),ctx,{filename:name+'.js'});
 return ctx;
}
const get=k=>Array.from(document.body.all()).find(x=>x.name===k);
const click=k=>get(k).onclick();
function set(k,value){const el=get(k);el.value=String(value);(el.oninput||el.onchange)()}
const raw=x=>JSON.parse(JSON.stringify(x));
async function check(){
 const ctx=boot(),api=ctx.letterStyles;
 assert.equal(api.current(),null);
 const suggested=raw(ctx.letterSmartFormat.profile('reference')),original=raw(suggested);
 api.open(suggested);
 assert.equal(get('size').value,16);
 set('role','heading5');click('only');set('size',15);
 set('rule','auto');set('line',1.25);set('unit','chars');set('indent',1.5);
 set('before',6);set('after',0);set('keepNext','no');set('align','right');
 set('name','虚构规则');set('paper','A5');set('l',18);
 assert.equal(api.current(),null);
 const preview=Array.from(document.body.all()).find(x=>x.className==='ls-active');
 assert.equal(preview.style.fontSize,'15pt');assert.equal(preview.style.textIndent,'1.5em');
 assert.equal(preview.style.paddingTop,'6pt');assert.equal(preview.style.textAlign,'right');
 click('save');assert.equal(table.size,1);const key=localStorage.key(0);
 await click('export');assert.equal(output.name,'排版规则.json');
 const saved=JSON.parse(await output.blob.text());
 assert.deepEqual(saved,JSON.parse(table.get(key)));
 assert.deepEqual(Object.keys(saved.profile),['heading5']);
 assert.equal(saved.layout.l,1020);assert.equal(saved.layout.paper,'A5');
 const style=saved.profile.heading5;
 assert.equal(style.line,300);assert.equal(style.before,120);assert.equal(style.after,0);
 assert.equal(style.keepNext,false);assert.equal(style.chars,'150');
 click('copy');assert.notEqual(get('name').value,saved.name);click('close');
 assert.equal(api.current(),null);assert.deepEqual(suggested,original);
 const next=boot(),ui=next.letterStyles;ui.open();set('source',key);click('select');
 assert.deepEqual(raw(ui.current()),saved);
 ui.open();get('use').checked=false;get('use').onchange();click('select');
 assert(get('close'));click('close');assert.deepEqual(raw(ui.current()),saved);
 ui.open();const delayed=Array.from(document.body.all()).find(x=>x.type==='file');
 delayed.files=[output.blob];const pending=delayed.onchange();set('source','paper');await pending;
 assert.equal(get('name').value,'论文通用');click('close');assert.deepEqual(raw(ui.current()),saved);
 ui.open({format:'letter-body-style/1',style:original.body});click('only');set('name','仅正文');
 click('save');const ownBody=JSON.parse(table.get('letter.style.rules.v1:仅正文'));
 assert.deepEqual(ownBody.profile,{body:original.body});set('size',12);click('save');
 assert.deepEqual(JSON.parse(table.get('letter.style.rules.v1:仅正文')),ownBody);click('close');
 assert.deepEqual(raw(ui.current()),saved);
 const stale=ui.current();stale.profile.heading5.size=8;assert.equal(ui.current().profile.heading5.size,15);
 ui.open();set('size',77);click('select');assert(get('close'));click('close');
 assert.deepEqual(raw(ui.current()),saved);
 ui.open();set('paper','A4');set('l',400);click('select');assert(get('close'));click('close');
 assert.deepEqual(raw(ui.current()),saved);
 ui.open();const input=Array.from(document.body.all()).find(x=>x.type==='file');
 input.files=[output.blob];await input.onchange();assert.equal(get('name').value,'虚构规则');
 input.files=[new Blob(['{"profile":{"__proto__":{}}}'])];await input.onchange();
 click('select');assert.deepEqual(raw(ui.current()),saved);
 assert.throws(()=>ui.open({body:{...style,bold:true}}));
 assert.throws(()=>ui.open({body:{...style,font:'url(x)'}}));
 assert.throws(()=>ui.open({...saved,format:'other/1'}));
 assert.equal(document.body.children.length,0);
 // Real planner and XML property writer, using a synthetic paragraph tree.
 const block={id:'x',kind:'paragraph',text:'示例',locked:false},other={...block,id:'y'};
 const plan=next.letterFormatPlan.plan([block,other],[{id:'x',role:'heading',level:5,uncertain:false},
   {id:'y',role:'body',uncertain:false}],ui.current().profile,['x','y']);
 assert.equal(plan.changes.length,1);assert.equal(plan.skipped[0].reason,'no-style');
 const p=new Element('p','w'),r=new Element('r','w');r.append(new Element('t','w'));p.append(r);
 next.p=p;next.after=plan.changes[0].after;
 vm.runInContext('wordStyle.apply(p,wordReview.applicable(after,{}))',next);
 const attr=(tag,k)=>Array.from(p.all()).find(el=>el.localName===tag).attrs['w:'+k];
 assert.equal(attr('spacing','line'),'300');assert.equal(attr('spacing','lineRule'),'auto');
 assert.equal(attr('spacing','before'),'120');assert.equal(attr('ind','firstLineChars'),'150');
 assert.equal(attr('keepNext','val'),'0');assert.equal(attr('sz','val'),'30');
 assert.equal(attr('jc','val'),'right');assert.equal(attr('rFonts','eastAsia'),style.font);
 assert.equal(block.style,undefined);assert.equal(other.style,undefined);
 console.log('PASS synthetic panel, JSON round trip, selection, isolation, invalid inputs, preview styles and Word paragraph properties');
}
// Run the real producer's sample, validation and output in its own closure.
// Only the test exposes the payload factory, no product internals are exported.
async function handoff(){
 table.clear();
 const ctx=boot(),ui=ctx.letterStyles;
 const producer=src('reading/profiles');
 const factory=vm.runInContext(producer.slice(0,producer.indexOf(' function readPersonal('))+
  'return {sample,output};})();',ctx);
 const school=factory.sample('paper');
 const example=factory.output(school);
 ui.open(example);click('select');
 assert.deepEqual(raw(ui.current().profile),raw(example.styles));
 assert.equal(ui.current().base,'paper');assert.equal(table.size,0);
 const privateText='SYNTHETIC-NEVER-STORE';
 school.example=false;
 school.source={kind:'personal',title:privateText};
 school.scope={type:'school',name:privateText,degree:'硕士',major:'测试',year:'2030',stage:'送审'};
 school.rows={body:{...school.rows.body,indentUnit:'char',indent:'2',line:'1.5',rule:'auto',
  before:'0',after:'3',keepLines:'no',latin:privateText,scope:privateText},
  heading2:school.rows.heading2,part:school.rows.body,chapter:{scope:privateText}};
 const payload=raw(factory.output(school));
 assert.deepEqual(Object.keys(payload.styles).sort(),['body','heading2']);
 ui.open(payload);assert.equal(get('name').value.includes(privateText),false);
 set('name','  送审版式  ');click('save');
 assert.equal(boot().letterStyles.current(),null); // saved, not confirmed yet
 click('select');
 const chosen=raw(ui.current());
 assert.equal(chosen.name,'送审版式');assert.deepEqual(chosen.profile,payload.styles);
 assert.equal(chosen.profile.body.indent,480);assert.equal(chosen.profile.body.chars,'200');
 const next=boot(),restart=next.letterStyles;
 assert.deepEqual(raw(restart.current()),chosen);
 restart.open();assert.equal(get('name').value,'送审版式');
 assert.equal(get('source').value,'letter.style.rules.v1:送审版式');
 set('size',14);await click('export');
 const edited=JSON.parse(await output.blob.text());
 assert.equal(edited.profile.body.indent,560);assert.equal(edited.profile.body.chars,'200');
 click('close');
 assert.deepEqual(raw(boot().letterStyles.current()),chosen);
 const plan=next.letterFormatPlan.plan([{id:'p',kind:'paragraph',text:privateText,locked:false}],
  [{id:'p',role:'body',uncertain:false}],restart.current().profile,['p']);
 assert.deepEqual(raw(plan.changes[0].after),payload.styles.body);
 const office=factory.sample('office');
 office.example=false;office.scope={type:'office',name:privateText,stage:'拟稿',year:'2031'};
 office.source={kind:'personal'};office.rows={heading1:office.rows.heading1};
 const org=raw(factory.output(office));
 restart.open();
 const file=Array.from(document.body.all()).find(x=>x.type==='file');
 file.files=[new Blob([JSON.stringify(org)])];await file.onchange();
 assert.equal(get('role').value,'heading1');set('name','机构拟稿');click('save');click('close');
 assert.deepEqual(raw(boot().letterStyles.current()),chosen); // cancelled, retain previous selection
 restart.open(org);set('name','机构拟稿');click('select');
 assert.deepEqual(raw(boot().letterStyles.current().profile),org.styles);
 assert(!JSON.stringify([...table]).includes(privateText));
 assert.throws(()=>restart.open({...org,styles:{}}));
 const incomplete=raw(payload);delete incomplete.styles.heading2;
 assert.throws(()=>restart.open(incomplete));
 const stale=raw(payload);stale.styles.body.size=14;
 assert.throws(()=>restart.open(stale));
 assert.throws(()=>restart.open({...org,styles:{part:org.styles.heading1}}));
 assert.deepEqual(raw(restart.current().profile),org.styles);
 const activeKey=table.get('letter.style.selected.v1'),saved=table.get(activeKey);
 table.set(activeKey,'{');assert.equal(boot().letterStyles.current(),null);
 table.set(activeKey,saved);
 restart.open();set('size',17);click('select');
 assert.equal(boot().letterStyles.current(),null); // same name but unsaved changes
 assert(!JSON.stringify([...table]).includes(privateText));
 console.log('PASS school/office handoff, exact saved selection on restart, stale input rejection and metadata exclusion');
}
check().then(handoff).catch(e=>{console.error(e);process.exitCode=1});
