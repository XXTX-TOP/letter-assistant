// Presentation shared by AppKit/WebKit and the standalone Win32 editor.
// The helper owns networking, document ordering and authorization.
const peerPresentation=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const docs=node?require('./project.js'):projectDocs;
 const letter=node?require('./letter.js'):letterTools;
 const daily=node?require('./daily.js'):dailyReport;
 const calculated=[...daily.ratios,...daily.balances].map(([key])=>key);
 const initials=person=>String(person.id||'').slice(0,8).toUpperCase();
 const name=person=>person.name+' · '+initials(person);
 const member=(p,self)=>name(p)+(p.id===self?'（我）':'')+(p.host?' · 发起人':'')+(p.field?' · 正在填写'+p.field:'');
 const status=s=>{
  if(!s)return '同网协作';
  const conflict=s.conflicts.length?'有 '+s.conflicts.length+' 处冲突':'';
  if(s.phase==='ended'||s.phase==='offline'){
   const state=s.phase==='ended'?'共享已结束':'已离线';
   return state+(conflict?'，'+conflict:s.dirty?'，本机修改未同步':'');
  }
  if(conflict)return conflict;
  if(s.pending.length)return '等待双方核对';
  if(s.phase==='connecting')return '正在连接';
  if(s.phase==='waiting')return '等待对方确认';
  if(s.phase==='browse')return '查找同网邀请';
  if(s.dirty)return '正在同步';
  if(s.people.length===1)return '已共享 · 等待加入';
  const busy=s.people.find(p=>p.id!==s.self.id&&p.field);
  return busy?name(busy)+' · '+busy.field:s.people.length+' 人在线';
 };
 const compact=({before,after,name})=>name+'　'+before+' → '+after;
 function decision(s,index,choice){
  if(!s.conflicts[index]||!s.choiceKey||!['local','remote'].includes(choice))throw Error('冲突已更新，请重新核对。');
  const cmd={cmd:'resolve',key:s.choiceKey,choice};
  if(s.conflicts.length>1)cmd.index=index;
  return cmd;
 }
 function revision(e){
  return e.first?'　版本 '+e.first+(e.first===e.last?'':'–'+e.last):'';
 }
 function summary(entries){
  const lines=['同网协作修改摘要','仅含当前设备已确认的近期修改，按新到旧排列。连续输入会合并，长内容已节选。','姓名由参与者填写，设备标识用于区分同名参与者。'];
  for(const e of entries){
   lines.push('',e.time+revision(e)+'　'+name(e.actor));
   for(const c of e.changes)lines.push('　'+compact(c).replace(/\r?\n/g,'\n　'));
   if(e.count>e.changes.length)lines.push('　另有 '+(e.count-e.changes.length)+' 处修改。');
  }
  return lines.join('\n');
 }
 // A caption belongs to the pictured group. Never silently drop extra
 // per-picture text or copy fields the form doesn't display into a new room.
 const pointFields=['trade','drawing','place','problem','advice'];
 const blockKeys=['kind','caption','pics',...pointFields];
 const refKeys=['sha','type','size','w','h'],imageKeys=['url','w','h'];
 const exactKeys=(item,keys)=>item&&typeof item==='object'&&!Array.isArray(item)&&
  Object.keys(item).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(item,k));
 function checkMedia(doc,refs=false){
  if(doc.blocks===undefined&&doc.sheet?.photos===undefined)return;
  function pictures(list,limit){
   if(!Array.isArray(list)||list.length>limit||list.some(p=>!exactKeys(p,refs?refKeys:imageKeys)))
    throw Error('图片数量或附加信息不受支持。请保留原稿，在副本中按组填写图注后再共享。');
  }
  if(doc.blocks!==undefined){
   if(!Array.isArray(doc.blocks)||doc.blocks.length>80||doc.sheet?.photos!==undefined)
    throw Error('无法核对附页结构。请保留原稿，检查附页后再共享。');
   for(const [i,b] of doc.blocks.entries()){
    if(!exactKeys(b,blockKeys)||!['point','photo'].includes(b.kind)||
       (b.kind==='photo'?pointFields.some(k=>b[k]):b.caption))
     throw Error('第 '+(i+1)+' 组附页含无法显示的内容。请保留原稿，在副本中整理后再共享。');
    pictures(b.pics,2);
   }
  }else pictures(doc.sheet.photos,12);
 }
 function check(doc,media=false){
  if(!doc||typeof doc!=='object')throw Error('请先打开文书。');
  if(!media&&(doc.blocks?.length||doc.sheet?.photos?.length))throw Error('当前客户端不支持共享附页和现场照片。');
  if(media)checkMedia(doc);
  if(doc.format===docs.format){
   if(!docs.catalog.items.has(doc.kind))throw Error('当前版本不支持该协作文种，请双方更新到相同版本。');
   const draft=docs.normalize(doc);
   if(draft.noticeLogos&&Object.values(draft.noticeLogos).some(v=>typeof v!=='string'))
    throw Error('自定义页眉图片仅随本机文稿保存。请在副本中选择内置标识后再共享。');
   // A missing section must not turn into local project defaults. An
   // explicitly empty table is valid. Optional formatting may be removed.
   if(!Array.isArray(doc.rows)||!Array.isArray(doc.headers))
    throw Error('表格字段不完整，请核对协作版本和原稿。');
   for(const key of ['daily','job','sheet','contract','request','rect','handover','noticeLogos','dispatch']){
    if(draft[key]&&(!doc[key]||!Object.keys(doc[key]).length))throw Error('专用表单字段不完整，请核对协作版本和原稿。');
   }
   return draft;
  }
  if(doc.format)throw Error('请先将模板或原稿打开为可编辑草稿，再发起同网协作。');
  const accepted=new Set([...Object.keys(letter.defaults()),'level','blocks','version','sync','embed','marks','typography']);
  if(Object.keys(doc).some(k=>!accepted.has(k))||typeof doc.embed!=='boolean')throw Error('当前版本不支持共享此函件字段。');
  return letter.validateDraft({...doc});
 }
 // Do not synchronize derived values. Concurrent changes to a total and
 // its numerator would invent conflicts (and a spurious imported balance).
 function mapPictures(doc,transform){
  if(doc.blocks?.length)return {...doc,blocks:doc.blocks.map(b=>({...b,pics:b.pics.map(transform)}))};
  if(doc.sheet?.photos?.length)return {...doc,sheet:{...doc.sheet,photos:doc.sheet.photos.map(transform)}};
  return doc;
 }
 function wire(raw,transform){
  const d=transform?mapPictures(check(raw,true),transform):check(raw);
  if(d.daily){
   const q={...d.daily};
   // Keep imported discrepancies, previous-day evidence and manual totals.
   // The receiver recomputes only derived values after merging actual inputs.
   for(const k of calculated)delete q[k];
   if(q.salesAuto){delete q.total;delete q.closed}
   d.daily=q;
  }
  if(d.daily||d.contract||d.sheet)delete d.title;
  return d;
 }
 function match(d,template){
  if(heading(d)!==template)throw Error('文稿类型已变化，已保留当前草稿。');
  return d;
 }
 // Inputs and Win32 EM_GETSEL use UTF-16. Never split a pair of surrogates
 // when two different symbols happen to share their leading code unit.
 function sharedEnds(old,value){
  const n=Math.min(old.length,value.length),lo=c=>c>=0xdc00&&c<=0xdfff;
  let p=0,r=0;
  while(p+256<=n&&old.slice(p,p+256)===value.slice(p,p+256))p+=256;
  while(p<n&&old.charCodeAt(p)===value.charCodeAt(p))p++;
  if(p&&(lo(old.charCodeAt(p))||lo(value.charCodeAt(p))))p--;
  while(r+256<=n-p&&old.slice(old.length-r-256,old.length-r)===value.slice(value.length-r-256,value.length-r))r+=256;
  while(r<n-p&&old.charCodeAt(old.length-1-r)===value.charCodeAt(value.length-1-r))r++;
  if(r&&lo(old.charCodeAt(old.length-r)))r--;
  return [p,r];
 }
 function move(old,value,start,end){
  if(old===value)return [start,end];
  const [p,r]=sharedEnds(old,value);
  const offset=i=>i<=p?i:i>=old.length-r?i+value.length-old.length:Math.min(i,value.length-r);
  return [offset(start),offset(end)];
 }
 // The local bridge is distinct from the network protocol. Only send a
 // sparse edit against an acknowledged snapshot of this exact editor. Keep
 // a private copy of mutable rows; a subsequent in-place input must not
 // modify the reference we're diffing against. Reuse untouched subtrees.
 function editStream(){
  let previous=null;
  const reset=()=>{previous=null};
  function packet(draft,seen,serial,ack){
   const prior=previous?.seen===seen&&previous.serial===ack&&serial===ack+1?previous.data:null;
   const changes=[],path=[];
   function capture(old,v,track){
    if(old===v)return v;
    const array=Array.isArray(v);
    if(v&&typeof v==='object'){
     const comparable=old&&typeof old==='object'&&Array.isArray(old)===array&&(!array||old.length===v.length);
     let copy=comparable?null:array?[]:Object.create(null);
     const write=()=>copy||(copy=array?old.slice():Object.assign(Object.create(null),old));
     for(const k of Object.keys(v)){
      if(!array&&v[k]===undefined)continue;
      path.push(k);
      const before=comparable?old[k]:undefined;
      const next=capture(before,v[k]===undefined?null:v[k],track&&comparable);
      if(!comparable||next!==before)write()[k]=next;
      path.pop();
     }
     if(comparable&&!array)for(const k of Object.keys(old)){
      if(!Object.prototype.hasOwnProperty.call(v,k)||v[k]===undefined){
       if(track)changes.push({p:[...path,k],d:true});
       delete write()[k];
      }
     }
     if(!comparable&&track)changes.push({p:path.slice(),v:copy});
     return copy||old;
    }
    if(track){
     if(typeof v==='string'&&typeof old==='string'&&old.length>256){
      const [s,r]=sharedEnds(old,v);
      if(s+r>40){
       changes.push({p:path.slice(),t:{s,e:old.length-r,i:v.slice(s,v.length-r)}});
       return v;
      }
     }
     changes.push({p:path.slice(),v});
    }
    return v;
   }
   const data=capture(prior,draft,!!prior);
   previous={seen,serial,data};
   const meta={cmd:'edit',seen,serial};
   if(prior&&changes.length&&changes.length<=64&&JSON.stringify(changes).length<=65536)
    return {...meta,patch:changes};
   return {...meta,draft:data};
  }
  return {packet,reset};
 }
 const heading=doc=>(doc.kind||'工作联系函')+(doc.contract?' · '+doc.contract.type:'');
 function description(s){
  const up=(s.out/1024).toFixed(1),down=(s.in/1024).toFixed(1);
  return '版本 '+s.rev+'   ·   已发 '+up+' KB   ·   收到 '+down+' KB';
 }
 return {name,member,status,compact,editStream,decision,summary,revision,check,checkMedia,wire,mapPictures,match,move,heading,description};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=peerPresentation;
