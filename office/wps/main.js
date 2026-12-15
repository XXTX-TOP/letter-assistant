'use strict';
// Offline WPS creates its own index.html and loads this file. No document
// access on startup. Open only the local task pane packaged beside main.js.
var letterLayoutPane=null;
function OnAddInLoad(){return true}
function OpenLetterLayout(){
 try{
  const app=globalThis.Application||globalThis.wps;
  const source=new URL('taskpane.html',location.href);
  if(source.protocol!=='file:'||source.host)throw Error();
  if(letterLayoutPane){
   try{letterLayoutPane.Visible=true;return true}catch(_){letterLayoutPane=null}
  }
  letterLayoutPane=app.CreateTaskPane(source.href);
  letterLayoutPane.Visible=true;
  return true;
 }catch(_){
  alert('请在支持本地 JS 加载项的 WPS 文字客户端中打开完整的文书助手加载项。');
  return false;
 }
}
