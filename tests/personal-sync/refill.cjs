'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {scope,draft,memory,templates,filing,photoSource}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');
const open=store=>sync.open({scope,store,templates,filing,photoSource});
async function partial(value=draft(),keep=3){
 const store=memory(),api=open(store),keys=(await api.attachments(value)).map(r=>r.id);
 const first=await api.save({title:'合成草稿',type:'draft',value,include:keys.slice(0,keep),allowPartial:true});
 const next=open(store),edit=structuredClone(await next.restore(first.id));
 return {api:next,first,edit,value,keys};
}
const repair={acceptPartial:true,completeSource:true};
test('误点已补齐时仍缺第 4 张，拒绝消掉标记，不另写版本',async()=>{
 const {api,first,edit}=await partial();
 await assert.rejects(api.save({...edit,...repair}),{code:'partial'});
 assert.equal((await api.restore(first.id)).omitted,1);
 assert.equal((await api.history(first.id)).length,1);
});
test('两处共用一张原图时，按图位核对补齐数量，不按去重后的文件数',async()=>{
 const value=draft();value.blocks[1].pics=structuredClone(value.blocks[0].pics);
 const {api,edit,keys}=await partial(value);
 assert.deepEqual([edit.include.length,edit.omitted],[2,1]);
 await assert.rejects(api.save({...edit,...repair}),{code:'partial'});
 edit.value.blocks[3].pics=value.blocks[3].pics;
 const saved=await api.save({...edit,...repair,include:keys});
 assert.equal(saved.omitted,0);
 assert.equal((await api.restore(edit.id)).value.blocks.flatMap(b=>b.pics).length,4);
});
test('重开后先反排再补一张图，保留四个原图组编号和对应图注',async()=>{
 const {api,edit,first,value,keys}=await partial();
 edit.value.blocks.reverse();
 edit.value.blocks[0].pics=structuredClone(value.blocks[3].pics);
 const output=await api.save({...edit,...repair,include:keys});
 const next=await api.restore(output.id);
 assert.equal(next.omitted,0);
 assert.deepEqual(next.value.blocks,value.blocks.slice().reverse());
 assert.deepEqual(next.groups.map(g=>[g.id,g.caption]),first.groups.map(g=>[g.id,g.caption]).reverse());
 assert.equal((await api.restore(first.id,first.rev)).omitted,1);
});
test('仍缺两图只恢复一图时，不能用旧的缺图基线减少缺图提示',async()=>{
 const {api,edit,value,keys}=await partial(draft(),2);
 edit.value.blocks[2].pics=value.blocks[2].pics;
 await assert.rejects(api.save({...edit,acceptPartial:true,missingOnOpen:0,allowPartial:true}),{code:'partial'});
 await assert.rejects(api.save({...edit,...repair,include:keys.slice(0,3)}),{code:'partial'});
 assert.equal((await api.restore(edit.id)).omitted,2);
});
test('同图注多个空位不能凭名称把互换的照片归到对方名下',async()=>{
 const value=draft();value.blocks[2].caption=value.blocks[3].caption='合成图注';
 const {api,edit,first,keys}=await partial(value,2);
 edit.value.blocks[2].pics=value.blocks[3].pics;
 edit.value.blocks[3].pics=value.blocks[2].pics;
 const output=await api.save({...edit,...repair,include:keys});
 const ambiguous=new Set(first.groups.slice(2).map(g=>g.id));
 assert.ok(output.groups.slice(2).every(g=>!ambiguous.has(g.id)));
 assert.equal(new Set(output.groups.map(g=>g.id)).size,4);
 assert.deepEqual(output.groups.slice(2).map(g=>g.photos[0]),[keys[3],keys[2]]);
});
test('同一组并排两张只传了一张，重开反排并补另一张仍沿用原图组',async()=>{
 const value=draft();value.blocks[2].pics.push(...value.blocks.pop().pics);
 const {api,edit,first,keys}=await partial(value);
 edit.value.blocks.reverse();
 edit.value.blocks[0].pics=structuredClone(value.blocks[2].pics);
 const saved=await api.save({...edit,...repair,include:keys});
 assert.equal(saved.groups[0].id,first.groups[2].id);
 assert.deepEqual(saved.groups[0].photos,keys.slice(2));
});
test('恢复的四图稿和旧版本分开，不重复写入，不在清单泄露本机检查字段',async()=>{
 const {api,edit,first,keys,value}=await partial();
 const restored=await api.save({...edit,...repair,include:keys,value});
 assert.equal((await api.save({...restored,value})).rev,restored.rev);
 assert.equal((await api.restore(first.id)).omitted,0);
 assert.equal((await api.restore(first.id,first.rev)).omitted,1);
 assert.equal((await api.history(first.id)).length,2);
 const {Objects}=require('./fixtures.cjs'),remote=new Objects();
 assert.equal((await api.sync(remote)).written,2);
 for(const file of remote.index.values())assert.doesNotMatch(await file.text(),/positions|missingOnOpen|completeSource/);
});
