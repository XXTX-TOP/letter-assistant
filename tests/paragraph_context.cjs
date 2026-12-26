'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{webcrypto}=require('node:crypto');
const args=process.argv.slice(2),source=fs.readFileSync(args[0],'utf8');
let provider, calls=0;
const ctx={letterCompletion:{registerProvider(p){if(provider)return false;provider=p;return true},providerChanged(){}},webkit:{messageHandlers:{letterSemantic:{postMessage(m){calls++;return Promise.resolve(null)}}}},crypto:webcrypto,setTimeout,clearTimeout,Promise,Uint8Array,AbortController};
vm.runInNewContext(source,ctx);ctx.letterSemanticCompletion.setReady(true);
const now=()=>process.hrtime.bigint();
(async()=>{
 const rows=fs.readFileSync(args[1],'utf8').trim().split('\n').map(JSON.parse);
 let out=fs.openSync(args[2],'w');let warm=[];
 for(const row of rows.slice(0,100)){
  let c=ctx.letterSemanticCompletion.contextFor(row.kind,row.prefix,row.text.slice(-240));
  await provider.suggest(c,new AbortController().signal);
 }
 for(const row of rows){
  const w=row.text.slice(-240),t=now();const c=ctx.letterSemanticCompletion.contextFor(row.kind,row.prefix,w),elapsed=Number(now()-t);
  const before=calls,g=now();await provider.suggest(c,new AbortController().signal);let gate=Number(now()-g);
  fs.writeSync(out,JSON.stringify({id:row.id,kind:row.kind,prefix:c.prefix,recent:c.recent??null,admitted:calls>before,context_ns:elapsed,gate_ns:gate})+'\n');
 }
 fs.closeSync(out);console.log('JS actual contextFor + provider safety gate',rows.length);
})().catch(e=>{console.error(e);process.exitCode=1})
