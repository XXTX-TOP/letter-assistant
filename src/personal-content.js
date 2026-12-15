// Personal sync keeps its identifiers outside the existing editable draft schema.
// The archive serializer, photo source and template validators are injected by the editor.
const personalContent=(()=>{
 const MiB=1024*1024,imageLimit=21*MiB,totalLimit=120*MiB,bodyLimit=8*MiB,wordLimit=32*MiB;
 const id=/^[a-f0-9]{32}$/,hash=/^[a-f0-9]{64}$/;
 const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const failure=(code,message)=>Object.assign(new Error(message),{code});
 function check(ok,code='invalid',message='个人同步资料不完整，请保留原稿并核对同步目录。'){
  if(!ok)throw failure(code,message);
 }
 const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const keys=(v,names)=>object(v)&&Object.keys(v).length===names.length&&names.every(k=>Object.prototype.hasOwnProperty.call(v,k));
 const size=(n,max)=>Number.isSafeInteger(n)&&n>0&&n<=max;
 const digest=s=>typeof s==='string'&&hash.test(s);
 const identifier=s=>typeof s==='string'&&id.test(s);
 const json=value=>new Blob([JSON.stringify(value)],{type:'application/json'});
 async function parse(blob,limit){
  check(blob instanceof Blob&&size(blob.size,limit));
  try{
   const text=new TextDecoder('utf-8',{fatal:true}).decode(await blob.arrayBuffer());
   return JSON.parse(text,(k,v)=>{
    if(['__proto__','prototype','constructor'].includes(k))throw Error();
    return v;
   });
  }catch{throw failure('invalid','同步资料无法解析，本机文稿未变动。')}
 }
 function validate(meta,scope){
  check(keys(meta,['format','scope','id','type','title','parents','time','body','assets','omitted'])&&
   meta.format==='letter-personal/v1'&&meta.scope===scope&&identifier(meta.id)&&
   ['draft','preset','word'].includes(meta.type)&&typeof meta.title==='string'&&
   meta.title.trim()===meta.title&&size(meta.title.length,220)&&!/[\x00-\x1f\x7f]/.test(meta.title)&&
   Number.isSafeInteger(meta.time)&&meta.time>=0&&meta.time<=8640000000000000&&
   Array.isArray(meta.parents)&&meta.parents.length<=128&&meta.parents.every(digest)&&
   new Set(meta.parents).size===meta.parents.length&&
   keys(meta.body,['hash','size'])&&digest(meta.body.hash)&&size(meta.body.size,meta.type==='word'?wordLimit:bodyLimit)&&
   Number.isInteger(meta.omitted)&&meta.omitted>=0&&meta.omitted<=162&&
   Array.isArray(meta.assets)&&meta.assets.length+meta.omitted<=162);
  const names=new Set([meta.body.hash]);let total=0;
  for(const ref of meta.assets){
   check(keys(ref,['hash','size','mime'])&&digest(ref.hash)&&!names.has(ref.hash)&&
    size(ref.size,imageLimit)&&['image/png','image/jpeg'].includes(ref.mime));
   names.add(ref.hash);total+=ref.size;
  }
  check(total<=totalLimit&&(meta.type!=='word'||!meta.assets.length&&!meta.omitted));
  return meta;
 }
 // The same policy as the local template library, on the complete immutable
 // DOTX. No temporary document in Word and no export of a second ZIP.
 function wordInspector(source,mapper){
  return async(blob,title)=>{
   const file=new File([blob],title+'.dotx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.template'});
   const model=await source.open(file,{snapshot:true});
   return mapper.inspect(model).names.size>0;
  };
 }
 function codec({filing:A,templates,photoSource,inspectWord}){
  const groups=new WeakMap();
  const allowedLetter=new Set([...Object.keys(templates.fresh('工作联系函')),'marks','typography']);
  function checkLetter(d){
   if(d.version!==1)return;
   // Legacy local validation intentionally tolerates other keys. Exporting
   // one could bypass photo consent. A draft may still contain blank fields.
   check(Object.keys(d).every(k=>allowedLetter.has(k))&&
    (d.embed===undefined||typeof d.embed==='boolean')&&Array.isArray(d.blocks));
   for(const block of d.blocks){
    check(keys(block,['kind','caption','trade','drawing','place','problem','advice','pics'])&&
     Array.isArray(block.pics)&&block.pics.every(p=>keys(p,['url','w','h'])));
   }
  }
  // Do not accept a URL/byte field the editor doesn't know how to restore.
  function sites(d,stored=false){
   const found=[];
   function visit(picture,caption){
    check(object(picture)&&(stored?keys(picture.url,['asset'])&&digest(picture.url.asset):
     keys(picture.url,['image'])&&Number.isInteger(picture.url.image)));
    found.push({picture,caption});
   }
   for(const block of d.blocks||[])for(const pic of block.pics)visit(pic,block.caption);
   for(const pic of d.sheet?.photos||[])visit(pic,'表单附图');
   for(const side of ['left','right']){
    const logo=d.noticeLogos?.[side];
    if(object(logo))visit(logo,side==='left'?'左页眉':'右页眉');
   }
   return found;
  }
  async function inspect(input){
   const d=input?.format===templates.format?templates.start(input):input;
   const {raw,pictures}=A.snapshot(d);
   check(pictures.length<=162&&raw.length<=bodyLimit);
   const blocks=(d.blocks||[]).slice(),body=JSON.parse(raw),slots=sites(body),used=new Set(),byURL=new Map(),parts=new Map();
   checkLetter(body);
   check(slots.length===pictures.length);
   let total=0;
   for(const slot of slots){
    const index=slot.picture.url.image,url=pictures[index];
    check(!used.has(index)&&typeof url==='string'&&url.length<=28*MiB);used.add(index);
    if(!byURL.has(url)){
     const blob=photoSource(url);
     check(size(blob.size,imageLimit)&&['image/jpeg','image/png'].includes(blob.type));
     const key=await A.photoDigest(blob);
     byURL.set(url,key);parts.set(key,blob);
    }
    slot.key=byURL.get(url);
    total+=parts.get(slot.key).size;check(total<=totalLimit);
   }
   // Normalization is performed on a detached copy, never on a live editor.
   A.unpack(raw,pictures);
   return {body,slots,parts,blocks};
  }
  async function attachments(input){
   const {slots,parts}=await inspect(input);
   return slots.map(s=>({id:s.key,caption:s.caption,size:parts.get(s.key).size}));
  }
  function groupIds(blocks,encoded,previous,refill){
   const prior=new Map(),seen=new Set();
   const key=ids=>[...ids].sort().join(',');
   function extended(old,now){
    if(old.length>=now.length)return false;
    const remaining=now.slice();
    for(const id of old){
     const at=remaining.indexOf(id);
     if(at<0)return false;
     remaining.splice(at,1);
    }
    return true;
   }
   for(const group of previous){
    const k=key(group.photos);
    if(!prior.has(k))prior.set(k,[]);
    prior.get(k).push(group);
   }
   return blocks.map((b,i)=>{
    const photos=encoded[i].pics.map(p=>p.url.asset);
    const candidates=(prior.get(key(photos))||[]).filter(g=>!seen.has(g.id));
    // A preset may contain several identical blank image rows. Keep those
    // slots stable when the editor returns a freshly deserialized copy.
    const exact=candidates.filter(g=>g.caption===encoded[i].caption);
    const priorSlot=exact.includes(previous[i])?previous[i]:null;
    let value=groups.get(b);
    if(!value||seen.has(value)){
     value=(exact.length===1?exact[0]:priorSlot)?.id;
     // A serialized editor copy has lost object identity. A previously
     // incomplete row cannot be matched by its old set of photo hashes.
     // Do not guess between two identical captions or a changed row count.
     const caption=encoded[i].caption;
     if(!value&&refill&&photos.length&&caption&&previous.length===encoded.length){
      const matches=previous.filter(g=>g.caption===caption);
      if(matches.length===1&&extended(matches[0].photos,photos)&&!seen.has(matches[0].id)&&
       encoded.filter(b=>b.caption===caption).length===1)value=matches[0].id;
     }
     value=value||(candidates.length===1?candidates[0].id:nonce());
    }
    groups.set(b,value);seen.add(value);return value;
   });
  }
  async function word(blob,title){
   check(typeof inspectWord==='function'&&blob instanceof Blob&&size(blob.size,wordLimit),
    'template','请使用支持 Word 模板检查的版本。');
   templates.validateName(title);
   let valid=false;
   try{valid=await inspectWord(blob,title)}catch{}
   check(valid===true,'template','未通过 Word 模板检查。');
  }
  async function pack({type,title,value,include=[],allowPartial=false,wholeFile=false,completeSource},previous=[]){
   const files=new Map(),assets=[];
   let omitted=0,file,bindings=[],positions=0;
   if(type==='word'){
    check(wholeFile===true,'consent','Word 模板可能包含图片和文档属性，请确认同步整个文件。');
    file=value;await word(file,title);
   }else{
    check(type==='draft'||type==='preset');
    check((type==='preset')===(value?.format===templates.format));
    if(type==='preset')check(value.name===title);
    check(Array.isArray(include)&&include.length<=162&&include.every(digest)&&Array.isArray(previous));
    const selected=new Set(include),options=type==='preset'?{...value.options}:null;
    const prior=previous.map(({id,photos,caption})=>{
     check(identifier(id)&&Array.isArray(photos)&&photos.every(digest));
     return {id,photos:photos.slice(),caption};
    });
    const {body,slots,parts,blocks}=await inspect(value);
    positions=slots.length;
    check([...selected].every(h=>parts.has(h)),'selection','附图已变动，请重新选择。');
    for(const {picture,key} of slots){
     if(!selected.has(key)){
      check(allowPartial===true,'consent','有附图尚未确认。请选择要同步的原图，或明确只发送所选内容。');
      omitted++;picture.url=null;continue;
     }
     picture.url={asset:key};
     if(files.has(key))continue;
     const photo=parts.get(key);files.set(key,photo);
     assets.push({hash:key,size:photo.size,mime:photo.type});
    }
    // An opt-out affects the transferable copy only. Never send even the
    // checksum of a withheld image. Keep the complete source in the editor.
    for(const block of body.blocks||[])block.pics=block.pics.filter(p=>p.url);
    if(body.sheet?.photos)body.sheet.photos=body.sheet.photos.filter(p=>p.url);
    for(const side of ['left','right']){
     const logo=body.noticeLogos?.[side];
     if(object(logo)&&!logo.url)body.noticeLogos[side]='none';
    }
    const ids=groupIds(blocks,body.blocks||[],prior,completeSource===true);
    bindings=(body.blocks||[]).map((block,i)=>({
     id:ids[i],caption:block.caption,photos:block.pics.map(p=>p.url.asset)
    }));
    const form=type==='draft'?body:{format:templates.format,name:title,options,draft:body};
    file=json({form,ids});
    check(size(file.size,bodyLimit),'oversize','同步稿超过个人同步上限，本机文件保留。');
   }
   const key=await A.digest(file);files.set(key,file);
   return {files,body:{hash:key,size:file.size},assets,omitted,bindings,positions};
  }
  async function verified(ref,blob){
   check(blob instanceof Blob&&blob.size===ref.size&&await A.digest(blob)===ref.hash,
    'checksum','附件或正文未通过完整性检查，本机版本已保留。');
   return blob;
  }
  async function expectedPositions(meta,file){
   // Count occurrences, including repeated images, from the authenticated
   // parent body. No withheld digest is needed or sent to another device.
   const {form}=await parse(await verified(meta.body,file),bodyLimit);
   return sites(meta.type==='preset'?form.draft:form,true).length+meta.omitted;
  }
  async function decode(meta,files){
   const file=files.get(meta.body.hash);
   if(meta.type==='word'){await word(file,meta.title);return {value:file,groups:[]}}
   const content=await parse(file,bodyLimit);
   check(keys(content,['form','ids'])&&object(content.form)&&Array.isArray(content.ids)&&
     content.ids.every(identifier)&&new Set(content.ids).size===content.ids.length);
   const {form,ids}=content,preset=meta.type==='preset',body=preset?form.draft:form;
   if(preset)check(keys(form,['format','name','options','draft'])&&form.format===templates.format&&form.name===meta.title);
   check(object(body)&&ids.length===(body.blocks?.length||0));
   checkLetter(body);
   const refs=new Map(),used=new Set(),photos=[],assets=[];
   for(const ref of meta.assets){
    const blob=files.get(ref.hash);
    check(blob instanceof Blob);
    refs.set(ref.hash,await A.url(blob.slice(0,blob.size,ref.mime)));
   }
   let total=0;
   const raw=JSON.stringify(body,(k,v)=>{
    if(k==='url'){
     check(keys(v,['asset'])&&refs.has(v.asset));
     total+=files.get(v.asset).size;
     check(photos.length<162&&total<=totalLimit);
     used.add(v.asset);assets.push(v.asset);
     return {image:photos.push(refs.get(v.asset))-1};
    }
    return v;
   });
   check(used.size===refs.size);
   const draft=A.unpack(raw,photos),restored=[];
   let at=0;
   for(const [i,block] of (draft.blocks||[]).entries()){
    groups.set(block,ids[i]);
    const start=at;at+=block.pics.length;
    restored.push({id:ids[i],caption:block.caption,photos:assets.slice(start,at)});
   }
   if(!preset)return {value:draft,groups:restored};
   // Reuse the application's import policy. No decisions, former sign-offs or
   // hidden fields can be introduced by an older custom preset.
   const value=templates.create(draft,form.name,form.options);
   return {value,groups:restored};
  }
  return {attachments,pack,verified,decode,expectedPositions};
 }
 return {codec,digest,identifier,nonce,validate,parse,json,check,failure,wordInspector};
})();
if(typeof module!=='undefined')module.exports=personalContent;
