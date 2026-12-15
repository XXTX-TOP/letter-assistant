// Each call runs in one fresh process. Only synthetic data crosses the isolated fixture bridge.
window.migration=(()=>{
 const {ok,same,refused,open,store,result,wire,decode}=lab;
 const session=p=>open(p.scope,{inspectWord:personalContent.wordInspector(wordSource,wordTemplate)});
 const title='合成同名模板';
 async function dotx(p){
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels=(id,type,target)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
   '<Relationship Id="'+id+'" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>';
  const drawing='<w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="1" name="演练图"/>'+
   '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>'+
   '<pic:nvPicPr><pic:cNvPr id="1" name="合成标识"/><pic:cNvPicPr/></pic:nvPicPr>'+
   '<pic:blipFill><a:blip r:embed="photo1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'+
   '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm>'+
   '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
  return makeDocx(letterTools,{}).packParts([
   ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'+
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml"/></Types>'],
   ['_rels/.rels',rels('r1','officeDocument','word/document.xml')],
   ['word/_rels/document.xml.rels',rels('photo1','image','media/synthetic.png')],
   ['word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="'+rel+
    '" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '+
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body><w:p><w:r><w:t>合成项目 {{区域名称}}</w:t></w:r></w:p>'+
    '<w:p><w:r>'+drawing+'</w:r></w:p><w:sectPr/></w:body></w:document>'],
   ['word/media/synthetic.png',decode(p.wordLogo.url)]
  ]);
 }
 async function checkWord(api,p){
  const restored=await api.restore(p.wordID);
  ok(await filing.digest(restored.value)===p.wordHash,'带图 DOTX 字节改变');
  const model=await wordSource.open(new File([restored.value],'合成模板.dotx'),{snapshot:true});
  same([...wordTemplate.inspect(model).names.keys()],['区域名称'],'模板填写项改变');
  const path=model.pkg.rels.get('photo1');
  ok(path==='word/media/synthetic.png','内嵌图关系改变');
  const photo=await model.pkg.resource(path);
  ok(await filing.digest(new Blob([photo]))===p.logoHash,'内嵌图内容改变');
 }
 async function checkTemplate(api,id,body,p,rev){
  const item=await api.restore(id,rev);
  ok(item.title===title&&item.value.draft.body===body&&item.omitted===1,'同名模板正文或未选页眉图计数不符');
  const marks=item.value.draft.noticeLogos;
  ok(marks.left.url===p.left.url&&marks.right==='none','页眉图或用户选择被改变');
 }
 async function legacy(p){
  const api=session(p),keys=(await api.attachments(p.draft)).map(a=>a.id);
  const first=await api.save({type:'draft',title:'合成草稿',value:p.draft,include:keys.slice(0,3),allowPartial:true});
  const notice=templatePreset.fresh('公告');notice.body='基础模板';notice.noticeLogos={left:p.left,right:p.right};
  const preset=templatePreset.create(notice,title,{organization:true,wording:true});
  const [left,right]=await api.attachments(preset);
  const settings={type:'preset',title,value:preset,include:[left.id],allowPartial:true};
  const main=await api.save(settings),duplicate=await api.save(settings);
  const word=await dotx(p),saved=await api.save({type:'word',title,value:word,wholeFile:true});
  const initial=await api.sync(wire(p.scope));
  ok(initial.published===4&&!('written' in initial),'旧版回执的字段或数量不符');
  result({...initial,written:initial.published},{written:4},'旧代码写入');
  const local=await api.restore(main.id);
  ok(!Object.hasOwn(local,'missingOnOpen'),'没有使用旧版恢复实现');
  local.value.draft.body='原机离线修改';
  const offline=await api.save({...local,acceptPartial:true});
  return {keys,first,main,duplicate,offline,withheld:right.id,wordID:saved.id,wordHash:await filing.digest(word)};
 }
 async function peer(p){
  const api=session(p),link=wire(p.scope);
  result(await api.sync(link),{received:3,waiting:1},'一张已选图片未下载');
  await refused(()=>api.restore(p.first.id),'unknown','有残缺的未下载稿落库');
  ok(!await store.get(p.scope,p.keys[0]),'未完整接收就写入图片');
  result(await api.sync(link),{received:1},'已选图片补到');
  const copy=structuredClone(await api.restore(p.first.id));
  ok(copy.omitted===1&&copy.missingOnOpen===1&&copy.include.length===3,'未选图与未下载混淆');
  await refused(()=>api.save({...copy,acceptPartial:true,completeSource:true}),'partial','无原图误清缺图提示');
  copy.value.blocks.reverse();
  copy.value.blocks[0].pics=[p.draft.blocks[3].pics[0]];
  const complete=await api.save({...copy,include:p.keys,acceptPartial:true,completeSource:true});
  same(complete.groups.map(g=>g.id),p.first.groups.map(g=>g.id).reverse(),'图组编号跨版本变化');
  const edit=await api.restore(p.main.id);
  edit.value.draft.body='另一台修改';
  const newer=await api.save({...edit,acceptPartial:true});
  await checkWord(api,p);
  result(await api.sync(link),{written:2},'模拟另一端');
  return {complete,newer};
 }
 async function upgrade(p){
  const api=session(p),link=wire(p.scope);
  const original=await api.restore(p.first.id);
  ok(original.omitted===1&&original.missingOnOpen===1&&original.rev===p.first.rev,'旧稿缺图标记丢失');
  await checkTemplate(api,p.duplicate.id,'基础模板',p);
  await checkTemplate(api,p.main.id,'原机离线修改',p);
  await checkWord(api,p);
  result(await api.sync(link),{written:1,received:1,waiting:1,conflicts:1},'新版收到同名冲突，等待新照片');
  const waiting=await api.restore(p.first.id);
  ok(waiting.rev===p.first.rev&&waiting.omitted===1,'第四图未到，错误替换可用版本');
  await refused(()=>api.restore(p.main.id),'conflict','没有等待选择冲突版本');
  await checkTemplate(api,p.main.id,'原机离线修改',p,p.offline.rev);
  await checkTemplate(api,p.main.id,'另一台修改',p,p.newer.rev);
  const copy=await api.copyRevision(p.main.id,p.newer.rev);
  const selected=await api.resolve(p.main.id,p.offline.rev,[p.offline.rev,p.newer.rev]);
  const pending=(await api.list()).find(d=>d.id===p.main.id);
  same(pending.heads,[selected.rev],'保留原机改稿失败');
  ok((await api.list()).length===5,'同名模板的数量异常');
  return {copy,selected};
 }
 // Interrupt after the incoming IDB transaction has completed, before its
 // caller can see success. This is distinct from a missing upload receipt.
 async function afterImport(p){
  const journal={...store};
  const api=open(p.scope,{store:journal,inspectWord:personalContent.wordInspector(wordSource,wordTemplate)});
  let signal;
  const arrived=new Promise(resolve=>{signal=resolve});
  journal.add=async (...args)=>{
   const [r]=args;
   ok(r.rev===p.complete.rev&&r.token,'未等到完整四图稿');
   await store.add(...args);
   api.disconnect();
   signal();
   return new Promise(()=>{});
  };
  const work=api.sync(wire(p.scope));
  await Promise.race([arrived,work.then(()=>{throw Error('没有截获提交后的本机事务')})]);
  window.blockedImport=work;
  ok((await api.restore(p.first.id)).rev===p.complete.rev,'本机事务未提交');
 }
 async function reopen(p){
  const api=session(p);
  const entries=await api.list();
  ok(entries.length===5&&entries.reduce((n,e)=>n+e.pending,0)===2,'重开待传清单异常');
  const draft=await api.restore(p.first.id);
  ok(draft.omitted===0&&draft.include.length===4,'恢复四图失败');
  same(draft.groups,p.complete.groups,'补图后图组或图注变化');
  same(draft.value.blocks,p.draft.blocks.slice().reverse(),'图注或原图字节被改写');
  ok((await api.restore(p.first.id,p.first.rev)).omitted===1,'旧稿历史缺图提示消失');
  await checkWord(api,p);
  await checkTemplate(api,p.duplicate.id,'基础模板',p);
  await checkTemplate(api,p.main.id,'原机离线修改',p);
  await checkTemplate(api,p.copy.id,'另一台修改',p);
  const replay=await api.copyRevision(p.main.id,p.newer.rev);
  ok(replay.rev===p.copy.rev&&replay.id===p.copy.id,'重开重复生成了冲突副本');
  const link=wire(p.scope);
  result(await api.sync(link),{written:2},'重新发送两个待传模板版本');
  result(await api.sync(link,{force:true}),{},'重放确认');
  return {copies:(await api.list()).length,photos:draft.include.length,
   draftVersions:(await api.history(p.first.id)).length,templateVersions:(await api.history(p.main.id)).length};
 }
 return {legacy,peer,upgrade,afterImport,reopen};
})();
