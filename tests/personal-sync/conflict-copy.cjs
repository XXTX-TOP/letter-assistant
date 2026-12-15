'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {scope,templates,picture,memory,filing,photoSource,Objects}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');
const open=(store,id=scope)=>sync.open({scope:id,store,filing,photoSource,templates});
async function disputed(){
 const store=memory(),a=open(store),b=open(memory()),cloud=new Objects();
 const title='同名公告',notice=templates.fresh('公告');
 notice.body='旧版模板';notice.noticeLogos={left:picture(7),right:picture(8)};
 const value=templates.create(notice,title,{wording:true,organization:true});
 const [left,right]=await a.attachments(value);
 const input={type:'preset',title,value,include:[left.id],allowPartial:true};
 const source=await a.save(input);
 const other=await a.save(input);
 assert.equal((await a.sync(cloud)).written,2);
 assert.equal((await b.sync(cloud)).received,2);
 async function amend(api,text){
  const edit=await api.restore(source.id);
  edit.value.draft.body=text;
  return api.save({...edit,acceptPartial:true});
 }
 const mine=await amend(a,'甲的版本'),theirs=await amend(b,'乙的版本');
 await b.sync(cloud);
 assert.equal((await a.sync(cloud)).conflicts,1);
 return {a,b,store,cloud,source,other,mine,theirs,left,right};
}
test('同名模板保留冲突副本时，不替换现有模板，不替用户消解冲突',async()=>{
 const {a,b,source,other,theirs,mine,cloud,left,right}=await disputed();
 const copy=await a.copyRevision(source.id,theirs.rev);
 const all=await a.list();
 assert.equal(all.length,3);
 assert.deepEqual(all.find(d=>d.id===source.id).heads,[mine.rev,theirs.rev].sort());
 assert.equal(all.every(d=>d.choices.every(c=>c.title==='同名公告')),true);
 assert.deepEqual(copy.parents,[]);
 assert.ok(![source.id,other.id].includes(copy.id));
 await assert.rejects(a.restore(source.id),{code:'conflict'});
 const edit=await a.restore(copy.id);
 assert.equal(edit.value.draft.body,'乙的版本');
 assert.equal(edit.value.draft.noticeLogos.right,'none');
 assert.equal(edit.value.draft.noticeLogos.left.url,picture(7).url);
 assert.deepEqual(edit.include,[left.id]);assert.equal(edit.omitted,1);
 assert.equal((await a.restore(other.id)).value.draft.body,'旧版模板');
 assert.equal((await a.sync(cloud)).written,1);
 assert.equal(cloud.data.has(right.id),false);
 await b.sync(cloud);
 assert.deepEqual((await b.restore(copy.id)).value,edit.value);
});
test('两端同时保留同一版本，再次重开重复点击，不增副本，不回退已改副本',async()=>{
 const {a,b,store,source,theirs,cloud}=await disputed();
 const [one,two]=await Promise.all([a,b].map(api=>api.copyRevision(source.id,theirs.rev)));
 assert.equal(one.id,two.id);assert.equal(one.rev,two.rev);
 assert.equal((await a.sync(cloud)).written,1);
 assert.equal((await b.sync(cloud)).written,0);
 const edit=await a.restore(one.id);edit.value.draft.body='只改副本';
 const latest=await a.save({...edit,acceptPartial:true});
 const reopened=open(store),again=await reopened.copyRevision(source.id,theirs.rev);
 assert.equal(again.id,one.id);assert.equal(again.indexed,true);
 assert.equal((await reopened.restore(one.id)).rev,latest.rev);
 assert.equal((await reopened.history(one.id)).length,2);
 assert.equal((await reopened.restore(source.id,theirs.rev)).value.draft.body,'乙的版本');
});
test('须指定完整版本，错库、错稿或损坏的已有附图不可生成新副本',async()=>{
 const {a,store,source,other,theirs,left}=await disputed();
 await assert.rejects(a.copyRevision(source.id),{code:'stale'});
 await assert.rejects(a.copyRevision(other.id,theirs.rev),{code:'stale'});
 await assert.rejects(open(store,'b'.repeat(64)).copyRevision(source.id,theirs.rev),{code:'unknown'});
 const get=store.get;
 store.get=(s,id)=>id===left.id?new Blob(['损坏']):get(s,id);
 await assert.rejects(a.copyRevision(source.id,theirs.rev),{code:'checksum'});
 assert.equal((await a.list()).length,2);
});
