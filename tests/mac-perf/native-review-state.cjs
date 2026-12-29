// Node only. Execute the same page guard embedded by MacWorkspace, with a
// synthetic editor and no WebKit, document text, files or model service.
'use strict';
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('packaging/MacWorkspace.swift','utf8');
const script = source.split('private func inspectEditor(')[1].split('"""')[1];
const guard = new vm.Script('(function(){'+script+'})()');
function fixture(){
 const el={id:'body',selectionStart:2,selectionEnd:4,matches:()=>true,closest:()=>null,getClientRects:()=>[{}]};
 const ctx={dispatchHub:{},letterGuide:{},filing:{},previewSync:{composing:()=>false},
  document:{activeElement:el,body:{classList:{contains:k=>k==='reading'&&ctx.mode}},getElementById:()=>ctx.paper,
   querySelector:()=>ctx.dialog,querySelectorAll:()=>[]},
  paper:{firstChild:{}},mode:false,letterIdentity:Symbol(),revision:3,projectUI:{stamp:4,kind:'函'},
  pending:0,wordSession:{busy:false},ignoreMode:true,reading:false,reviewID:'a',verifying:false};
 const sandbox=vm.createContext(ctx);
 return {ctx,el,check:()=>guard.runInContext(sandbox)};
}
const failures=[];
function test(name,change,ai=false,initial=false){
 const f=fixture();f.ctx.mode=initial;
 assert.ok(f.check());
 f.ctx.verifying=true;
 change(f.ctx,f.el);
 const state=f.check();
 if(ai ? (state===true||state===2) : !!state)failures.push(name);
}
test('same-page new letter',s=>s.letterIdentity=Symbol());
test('edited draft',s=>++s.revision);
test('same-kind project replacement',s=>++s.projectUI.stamp);
test('read-only transition',s=>s.mode=true);
test('second Word original',s=>s.paper.firstChild={},false,true);
test('selection cleared',(_,e)=>e.selectionEnd=e.selectionStart,true);
test('selection moved',(_,e)=>++e.selectionStart,true);
test('read-only field',(_,e)=>e.readOnly=true,true);
test('disabled field',(_,e)=>e.disabled=true,true);
test('different control',s=>s.document.activeElement={...s.document.activeElement},true);
test('old ticket',s=>s.reviewID='b');
test('covered by regional editor',s=>s.letterRegional={isOpen:()=>true});
test('modal',s=>s.dialog={});
test('IME',s=>s.previewSync.imePending=true);
test('pending open',s=>s.pending=1);
test('import busy',s=>s.wordSession.busy=true);
assert.deepEqual(failures,[],'stale action admitted: '+failures.join(', '));
const f=fixture();
assert.equal(f.check(),2);f.ctx.verifying=true;assert.equal(f.check(),2);assert.ok(!f.check());
const read=fixture();read.ctx.mode=true;assert.equal(read.check(),1);
read.ctx.verifying=true;assert.equal(read.check(),1);
const palette=fixture();palette.ctx.ignoreMode=false;
assert.ok(palette.check());palette.ctx.mode=true;assert.ok(!palette.check());
console.log('PASS 16 context negatives, single consumption, editable and read-only routes, palette mode');
