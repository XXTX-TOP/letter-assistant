// Government-only entry. No document, department, address or request parameters leave this machine.
'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const http=require('node:http'),crypto=require('node:crypto');
const build=require('./build.cjs');
const source='https://www.protocol.gov.hk/images/emblem01.gif';
const limit=512*1024,hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const cacheDir=path.join(os.homedir(),'.letter-assistant','hk-official');
function inspect(data){
 const invalid=()=>{throw Error('Invalid standard image')};
 if(data.length<14||data.length>limit||!/^GIF8[79]a$/.test(data.toString('ascii',0,6)))invalid();
 const width=data.readUInt16LE(6),height=data.readUInt16LE(8);
 if(Math.min(width,height)<96||Math.max(width,height)>4096||Math.abs(width/height-1)>.05)invalid();
 const palette=n=>n&128?6<<(n&7):0;
 let i=13+palette(data[10]),frames=0;
 while(i<data.length){
  const code=data[i++];
  if(code===59&&frames===1&&i===data.length)return {width,height};
  if(code===33)i++;
  else if(code===44){
   if(++frames>1||i+9>=data.length||data.readUInt32LE(i)!==0||
      data.readUInt16LE(i+4)!==width||data.readUInt16LE(i+6)!==height)invalid();
   i+=10+palette(data[i+8]);
  }else invalid();
  while(i<data.length&&data[i])i+=1+data[i];
  i++;
 }
 invalid();
}
async function acquire(dir=cacheDir,request=fetch){
 const key=path.join(dir,'emblem01-v1.json');
 await fs.mkdir(dir,{recursive:true,mode:0o700});
 if(!(await fs.lstat(dir)).isDirectory())throw Error('Invalid cache');
 let data;
 try{
  const meta=await fs.lstat(key);
  if(!meta.isFile()||meta.size>limit*2)throw Error('Invalid cache');
  const record=JSON.parse(await fs.readFile(key,'utf8'));
  data=Buffer.from(record.gif,'base64');
  if(record.source!==source||hash(data)!==record.sha256)throw Error('Cache mismatch');
  inspect(data);
  return data;
 }catch(error){if(error.code!=='ENOENT')throw error}
 const response=await request(source,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(12000)});
 if(response.status!==200||!/^image\/gif(?:;|$)/i.test(response.headers.get('content-type'))||
    Number(response.headers.get('content-length'))>limit)throw Error('Unexpected response');
 let size=0;
 const chunks=[];
 for await(const part of response.body){
  if((size+=part.length)>limit)throw Error('Oversize image');
  chunks.push(part);
 }
 data=Buffer.concat(chunks);inspect(data);
 const tmp=key+'.'+crypto.randomUUID();
 await fs.writeFile(tmp,JSON.stringify({source,sha256:hash(data),gif:data.toString('base64')}),{mode:0o600,flag:'wx'});
 try{await fs.link(tmp,key)}finally{await fs.unlink(tmp)}
 return data;
}
async function serve(load=acquire){
 const route='/'+crypto.randomBytes(24).toString('hex')+'/';
 let host,pending;
 const html=build({official:true});
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  if(req.headers.host!==host)return res.writeHead(403).end();
  if(req.url===route&&req.method==='GET')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);
  if(req.url!==route+'asset'||req.method!=='POST'||req.headers.origin!=='http://'+host||
     req.headers['x-hk-official']!=='1')return res.writeHead(403).end();
  try{
   pending??=load().finally(()=>{pending=null});
   const data=await pending;
   inspect(data);
   res.writeHead(200,{'Content-Type':'image/gif'}).end(data);
  }catch{res.writeHead(503).end()}
 });
 await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
 host='127.0.0.1:'+server.address().port;
 return {url:'http://'+host+route,server};
}
if(require.main===module)serve().then(({url})=>console.log('限已有合法使用權的官方工作環境，僅限本機。關閉服務請按 Ctrl+C。\n'+url));
module.exports={serve,acquire,inspect,source};
