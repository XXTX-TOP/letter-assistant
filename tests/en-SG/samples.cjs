const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const sg=require('../../src/regions/en-SG');
const {packParts}=require('../../src/docx.js')({},{});
const out=process.argv[2];
const letter=sg.sample('letter');
const invalid=(values,key)=>assert.ok(sg.compose('letter',{...letter,...values}).errors[key]);
invalid({postcode:123456},'postcode');
invalid({postcode:'12345'},'postcode');
invalid({issued:'2027-02-29'},'issued');
invalid({street:'Example\nSingapore 999999'},'street');
invalid({body:'x\u0000'},'body');
invalid({body:'x\ud800'},'body');
assert.throws(()=>sg.schema('__proto__'));
assert.throws(()=>sg.docx('letter',letter,packParts,'Missing Font'));
assert.throws(()=>sg.docx('letter',letter,null));
assert.throws(()=>sg.docx('letter',{...letter,subject:''},packParts));
assert.equal(sg.compose('letter',{...letter,issued:'2028-02-29'}).blocks[1].text,'29 February 2028');
const long={...letter,subject:'Programme notes & access <draft>',body:Array.from({length:42},(_,i)=>
  'Item '+(i+1)+' — Check the route to the café & report any barriers near the entrance.').join('\n')};
(async()=>{
  const manifest={};
  for(const name of [...Object.keys(sg.templates),'long']){
    const kind=name==='long'?'letter':name;
    const values=name==='long'?long:sg.sample(kind);
    const {blocks,errors}=sg.compose(kind,values);
    assert.deepEqual(errors,{});
    assert.ok(Object.keys(sg.compose(kind,{}).errors).length);
    const data=await sg.docx(kind,values,packParts);
    fs.writeFileSync(path.join(out,name+'.docx'),Buffer.from(await data.arrayBuffer()),{flag:'wx'});
    manifest[name]=blocks.map(b=>b.text);
  }
  fs.writeFileSync(path.join(out,'expected.json'),JSON.stringify(manifest,null,2),{flag:'wx'});
  console.log('en-SG field, font, dependency and calendar checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
