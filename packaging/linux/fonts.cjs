'use strict';
// Fontconfig is the source of system font paths, not fc-match (which may
// substitute unrelated families). Never expose filesystem paths or a general
// file reader to the renderer. A selected catalog file is still hash-checked.
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const run=promisify(execFile);
const format='%{family}\t%{postscriptname}\t%{file}\t%{index}\n';
const normalize=s=>String(s).trim().normalize('NFC').toLowerCase();
const names=row=>[row.cn,row.en,...(row.id==='fang'?['FangSong-GB2312','FangSongGB2312']:[])];
function parse(text){
 return text.split('\n').flatMap(line=>{
  const fields=line.split('\t');
  if(fields.length!==4)return [];
  const [family,postscript,file,index]=fields;
  if(!path.isAbsolute(file)||!/^\d+$/.test(index)||!(/\.(ttf|ttc|otf)$/i.test(file)))return [];
  return [{aliases:[...family.split(','),...postscript.split(',')].filter(Boolean).map(normalize),file,index:Number(index)}];
 });
}
async function scan(){
 try{return parse((await run('/usr/bin/fc-list',['--format',format],{encoding:'utf8',timeout:8000,maxBuffer:8*1024*1024})).stdout)}
 catch(_){return []}
}
const matches=(face,wanted)=>wanted.some(n=>face.aliases.includes(normalize(n)));
async function read(face,size){
 try{
  const file=await fs.open(face.file,'r');
  try{
   const stat=await file.stat();
   if(!stat.isFile()||stat.size<128||stat.size>50000000||size&&stat.size!==size)return null;
   const bytes=await file.readFile();
   if(bytes.length!==stat.size||!['00010000','74746366'].includes(bytes.subarray(0,4).toString('hex')))return null;
   return bytes;
  }finally{await file.close()}
 }catch(_){return null}
}
async function catalog(faces,rows){
 const found=new Map();
 // Check file size and exact aliases first; hash only realistic candidates.
 for(const row of rows){
  if(found.has(row.sha))continue;
  for(const face of faces.filter(f=>matches(f,names(row)))){
   const raw=await read(face,row.bytes);
   if(raw&&createHash('sha256').update(raw).digest('hex')===row.sha){found.set(row.sha,raw);break}
  }
 }
 return found;
}
async function systemSong(faces){
 for(const face of faces.filter(f=>f.index===0&&matches(f,['宋体','SimSun']))){
  const bytes=await read(face);
  if(bytes)return bytes;
 }
 return null;
}
async function register(ipc,current,root,rows){
 const allowed=e=>!!e.senderFrame&&e.sender===current()?.webContents&&e.senderFrame===e.sender.mainFrame&&e.senderFrame.url===root;
 // Avoid starting fc-list on each keystroke while the proof panel is open.
 // Explicit catalog refresh and file reads bypass this short metadata cache.
 let last=0,pending;
 function inventory(force=false){
  if(force||!pending||Date.now()-last>5000){last=Date.now();pending=scan()}
  return pending;
 }
 ipc.handle('fonts:status',async(e,requested)=>{
  if(!allowed(e)||!Array.isArray(requested)||requested.length>128||requested.some(n=>typeof n!=='string'||n.length>128))return [];
  const faces=await inventory();
  return requested.filter(n=>faces.some(face=>matches(face,[n])));
 });
 ipc.handle('fonts:catalog',async e=>allowed(e)?[...(await catalog(await inventory(true),rows)).keys()]:[]);
 ipc.handle('fonts:read',async(e,sha)=>{
  if(!allowed(e))return null;
  const row=rows.find(r=>r.sha===sha);
  if(!row)return null;
  return (await catalog(await inventory(true),[row])).get(sha)||null;
 });
 ipc.handle('fonts:song',async e=>allowed(e)?await systemSong(await inventory(true)):null);
}
module.exports={parse,scan,matches,catalog,systemSong,register};
