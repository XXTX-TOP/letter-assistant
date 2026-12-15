'use strict';
// A presentation unit test. No browser, helper, network, real codes or files.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const peer=require('../src/peer-state.js');
const native={peerPresentation:peer};
vm.runInNewContext(fs.readFileSync(require.resolve('../windows-native/peer.js'),'utf8'),native);
const self={name:'演示',id:'a'.repeat(64),host:true};
const host={event:'status',self,people:[self],phase:'host',mode:'host',rooms:[],pending:[],
 room:'DEMO',conflicts:[],rev:1,serial:0,dirty:false,out:0,in:0};
const guest={...host,mode:'browse',phase:'browse',room:'',people:[],internet:true};
const first={...host,internet:true,exchange:'offer',exchangeCode:'LA3-sample'};
const reply={...guest,mode:'guest',phase:'connecting',exchange:'reply',exchangeCode:'LR3-sample'};
function view(s){
 const a=peer.access(s),lines=[];
 native.desktopPeerEvent(JSON.stringify(s),(...row)=>lines.push(row));
 const h=lines[0];
 assert.equal(h[1],peer.status(s));
 assert.deepEqual(h.slice(11),[s.internet?'1':'0',a.out,a.copy,a.input,a.submit,a.hint,a.renew]);
 assert(h.length<24);
 assert(!JSON.stringify([h.slice(0,9),...lines.slice(1)]).includes('3-sample'));
 return a;
}
assert.equal(view({...host,invite:'LA2-sample'}).renew,'');
assert.equal(view({...host,overlay:true,exchange:'offer',exchangeCode:'LA3-sample'}).out,'');
assert.equal(view(guest).submit,'生成回码');
assert.equal(view({...first,exchange:'gathering'}).out,'');
assert.equal(view(first).copy,'复制邀请');
assert(view(first).input.includes('LR3-'));
assert.equal(view({...first,exchange:'checking'}).input,'');
assert.equal(view({...first,exchange:undefined,phase:'waiting'}).renew,'');
assert.equal(view(reply).copy,'复制回码');
assert.equal(view(reply).input,'');
assert.equal(view({...reply,phase:'confirm',pending:[{key:'k',peer:self,code:'00000000'}]}).out,'');
assert.equal(view({...reply,exchange:undefined,phase:'online'}).input,'');
assert(view({...reply,exchange:undefined,phase:'offline'}).hint.includes('原房间'));
assert.equal(view({...reply,phase:'ended'}).out,'');
assert.equal(view({...host,internet:true,people:[self,{name:'另一端',id:'b'.repeat(64)}]}).renew,'邀请下一位');
console.log('PASS synthetic panel states · shared Mac/Win commands · no codes in summaries');
