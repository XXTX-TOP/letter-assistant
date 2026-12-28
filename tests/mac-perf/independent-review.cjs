'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const host=fs.readFileSync(__dirname+'/form-semantic.cjs','utf8');
const stop=host.indexOf("\ntest('");assert.ok(stop>0);
const packed=require('node:child_process').execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'from completion_catalog import embed_completion',
 'parts="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy".split()',
 'print(embed_completion(chr(10).join(Path("src",name+".js").read_text(encoding="utf8") for name in parts),Path(".")))'
].join('\n')],{encoding:'utf8',maxBuffer:2*1024*1024});
const page=vm.runInNewContext(host.slice(0,stop)+'\nscripts.splice(0,5,new vm.Script(packed));page',{packed,require,__dirname,Event,AbortController,setImmediate});
const read=p=>({field:p.el.value,visible:p.hints().map(m=>m.suffix),sent:p.requests.map(({action,prefix,recent})=>({action,prefix,recent}))});
function example(id,value,heading='',kind='工作联系函'){
 const body=kind==='工作联系函'?'body':'docBody';
 const t=page({id:body,kind,local:true});
 if(heading)t.element(body==='body'?'subject':'docTitle',heading,body==='body'?{}:{form:t.project,dataset:{doc:'title'}});
 t.edit(value);t.advance(610);assert.equal(t.el.value,value);
 const {visible,sent}=read(t);
 if(id.startsWith('C')){
  assert(!visible.some(x=>/报销|差旅|财务|发票/u.test(x)),id+': stale heading');
  assert(sent.every(x=>!JSON.stringify(x).includes(heading)),id+': title must remain local');
 }else{
  assert.equal(visible.filter(Boolean).length,0,id+': local veto');
  assert.equal(sent.length,0,id+': no request on revoked or private context');
 }
}
(async()=>{
const prior='各方另行沟通。'.repeat(18),line='请统筹后续事宜。';
example('A1',prior+'开户行：合成支行。'+line);
example('A2',prior+'合同编号：合成甲。'+line);
example('A3',prior+'会议不同意报销。'+line);
for(const label of ['开 户 银 行','收款　银行','纳税人识别号','持卡人','银行户名','联行号','存折号','税号','卡　号','银行行号']){
 example('private-'+label,prior+label+'：合成。'+line);
 example('new-line-'+label,label+'：合成。\n'+line);
}
example('B1','请勿提交培训签到表。\n请补交培','关于培训签到表的函');
example('B2','请勿提交培训签到表。\n请补交培');
example('C1','各位业主，请核对','关于差旅报销的通知','通知');
example('C2','请各位业主核对','关于差旅报销的通知','通知');
for(const actor of ['各位业主','广大居民','各位客户','供应商','各位住户']){
 for(const split of ['，','：','。\n']){
  example('C-'+actor,actor+split+'请核对','关于差旅报销的通知','通知');
 }
}
const p=page({local:true,id:'docTitle',kind:'对外通知'});
const title='关于预算调整的请';
p.edit(title);p.advance(90);
const body=p.element('docBody','',{tagName:'TEXTAREA',type:'textarea',maxLength:5000,form:p.project,dataset:{doc:'body'},selectionStart:0,selectionEnd:0});
Object.setPrototypeOf(body,p.c.HTMLTextAreaElement.prototype);
body.focus();p.click(body);
assert.equal(p.messages.filter(x=>x.op==='open').length,2);
assert(p.send({value:line,start:line.length,seq:1}));p.advance(601);
assert.equal(p.el.value,title);assert.equal(body.value,line);
assert.equal(p.requests.length,1);
assert.equal(p.requests[0].prefix,line);
assert(!Object.hasOwn(p.requests[0],'recent'));
assert(!JSON.stringify(p.requests).includes(title));
assert.equal(p.hints().at(-1).suffix,'');
const q=page({local:true}),handlers=q.c.webkit.messageHandlers,first=handlers.letterSemantic;
const other=[];handlers.letterSemantic={postMessage:m=>other.push(m)};
// A rejected attempt can still be releasing the shared slot. Observe each
// attempt before changing the bridge or granting access to the next edit.
const settle=()=>new Promise(done=>setImmediate(done));
q.edit(line);q.advance(610);await settle();
assert.equal(q.requests.length+other.length,0);
handlers.letterSemantic=first;
q.edit('请各方另行协商。');q.advance(610);await settle();
assert.equal(q.requests.length+other.length,0);
q.c.letterSemanticCompletion.setReady(true);
assert.equal(q.requests.length+other.length,0);
q.edit('请统筹后续事宜。');q.advance(0);await settle();
assert.equal(other.length,0);
assert.equal(q.requests.length,1);
assert.equal(q.requests[0].prefix,'请统筹后续事宜。');
q.c.letterSemanticCompletion.setReady(false);
await q.reply('合成迟到建议。');
assert.equal(q.hints().filter(x=>x.suffix).length,0);
assert.equal(q.el.value,'请统筹后续事宜。');
console.log('PASS private labels, revoked topic, audience, field isolation and endpoint re-authorization');
})().catch(e=>{console.error(e);process.exitCode=1});
