'use strict';
// Pure, deterministic fixtures. No iCloud account, user drafts or real photos.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {createHash}=require('node:crypto');
const {deflateSync,crc32}=require('node:zlib');
const letter=require('../../src/letter.js'),templates=require('../../src/template-preset.js');
const docs=require('../../src/project.js'),rules=require('../../src/register.js');
function bytes(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(kind,content){
 const data=Buffer.concat([Buffer.from(kind),content]);
 return Buffer.concat([bytes(content.length),data,bytes(crc32(data))]);
}
// Large variant crosses the 384 KiB native chunk boundary with valid pixels.
function picture(i,large=false){
 const w=large?512:1,h=large?258:1,stride=3*w+1,raw=Buffer.alloc(stride*h);
 const color=Buffer.from([15*i,120,230]);
 for(let y=0;y<h;y++)raw.fill(color,y*stride+1,(y+1)*stride);
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
  chunk('IHDR',Buffer.concat([bytes(w),bytes(h),Buffer.from([8,2,0,0,0])])),
  chunk('IDAT',deflateSync(raw,large?{level:0}:{})),chunk('IEND',Buffer.alloc(0))]);
 return {w,h,url:'data:image/png;base64,'+png.toString('base64')};
}
function draft(){
 return {...templates.fresh('工作联系函'),org:'虚构服务中心',to:'示例单位',stem:'DEMO',branch:'',
  subject:'合成四图',body:'原稿文字',blocks:[1,2,3,4].map(i=>({
   kind:'photo',caption:'合成图注'+i,trade:'',place:'',drawing:'',problem:'',advice:'',pics:[picture(i)]
  }))};
}
const photoSource=url=>new Blob([Buffer.from(url.split(',')[1],'base64')],{type:url.slice(5,url.indexOf(';'))});
// Use the production serializer, digest, unpack and template validators. FileReader
// is the only archive dependency replaced in Node; no ledger transaction is opened.
const filing=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../src/filing.js'),'utf8')+'\nfiling',
 {dispatchRules:rules,projectDocs:docs,validDraft:letter.validateDraft,crypto:globalThis.crypto,Blob,Uint8Array,
  setTimeout,clearTimeout,JSON,Date});
filing.url=async blob=>'data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');
function memory(){
 const rows=new Map(),objects=new Map();
 return {
  async all(scope){return [...rows.values()].filter(r=>r.meta.scope===scope).map(r=>structuredClone(r))},
  async history(scope,id){return (await this.all(scope)).filter(r=>r.meta.id===id)},
  async get(scope,key){return objects.get(scope+key)},
  async add(row,assets,verify,signal){
   const {meta,rev}=row;
   if(verify)verify(await this.all(meta.scope));
   signal?.throwIfAborted();
   if(rows.has(rev))return;
   for(const [key,value] of assets)objects.set(meta.scope+key,value);
   rows.set(rev,structuredClone(row));
  },
  async mark(scope,rev,token,signal){
   signal?.throwIfAborted();
   const row=rows.get(rev);if(!row||row.meta.scope!==scope)throw Error('scope');
   row.token=token;
  }
 };
}
const scope='a'.repeat(64);
const sha=b=>createHash('sha256').update(b).digest('hex');
class Objects {
 constructor(id=scope){
  this.scope=id;this.data=new Map();this.index=new Map();this.hidden=new Set();this.transfers=0;
 }
 async list(){return {reset:true,cursor:'1',added:[...this.index.keys()].filter(k=>!this.hidden.has(k)),removed:[]}}
 async put(key,blob,index){
  if(sha(Buffer.from(await blob.arrayBuffer()))!==key)throw Error('checksum');
  const token=index?sha('opaque:'+key):key,where=index?this.index:this.data;
  if(!where.has(token)){where.set(token,blob);this.transfers++}
  return token;
 }
 async read(token,index){
  const blob=(index?this.index:this.data).get(token);
  if(!blob||this.hidden.has(token))throw Object.assign(Error('未下载'),{waiting:true});
  return blob;
 }
}
module.exports={memory,Objects,draft,picture,templates,scope,sha,filing,photoSource};
