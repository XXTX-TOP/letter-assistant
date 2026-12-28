'use strict';
// Run at the root of a clean git archive of the specified commit, no application.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'), {createRequire}=require('node:module');
const dir=path.resolve('tests/mac-perf'),test=path.join(dir,'form-semantic.cjs');
const fixture=fs.readFileSync(test,'utf8'),end=fixture.indexOf("\ntest('");
assert.ok(end>0 && fixture.includes('function page('),'unrecognized fixture');
const packed=require('node:child_process').execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'from completion_catalog import embed_completion',
 'parts="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy".split()',
 'print(embed_completion(chr(10).join(Path("src",name+".js").read_text(encoding="utf8") for name in parts),Path(".")))'
].join('\n')],{encoding:'utf8',maxBuffer:2*1024*1024});
const page=vm.runInNewContext(fixture.slice(0,end)+'\nscripts.splice(0,5,new vm.Script(packed));page',
  {packed,require:createRequire(test),__dirname:dir,Event,AbortController,setImmediate});
const rows=fs.readFileSync(path.join(__dirname,'examples.tsv'),'utf8').trimEnd().split('\n');
assert.equal(rows.length,6);
let atMs;
function sample(left,id='body'){
  const p=page({local:true,enabled:false,id});
  p.edit(left);
  const seq=p.events.length;
  const idle=p.c.letterCompletion.localDelay;
  assert(Number.isSafeInteger(idle)&&idle>=0);
  atMs??=idle;assert.equal(idle,atMs);
  if(idle)p.advance(idle-1);
  assert.equal(p.hints().length,0);
  p.advance(idle?1:0);
  const hint=p.hints().at(-1);
  p.advance(600);
  assert.equal(p.el.value,left);
  assert.equal(p.events.length,seq);
  assert.equal(p.requests.length,0);
  if(hint)assert.equal(hint.start,left.length);
  const choices=hint?.alternatives?.length?[...hint.alternatives]:[hint?.suffix].filter(Boolean);
  return {choices,suffix:hint?.suffix||null};
}
const output=[];
for(const row of rows){
 const fields=row.split('\t');assert.equal(fields.length,6);
 const [id,keys,simp,trad,left,expected]=fields;
 assert(id&&simp&&left&&expected&&!output.some(o=>o.id===id)&&(left+expected).endsWith(simp)&&/^[a-z]+$/.test(keys)&&trad);
 const {choices,suffix}=sample(left);
 output.push({id,layer:'committed-local-word',left,target:expected,choices,suffix,
   exactRank:choices.indexOf(expected)+1||null,startsWithRank:choices.findIndex(t=>t.startsWith(expected))+1||null});
}
assert(output.some(item=>item.choices.length),'no assistant data');
console.log(JSON.stringify({clock:'virtual',atMs,scope:'工作联系函 · local only, no UI',output},null,2));
