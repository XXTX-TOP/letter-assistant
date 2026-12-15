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
 // A current receipt concerns the editor only. A connected peer (or an
 // older client with no receipt field) is never counted as having applied it.
 const receiptNote='“已应用”只表示该版本已载入编辑器，无法确认对方是否保存。请各自保存副本，阅读和签收需另行确认。';
 const pendingView=(s,editing)=>!!(editing||s.dirty||s.conflicts?.length);
 function receipt(p,rev,hold=false){
  if(!Number.isSafeInteger(rev)||rev<1)return '';
  if(hold)return '待同步后核对';
  if(!Number.isSafeInteger(p.applied)||p.applied<0||p.applied>rev)return '版本未确认';
  if(!p.applied)return '等待应用';
  return '已应用第 '+p.applied+' 版'+(p.applied<rev?'，待更新':'');
 }
 function delivery(s,editing=false){
  if(!s||!Number.isSafeInteger(s.rev)||s.rev<1||s.mode!=='host'&&s.phase!=='online'||
     s.phase==='offline'||s.phase==='ended')return {total:0,applied:0,pending:0};
  const others=s.people.filter(p=>p.id!==s.self.id);
  const applied=pendingView(s,editing)?0:others.filter(p=>p.applied===s.rev).length;
  return {total:others.length,applied,pending:others.length-applied};
 }
 const member=(p,self,rev,hold)=>name(p)+(p.id===self?'（我）':'')+(p.host?' · 发起人':'')+
   (p.field?' · 正在填写'+p.field:'')+(rev?' · '+receipt(p,rev,hold):'');
 // Only an explicit choice in the setup panel can start a cross-network
 // exchange. Keep codes out of summary(), edit history and draft storage.
 function access(s){
  const a={out:'',copy:'',input:'',submit:'',hint:'',renew:''};
  if(!s?.internet||s.phase==='ended'||s.pending?.length)return a;
  if(s.phase==='waiting')return {...a,hint:'本机已确认，请等待对方核对。'};
  if(s.exchange==='gathering')a.hint='正在向 Cloudflare STUN 查询公网地址，文稿留在本机。';
  else if(s.exchange==='checking')a.hint='正在建立加密直连，请稍候。';
  else if(s.mode==='host'){
   if(s.exchange==='offer'&&s.exchangeCode){
    a.out=s.exchangeCode;a.copy='复制邀请';a.input='粘贴对方的回码（LR3-…）';a.submit='连接';
    a.hint='邀请 2 分钟有效，含公网地址。请单独发给对方，收到回码后粘贴连接。';
    a.renew='更换邀请';
   }else if(!s.exchange){
    a.renew=s.people.length>1?'邀请下一位':'生成新邀请';
    a.hint='每次邀请仅供一台电脑使用。再次邀请或断线重连时，请生成新邀请。';
   }
  }else if(s.mode==='guest'&&s.exchange==='reply'&&s.exchangeCode){
   a.out=s.exchangeCode;a.copy='复制回码';
   a.hint='请立即将回码私发给发起人。回码含公网地址，等待连接最长 60 秒，邀请到期即失效。';
  }else if(!s.exchange&&(s.mode==='browse'||s.phase==='offline')){
   a.input='粘贴直连邀请（LA3-…）';a.submit='生成回码';
   a.hint=s.phase==='offline'?'本机稿已保留，请粘贴原房间的新邀请。':'只粘贴熟悉的同事发来的邀请。生成回码时将查询公网地址。';
  }
  return a;
 }
 const status=s=>{
  if(!s)return '同网协作';
  const conflict=s.conflicts.length?'有 '+s.conflicts.length+' 处冲突':'';
  if(s.phase==='ended'||s.phase==='offline'){
   const state=s.phase==='ended'?'共享已结束':'已离线';
   return state+(conflict?'，'+conflict:s.dirty?'，本机修改未同步':'');
  }
  if(conflict)return conflict;
  if(s.pending.length)return '等待双方核对';
  if(s.internet){
   if(s.exchange==='gathering')return '正在查询直连地址';
   if(s.exchange==='offer')return '等待对方回码';
   if(s.exchange==='reply')return '请发送回码';
   if(s.exchange==='checking')return '正在建立直连';
   if(s.mode==='browse')return '等待直连邀请';
   if(s.phase==='waiting')return '等待对方确认';
   if(s.mode==='host'&&s.people.length===1)return '等待生成邀请';
  }
  if(s.phase==='connecting')return '正在连接';
  if(s.phase==='waiting')return '等待对方确认';
  if(s.phase==='browse')return s.overlay?'等待跨网邀请':s.inviteOnly?'请粘贴同网邀请':'查找同网邀请';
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
 // A picture description belongs to one group. Reject richer shapes here,
 // before replacing a picture by a reference could discard its extra fields.
 const pointFields=['trade','drawing','place','problem','advice'];
 const blockKeys=['kind','caption','pics',...pointFields];
 const refKeys=['sha','type','size','w','h'],imageKeys=['url','w','h'];
 const exactKeys=(item,keys)=>item&&typeof item==='object'&&!Array.isArray(item)&&
  Object.keys(item).length===keys.length&&keys.every(k=>Object.hasOwnProperty.call(item,k));
 function checkMedia(doc,refs=false){
  if(doc.blocks===undefined&&doc.sheet?.photos===undefined)return;
  const keys=refs?refKeys:imageKeys;
  function pictures(list,where){
   if(!Array.isArray(list)||list.some(p=>!exactKeys(p,keys)))
    throw Error(where+'含不支持的图片信息或逐图图注。请保留原稿，在副本中'+
     (doc.blocks?'将照片和说明按组整理':'将说明写入表单')+'后再共享。');
  }
  if(doc.blocks!==undefined){
   if(!Array.isArray(doc.blocks)||doc.blocks.length>80||doc.sheet?.photos!==undefined)
    throw Error('无法核对附页结构。请保留原稿，检查附页后再共享。');
   for(const [i,b] of doc.blocks.entries()){
    const where='第 '+(i+1)+' 组附页';
    if(!exactKeys(b,blockKeys)||!['point','photo'].includes(b.kind)||
       (b.kind==='photo'?pointFields.some(k=>b[k]):b.caption))
     throw Error(where+'含本版本无法显示的内容。请保留原稿，在副本中整理后再共享。');
    if(b.pics?.length>2)throw Error(where+'超过两张照片。请保留原稿，在副本中分组，每组最多两张照片、共用一条说明。');
    pictures(b.pics,where);
   }
  }else if(doc.sheet?.photos!==undefined){
   if(doc.sheet.photos?.length>12)throw Error('表单协作最多支持 12 张照片，请保留原稿，另存副本后整理。');
   pictures(doc.sheet.photos,'表单');
  }
 }
 function check(doc,media=false){
  if(!doc||typeof doc!=='object')throw Error('请先打开文书。');
  if(!media&&(doc.blocks?.length||doc.sheet?.photos?.length))throw Error('此版本仅支持文字和表格，无法共享带附页或照片的文稿。本机原稿未更改，请使用支持照片的 Mac 版协作。');
  checkMedia(doc);
  if(doc.format===docs.format){
   if(!docs.catalog.items.has(doc.kind))throw Error('当前版本不支持该协作文种，请双方更新到相同版本。');
   const draft=docs.normalize(doc);
   if(draft.noticeLogos&&Object.values(draft.noticeLogos).some(v=>typeof v!=='string'))
    throw Error('自定义页眉图片仅随本机文稿保存。请在副本中选择内置标识后再共享。');
   // A missing specialized section must not turn into local project defaults.
   for(const key of ['daily','job','sheet','contract','request','rect']){
    if(draft[key]&&!doc[key])throw Error('专用表单字段不完整，请核对协作版本和原稿。');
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
 function description(s,editing=false){
  const up=(s.out/1024).toFixed(1),down=(s.in/1024).toFixed(1);
  const {total,applied}=delivery(s,editing);
  const result=!total?'':pendingView(s,editing)?'同步后核对回执':'对方已应用 '+applied+'/'+total;
  return '版本 '+s.rev+(result?'   ·   '+result:'')+'   ·   发送 '+up+' KB   ·   接收 '+down+' KB';
 }
 return {name,member,receipt,receiptNote,delivery,access,status,compact,editStream,decision,summary,revision,check,checkMedia,wire,mapPictures,match,move,heading,description};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=peerPresentation;
