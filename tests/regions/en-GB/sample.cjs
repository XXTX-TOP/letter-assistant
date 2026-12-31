'use strict';
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const gb=require('../../../src/regions/en-GB/letters.js');
const samples=require('../../../src/regions/en-GB/examples.js');
const packParts=require('../../../src/docx.js')({},{}).packParts;
async function generate(out,font) {
  assert.equal(gb.fontFor(['Liberation Sans']),'Liberation Sans');
  assert.equal(gb.fontFor(['Arial','DejaVu Sans']),'Arial');
  assert.equal(gb.fontFor(['Noto Sans']),'Noto Sans');
  assert.throws(()=>gb.fontFor(['SimSun','Times New Roman']),/supported sans-serif/);
  assert.throws(()=>gb.parts(gb.create('notice'),'Arial'),/Complete/);
  for (const [key,value] of [['date','2026-02-29'],['subject','bad\0data'],['contact',' '],['review','']])
    assert.throws(()=>gb.blocks({kind:'decision',values:{...samples.decision,[key]:value}}));
  const stress={...samples.reply, subject:'Repairs & access <sample>',detail:Array.from({length:35},(_,i)=>
    'Check '+(i+1)+' — We inspected the entrance, handrail and path. We recorded the condition of each fitting.').join('\n')};
  fs.mkdirSync(out,{recursive:true});
  for (const [id,values] of Object.entries({...samples,stress})) {
    const draft={kind:id==='stress'?'reply':id, values};
    const lines=gb.blocks(draft).map(row=>row.text);
    const data=await packParts(gb.parts(draft,font));
    fs.writeFileSync(path.join(out,id+'.docx'),new Uint8Array(await data.arrayBuffer()),{flag:'wx'});
    fs.writeFileSync(path.join(out,id+'.json'),JSON.stringify(lines),{flag:'wx'});
  }
  console.log('PASS font fallbacks, missing fonts, date, required fields, controls, 3 letters and pagination sample');
}
generate(process.argv[2]||'gb-samples',process.argv[3]||'Arial').catch(e=>{console.error(e);process.exitCode=1});
