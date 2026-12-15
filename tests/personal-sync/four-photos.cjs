'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {draft,templates,scope,memory,Objects,filing,photoSource}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');
const local=store=>sync.open({scope,store,filing,photoSource,templates});
test('同一工作联系函、四张附图和个人模板，离线分叉后分别取回',async()=>{
 const cloud=new Objects(),left=memory(),right=memory(),a=local(left),b=local(right);
 const letter=draft(),type='draft',title='合成工作联系函';
 const include=(await a.attachments(letter)).map(p=>p.id);
 const original=await a.save({type,title,value:letter,include});
 const template=templates.create(letter,'合成个人模板',{wording:true,rows:true,organization:true});
 const preset=await a.save({type:'preset',title:template.name,value:template});
 // Blank photo rows in the personal template are equivalent after sanitizing.
 assert.equal((await a.save({...preset,value:structuredClone(template)})).rev,preset.rev);
 assert.equal((await a.sync(cloud)).written,2);
 assert.equal((await b.sync(cloud)).received,2);
 const reopened=local(right);
 assert.deepEqual((await reopened.restore(preset.id)).value,template);
 const one=await a.restore(original.id),two=await reopened.restore(original.id);
 assert.deepEqual(two.value,letter);
 one.value.body='甲改正文';
 two.value.body='乙改正文';two.value.blocks.reverse();
 const x=await a.save({...one,include}),y=await reopened.save({...two,include});
 await a.sync(cloud);await reopened.sync(cloud);await a.sync(cloud);
 const conflicts=(await a.list()).find(r=>r.id===original.id);
 assert.deepEqual(conflicts.heads.sort(),[x.rev,y.rev].sort());
 await assert.rejects(a.restore(original.id),{code:'conflict'});
 const copy=await a.restore(original.id,y.rev);
 assert.deepEqual(copy.value,two.value);
 assert.deepEqual(copy.groups.map(g=>g.id),one.groups.map(g=>g.id).reverse());
 for(const [i,g] of copy.value.blocks.entries()){
  assert.equal(g.caption,'合成图注'+(4-i));assert.equal(g.pics[0].url,letter.blocks[3-i].pics[0].url);
 }
 assert.equal(cloud.data.size,8); // Four image objects, three draft bodies, one preset.
 await a.resolve(original.id,y.rev,conflicts.heads);
 await a.sync(cloud);await reopened.sync(cloud);
 assert.deepEqual((await reopened.restore(original.id)).value,two.value);
 assert.deepEqual((await reopened.restore(original.id,x.rev)).value,one.value);
 assert.deepEqual((await reopened.restore(preset.id)).value,template);
 assert.equal(filing.database,undefined); // No call to filing.db().
});
