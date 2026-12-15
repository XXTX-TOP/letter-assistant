'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {draft,templates,scope,memory,Objects,filing,photoSource}=require('./fixtures.cjs');
const sync=require('../../src/personal-sync.js');
const local=(options={})=>sync.open({scope,store:memory(),filing,photoSource,templates,...options});

test('未勾选原图不外发，继续编辑仍有缺图提示，拒绝跨库续写',async()=>{
 const cloud=new Objects(),a=local(),b=local(),value=draft(),title='只选前三张',type='draft';
 const photos=await a.attachments(value),include=photos.slice(0,3).map(p=>p.id);
 await assert.rejects(a.save({type,title,value,include}),{code:'consent'});
 const entry=await a.save({type,title,value,include,allowPartial:true});
 assert.equal(value.blocks[3].pics.length,1);
 await a.sync(cloud);await b.sync(cloud);
 assert.equal(cloud.data.size,4);
 assert.equal(cloud.data.has(photos[3].id),false);
 for(const blob of [...cloud.data.values(),...cloud.index.values()]){
  const text=await blob.text();
  assert.ok(!text.includes(photos[3].id)&&!text.includes(value.blocks[3].pics[0].url));
 }
 const copy=await b.restore(entry.id);
 assert.equal(copy.omitted,1);assert.equal(copy.value.blocks[3].pics.length,0);
 copy.value.body='外出修改';
 await assert.rejects(b.save(copy),{code:'partial'});
 await assert.rejects(b.save({...copy,scope:undefined,acceptPartial:true}),{code:'scope'});
 const receipt=await b.save({...copy,acceptPartial:true});
 assert.equal(receipt.omitted,1);
 const again=await b.restore(entry.id);
 assert.equal(again.omitted,1);
 assert.deepEqual(again.groups,copy.groups);
 await assert.rejects(local({scope:'b'.repeat(64)}).save(copy),{code:'scope'});
 await assert.rejects(b.sync(new Objects('b'.repeat(64))),{code:'scope'});
 assert.equal((await a.restore(entry.id)).value.body,'原稿文字');
});

test('同名独立存放，选择清单和文稿按调用时快照保存',async()=>{
 const a=local(),value=draft(),title='同名文件',type='draft';
 const include=(await a.attachments(value)).map(p=>p.id);
 const task=a.save({type,title,value,include});
 value.body='新的修改';include.pop();
 const first=await task;
 const second=await a.save({type,title,value,include,allowPartial:true});
 assert.notEqual(first.id,second.id);
 assert.equal((await a.restore(first.id)).value.body,'原稿文字');
 assert.equal((await a.restore(second.id)).value.body,'新的修改');
 assert.equal((await a.list()).length,2);
});

test('旧式函件中的未知附图字段不能搭便车同步',async()=>{
 const a=local(),value=draft(),title='未识别附件',type='draft';
 const extra=value.blocks[0].pics[0].url;
 value.blocks[0].pics[0].backup=extra;
 await assert.rejects(a.save({type,title,value,allowPartial:true}),{code:'invalid'});
 value.blocks=[];value.privatePicture=extra;
 await assert.rejects(a.save({type,title,value}),{code:'invalid'});
 assert.equal((await a.list()).length,0);
});

test('原机反复保存不重复计缺图，换机再省略一图只增加一次',async()=>{
 const a=local(),b=local(),cloud=new Objects(),value=draft(),type='draft';
 const all=(await a.attachments(value)).map(p=>p.id),include=all.slice(0,3);
 const one=await a.save({title:'部分附图',type,value,include,allowPartial:true});
 const options={allowPartial:true,acceptPartial:true};
 await assert.rejects(a.save({...one,value,...options,missingOnOpen:undefined}),{code:'partial'});
 const repeat=await a.save({...one,value,...options});
 assert.equal(repeat.omitted,1);assert.equal(repeat.rev,one.rev);
 value.body='甲只改正文';
 const edited=await a.save({...repeat,value,...options});
 assert.equal(edited.omitted,1);
 assert.equal((await a.history(one.id)).length,2);
 await a.sync(cloud);await b.sync(cloud);
 for(const file of cloud.index.values())assert.ok(!(await file.text()).includes('missingOnOpen'));
 const copy=await b.restore(one.id);
 assert.equal(copy.omitted,1);
 const two=await b.save({...copy,include:include.slice(0,2),...options});
 assert.equal(two.omitted,2);
 const again=await b.save({...two,value:copy.value,...options});
 assert.equal(again.rev,two.rev);assert.equal(again.omitted,2);
 const next=await b.restore(one.id);
 assert.equal(next.value.blocks.filter(block=>block.pics.length===0).length,2);
 next.value.body='乙只改正文';
 assert.equal((await b.save({...next,acceptPartial:true})).omitted,2);
 await assert.rejects(a.save({...edited,value,include:all,acceptPartial:true}),{code:'partial'});
 const original=await a.save({...edited,value,include:all,acceptPartial:true,completeSource:true});
 assert.equal(original.omitted,0);
 assert.deepEqual((await a.restore(one.id)).value,value);
});
