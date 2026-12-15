// Injected at document end into the signed, bundled page only. The editor is
// the single source of truth. Type changes open a new document once bound.
(() => {
 const port=window.webkit?.messageHandlers?.documentSession;
 if(!port||!window.letterDocumentID)return;
 let loading=true,bound=false,generation=0,source=[],snapshot=null,staged=0;
 const send=(op,fields={})=>port.postMessage({op,...fields});
 const read=()=>projectUI.active?projectUI.get():getDraft();
 const inWord=()=>document.body.classList.contains('reading');
 const MAX=120*1024*1024,CHUNK=192*1024;
 const signal=op=>{void send(op).catch(()=>notify('未能联系文稿窗口，请将当前草稿另存。'))};
 const check=(ok)=>{if(!ok)throw Error('文稿正在改变或内容无效，请保留原文件。')};
 class MissingPicture extends Error {
  constructor(group,index){super();this.location=[group+1,index+1]}
 }
 const changed=()=>{
  if(loading||inWord())return;
  generation++;
  void send('edited',{generation}).catch(()=>notify('本次修改尚未记录，请另存草稿。'));
 };
 // A freshly opened file can be bound even while its local edit count is zero.
 const ownsDraft=()=>!loading&&(bound||generation>0);
 function openTemplate(name,variant){
  if(!ownsDraft())return false;
  void send('template',{name,variant}).catch(()=>notify('无法新建模板窗口，当前内容已保留。'));
  return true;
 }
 function decode(raw){
  const d=JSON.parse(raw,(k,v)=>{
   check(!['__proto__','constructor','prototype'].includes(k));
   return v;
  });
  if(d?.format===projectDocs.format)return projectDocs.normalize(d);
  if(d?.version===1&&Array.isArray(d.blocks)&&d.blocks.length<=80){
   for(const [group,block] of d.blocks.entries()){
    if(!Array.isArray(block?.pics)||block.pics.length>2)continue;
    for(const [index,pic] of block.pics.entries()){
     // Empty groups are legitimate placeholders. A referenced image must
     // be present in the draft itself. Never fetch an external location.
     if(typeof pic?.url!=='string'||!/^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/.test(pic.url))
      throw new MissingPicture(group,index);
    }
   }
  }
  return validDraft(d);
 }
 async function start(hasFile,kind,variant){
  if(!loading)return false;
  try{
   const raw=source.join('');source=[];staged=0;
   if(hasFile){
    const d=decode(raw);
    if(d.format===projectDocs.format)check(projectUI.openDraft(d,true));
    else{
     for(const [group,b] of d.blocks.entries())for(const [index,pic] of b.pics.entries()){
      const image=new Image();image.src=pic.url;
      try{await image.decode()}catch{throw new MissingPicture(group,index)}
      if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth>60000||image.naturalHeight>60000)
       throw new MissingPicture(group,index);
      pic.w=image.naturalWidth;pic.h=image.naturalHeight;
     }
     restore(d,false);revision++;savedRevision=revision;
    }
   }else if(kind)check(projectUI.choose(kind,null,false,variant));
   generation=0;bound=hasFile;loading=false;
   document.body.inert=false;
   $('state').textContent=hasFile?'已打开文稿':'新文稿';
   return true;
  }catch(error){
   document.body.inert=true;loading=true;
   if(error instanceof MissingPicture)return error.location;
   return false;
  }
 }
 function begin(owner,version){
  check(typeof owner==='string'&&owner.length>0&&owner.length<=64&&version===generation);
  check(!loading&&!pending&&!snapshot&&!window.letterFocus?.composing);
  // A Word editing session is separate. Never replace a draft with imported
  // XML or claim that saving the underlying draft saved a modified .docx.
  const raw=JSON.stringify(read());
  check(raw.length>0&&raw.length<=MAX);
  snapshot={owner,raw,generation,at:0};
  return [generation,raw.length];
 }
 function next(owner){
  check(snapshot&&owner===snapshot.owner&&generation===snapshot.generation);
  const {raw,at}=snapshot;
  check(at<raw.length);
  let end=Math.min(raw.length,at+CHUNK);
  const last=raw.charCodeAt(end-1);
  if(last>=0xd800&&last<=0xdbff)end--;
  snapshot.at=end;
  return raw.slice(at,end);
 }
 function end(owner){
  // A refused duplicate/save must not dispose another in-flight transfer.
  if(!snapshot||snapshot.owner!==owner)return false;
  const s=snapshot;snapshot=null;
  return s.at===s.raw.length&&s.generation===generation&&!pending&&!window.letterFocus?.composing;
 }
 function inspect(){
  const d=read(),node=document.activeElement;
  const chosen=typeof node?.value==='string'&&node.selectionEnd>node.selectionStart?
   node.value.slice(node.selectionStart,node.selectionEnd):String(getSelection()||'');
  const content=chosen||d.body||d.subject||d.title||'';
  const sheet=document.querySelector('#sheets .paper');
  const paragraph=sheet?.querySelector('.body p,.para,.line,p')||sheet;
  const css=paragraph&&getComputedStyle(paragraph);
  const face=officeFaces.get(d.typography?.body);
  const family=face?.cn||d.fontBody||(projectUI.active?'宋体':'仿宋_GB2312');
  return {text:content.slice(0,8192),family,partial:content.length>8192,selection:!!chosen,
   alternate:face?.en||'',width:(parseFloat(css?.width)||paragraph?.clientWidth||607)*.75,
   indent:(parseFloat(css?.textIndent)||0)*.75,points:parseFloat(css?.fontSize)*.75||14};
 }
 const portable=$('save').onclick,openOld=$('open').onclick;
 $('fresh').onclick=()=>signal('new');
 $('open').onclick=()=>signal('open');
 const confirmed=()=>!window.letterFocus||window.letterFocus.confirmed();
 $('save').onclick=()=>{
  if(inWord())$('saveWord').click();
  else if(confirmed())signal('save');
 };
 async function finishWrites(){
  if(!confirmed())return false;
  const message=await window.letterFinishWrites();
  // The user can begin composing while a photo or archive write is flushing.
  return confirmed()?message:false;
 }
 async function otherDraftSessions(){
  const ids=await send('openDraftSessions');
  check(Array.isArray(ids)&&ids.every(id=>typeof id==='string'&&id!==window.letterDocumentID&&/^[A-Za-z0-9-]{1,64}$/.test(id)));
  return new Set(ids);
 }
 window.letterDoc={
  usePhotoURLs:true,
  changed,openTemplate,begin,next,end,inspect,start,finishWrites,otherDraftSessions,
  stage(part){
   check(loading&&typeof part==='string'&&part.length<=CHUNK&&staged+part.length<=MAX);
   staged+=part.length;source.push(part);
  },
  bind(){bound=true},
  portable(){if(!inWord())portable()},
  legacy(){if(!inWord())openOld()},
  print(){if(!inWord())return prepareNativeOutput(true)},
  get ownsDraft(){return ownsDraft()},
  get generation(){return generation}
 };
 document.body.inert=true;
 signal('ready');
})();
