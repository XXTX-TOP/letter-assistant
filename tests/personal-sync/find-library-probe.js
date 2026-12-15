window.recoverLibraries=(()=>{
 const {open,ok,same,refused,store,photoSource,decode}=lab;
 async function old(p){
  const a=open(p.a),b=open(p.b);
  const include=(await a.attachments(p.draft)).map(photo=>photo.id);
  const create=api=>api.save({type:'draft',title:'同名草稿',value:p.draft,include});
  const first=await create(a),sameName=await create(a),foreign=await create(b);
  const edit=await a.restore(first.id);
  edit.value.body='更换资料库前的第一份离线稿';
  const one=await a.save(edit);
  edit.value.body='最后一次本机修改';
  const two=await a.save({...edit,...one});
  return {first,sameName,foreign,latest:two.rev};
 }
 async function current(p){
  const host=new EventTarget(),model={store,photoSource,filing,from64:decode,templates:templatePreset};
  const {session:s}=personalVaultExample({host,model});
  ok(!s.local(),'启动时错误选中了库');
  const original=IDBIndex.prototype.openKeyCursor,blocked=[];
  let cursors=0;
  IDBIndex.prototype.openKeyCursor=function(...args){
   ok(this.name==='document'&&args[1]==='nextunique','未使用文档唯一键');
   const request=original.apply(this,args);
   request.addEventListener('success',()=>{if(request.result)cursors++});
   return request;
  };
  let rows;
  try{
   for(const store of [IDBIndex.prototype,IDBObjectStore.prototype]){
    for(const key of ['get','getAll','openCursor']){
     blocked.push([store,key,store[key]]);
     store[key]=()=>{throw Error('发现资料库时不应读取版本内容或照片')};
    }
   }
   rows=await s.localLibraries();
  }finally{
   IDBIndex.prototype.openKeyCursor=original;
   for(const [obj,key,fn] of blocked)obj[key]=fn;
  }
  ok(rows.length===2&&cursors===3,'多版本被算成多份资料');
  const a=rows.find(r=>r.scope===p.a),b=rows.find(r=>r.scope===p.b);
  ok(a.documents===2&&b.documents===1&&a.code!==b.code,'同前缀资料库无法区分');
  for(const r of rows)same(Object.keys(r).sort(),['code','documents','scope'],'暴露正文信息');
  ok(!s.local(),'读取资料库列表不应启动同步');
  const before=s.select(b.scope);await refused(()=>before.restore(p.first.id),'unknown','旧库文档出现在新库');
  const fromB=await before.restore(p.foreign.id),after=s.select(a.scope);
  await refused(()=>after.save(fromB),'scope','把新库文档写到旧库');
  const recovered=await after.restore(p.first.id);
  ok(recovered.value.body==='最后一次本机修改'&&recovered.rev===p.latest,'未能恢复最后的离线稿');
  same(recovered.groups,p.first.groups,'原图与图注不符');
  ok((await after.restore(p.sameName.id)).value.body==='原稿文字','同名稿被覆盖');
  const firstVersions=(await after.history(p.first.id)).length;
  const sameNameVersions=(await after.history(p.sameName.id)).length;
  const reentered=s.select(b.scope);ok((await reentered.restore(p.foreign.id)).rev===p.foreign.rev,'切换后新库记录改变');
  const otherVersions=(await reentered.history(p.foreign.id)).length;
  same([firstVersions,sameNameVersions,otherVersions],[3,1,1],'旧版本数量不符');
  await s.close();
  return {libraries:rows.length,uniqueDocuments:cursors,versions:firstVersions+sameNameVersions+otherVersions,
   exposedTitles:rows.filter(r=>'title' in r).length,pictures:recovered.groups.length};
 }
 return {old,current};
})();
