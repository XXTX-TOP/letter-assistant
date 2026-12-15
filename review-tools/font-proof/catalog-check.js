 // A storage key alone proves neither readability nor the identity of the
 // face. A failed read invalidates this window's binding, never the file.
 function confirmed(row){
  return !!row&&get(row.id)===row&&!failed.has(row.id)&&
   (pageFontSources.confirmed(row,loaded.get(row.id))||pageFontSources.confirmed(row,originalFace));
 }
 async function available(names){
  for(const row of list){
   if(!['sunTtf','sun','fang'].includes(row.id)||!names.includes(row.cn))continue;
   if(confirmed(row))return true;
   if(has(row)&&!failed.has(row.id)&&await load(row.id)&&confirmed(row))return true;
  }
  return false;
 }
 function rejectCache(row){
  let revoked=false;
  for(const entry of list){
   if(entry.sha!==row.sha)continue;
   const id=entry.id,face=loaded.get(id);
   failed.add(id);
   if(face){
    document.fonts.delete(face);loaded.delete(id);
    document.documentElement.style.removeProperty('--face-'+id);revoked=true;
   }
   if(pageFontSources.revoke(id))revoked=true;
  }
  refresh();
  if(revoked){pageFontSources.changed();redraw()}
 }
 async function data(row){
  if(!row||get(row.id)!==row)return;
  try{return await readStored(row)}
  catch(_){rejectCache(row);throw Error('字体校验失败')}
 }
