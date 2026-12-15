'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {draft,templates,picture,scope,memory,Objects,filing,photoSource}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');
const local=(store=memory())=>sync.open({scope,store,filing,photoSource,templates});

test('选择冲突时又到一版，须重新选择。两端选择不同版本时继续保留双方',async()=>{
 const store=memory(),a=local(store),b=local(),cloud=new Objects();
 const source=await a.save({title:'工作日报',type:'draft',value:{...draft(),blocks:[]}});
 const initial=await a.restore(source.id);
 const change=body=>a.save({...initial,value:{...initial.value,body}});
 const x=await change('甲版'),y=await change('乙版');
 const first=(await a.list())[0].heads;
 const add=store.add.bind(store);
 let z;
 store.add=async(row,files,verify)=>{
  if(verify){store.add=add;z=await change('丙版')}
  return add(row,files,verify);
 };
 await assert.rejects(a.resolve(source.id,x.rev,first),{code:'stale'});
 const tips=(await a.list())[0].heads;
 assert.deepEqual(tips,[x.rev,y.rev,z.rev].sort());
 await a.sync(cloud);await b.sync(cloud);
 const r=await a.resolve(source.id,x.rev,tips),s=await b.resolve(source.id,y.rev,tips);
 await b.sync(cloud);await a.sync(cloud);await b.sync(cloud);
 assert.deepEqual((await a.list())[0].heads,[r.rev,s.rev].sort());
 await assert.rejects(b.restore(source.id),{code:'conflict'});
 assert.equal((await b.restore(source.id,r.rev)).value.body,'甲版');
 assert.equal((await a.restore(source.id,s.rev)).value.body,'乙版');
 assert.equal((await a.restore(source.id,z.rev)).value.body,'丙版');
});

test('复制数据后沿用图组 ID，左右互换和修改图注不重复传图',async()=>{
 const a=local(),b=local(),cloud=new Objects(),value=draft(),type='draft';
 value.blocks[0].pics.push(value.blocks.pop().pics[0]);
 const include=(await a.attachments(value)).map(p=>p.id);
 const task=await a.save({title:'合成配对',type,value,include});
 const data=structuredClone(value);
 const unchanged=await a.save({...task,value:data});
 assert.equal(unchanged.rev,task.rev);
 data.blocks.reverse();data.blocks[2].pics.reverse();data.blocks[2].caption='两图一组';
 const second=await a.save({...task,value:data});
 assert.deepEqual(second.groups.map(g=>g.id),task.groups.map(g=>g.id).reverse());
 const put=cloud.put.bind(cloud);let writes=0;
 cloud.put=async(...args)=>{if(!args[2])writes++;return put(...args)};
 await a.sync(cloud);await b.sync(cloud);
 assert.equal(writes,6); // Two text revisions, four different photos.
 const restored=await b.restore(task.id);
 assert.deepEqual(restored.value,data);assert.deepEqual(restored.groups,second.groups);
});

test('个人公告模板保留已选择标识，隐藏未选择标识，排除原件签发信息',async()=>{
 const a=local(),b=local(),cloud=new Objects(),notice=templates.fresh('公告');
 notice.title='关于合成示例的公告';notice.body='合成示例';
 notice.noticeLogos={left:picture(1),right:picture(2)};
 const value=templates.create(notice,'示例模板',{organization:true,wording:true});
 const photos=await a.attachments(value);
 await assert.rejects(a.save({type:'preset',title:value.name,
  value:{...value,draft:{...value.draft,privateField:'未知字段'}}}),/未知文书字段/);
 value.draft.number='不应进入同步记录';
 const r=await a.save({type:'preset',title:value.name,value,include:[photos[0].id],allowPartial:true});
 await a.sync(cloud);await b.sync(cloud);
 const restored=await b.restore(r.id);
 assert.equal(restored.value.draft.number,'');
 assert.equal(restored.omitted,1);
 assert.deepEqual(restored.value.draft.noticeLogos,{left:notice.noticeLogos.left,right:'none'});
 assert.equal(cloud.data.has(photos[1].id),false);
});
