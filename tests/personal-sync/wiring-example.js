// Optional, callable LA-05 editor wiring. This sample registers no application
// entry point and creates no views. Create one instance per existing editor.
function personalVaultExample({host,model,editor,notify}){
 const Session=typeof module!=='undefined'?require('../../src/personal-session.js'):personalSession;
 const session=Session.open({...model,host,notify});
 // Read a local copy only. Check both the document stamp and the selected
 // library before AND after an asynchronous replacement prompt. The editor
 // must synchronously open a separate copy, never overwrite by title.
 let requestID=0;
 async function openCopy(id,rev){
  const library=session.local();
  if(!library)return {opened:false,reason:'no-library'};
  const ticket=++requestID,stamp=editor.stamp(),sameSession=session.guard();
  const current=()=>ticket===requestID&&sameSession()&&stamp===editor.stamp();
  const stale={opened:false,reason:'stale'};
  let copy;
  try{copy=await library.restore(id,rev)}
  catch(e){if(!current())return stale;throw e}
  if(!current())return stale;
  if(!await editor.canOpenCopy(copy))return {opened:false,reason:'cancelled'};
  if(!current())return stale;
  editor.openCopy(copy);
  return {opened:true};
 }
 return {
  session,openCopy,
  // Call once when registering an observer after each successful connection.
  // Keep that pair of callbacks for this observer, even for late events.
  bindFolder:session.bindFolder,
  onWake:session.wake,
  onClose:session.close
 };
}
if(typeof module!=='undefined')module.exports=personalVaultExample;
