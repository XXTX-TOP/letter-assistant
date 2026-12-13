// Presentation shared by AppKit/WebKit and the standalone Win32 editor.
// The helper owns networking, document ordering and authorization.
const peerPresentation=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const docs=node?require('./project.js'):projectDocs;
 const letter=node?require('./letter.js'):letterTools;
 const initials=person=>String(person.id||'').slice(0,8).toUpperCase();
 const name=person=>person.name+' · '+initials(person);
 const member=(p,self)=>name(p)+(p.id===self?'（我）':'')+(p.host?' · 发起人':'')+(p.field?' · 正在填写'+p.field:'');
 const status=s=>{
  if(!s)return '同网协作';
  if(s.conflicts.length)return '有 '+s.conflicts.length+' 处冲突';
  if(s.pending.length)return '等待双方核对';
  if(s.phase==='ended')return '共享已结束';
  if(s.phase==='offline')return '已离线，保留本机修改';
  if(s.phase==='connecting')return '正在连接';
  if(s.phase==='waiting')return '等待对方确认';
  if(s.phase==='browse')return '查找同网邀请';
  if(s.dirty)return '正在同步';
  if(s.people.length===1)return '已共享 · 等待加入';
  const busy=s.people.find(p=>p.id!==s.self.id&&p.field);
  return busy?busy.name+' · '+busy.field:s.people.length+' 人在线';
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
 function check(doc,media=false){
  if(!doc||typeof doc!=='object')throw Error('请先打开文书。');
  if(!media&&(doc.blocks?.length||doc.sheet?.photos?.length))throw Error('当前客户端不支持共享附页和现场照片。');
  if(doc.format===docs.format)return docs.normalize(doc);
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
   for(const k of ['rate','open','partial','urgentOpen'])delete q[k];
   d.daily=q;
  }
  if(d.daily||d.contract||d.sheet)delete d.title;
  return d;
 }
 function match(d,template){
  if(heading(d)!==template)throw Error('文稿类型已变化，已保留当前草稿。');
  return d;
 }
 // The editor and Win32 EM_GETSEL both use UTF-16 offsets.
 function move(old,value,start,end){
  if(old===value)return [start,end];
  let p=0,r=0;
  const n=Math.min(old.length,value.length);
  while(p<n&&old.charCodeAt(p)===value.charCodeAt(p))p++;
  while(r<n-p&&old.charCodeAt(old.length-1-r)===value.charCodeAt(value.length-1-r))r++;
  const offset=i=>i<=p?i:i>=old.length-r?i+value.length-old.length:Math.min(i,value.length-r);
  return [offset(start),offset(end)];
 }
 const heading=doc=>(doc.kind||'工作联系函')+(doc.contract?' · '+doc.contract.type:'');
 function description(s){
  const up=(s.out/1024).toFixed(1),down=(s.in/1024).toFixed(1);
  return '版本 '+s.rev+'   ·   已发 '+up+' KB   ·   收到 '+down+' KB';
 }
 return {name,member,status,compact,decision,summary,revision,check,wire,mapPictures,match,move,heading,description};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=peerPresentation;
