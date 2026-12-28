'use strict';
// This runs in an isolated, networkless container, never in the control process.
// Only one field and one incremental edit arrive at a time. There is no answer key.
const A=require('node:assert/strict');
const rl=require('node:readline').createInterface({input:process.stdin,terminal:false});
async function run(){
  A.equal(process.platform,'linux');A.equal(process.getuid(),65534);
  A.ok(Number(process.versions.node.split('.')[0])>=22);
  const compiled=require('./field.cjs').compile('/unit');
  let change,n=0;
  for await(const line of rl){
    const edit=JSON.parse(line);A.equal(edit.seq,++n);
    if(!change){
      A.equal(edit.field.left,edit.value);
      change=compiled.editor(edit.field);
    }else A.equal(edit.field,undefined);
    const raw=await change(edit.value,edit.mode);
    process.stdout.write(JSON.stringify({seq:n,script:compiled.evidence.source,...raw})+'\n');
  }
}
run().catch(()=>{process.exit(2)});
