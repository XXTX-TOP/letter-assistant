'use strict';
// One public GET. Node TLS, no sign-in or redirects. Hash streaming HTML without a second file.
const assert=require('node:assert/strict');
const https=require('node:https');
const {createGunzip}=require('node:zlib');
const {createHash}=require('node:crypto');
const {Transform,Writable}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const url='https://xxtx-top.github.io/letter-assistant/editor/';
const expected='65f89d2516a87edc756976c37ec7b56032cca025b5b006183b2a318d890ae966';
const n=28946684;
const timeUTC=new Date().toISOString();
const main=async()=>{
 const response=await new Promise((ok,no)=>{
   const req=https.get(url,{headers:{'Accept-Encoding':'gzip'},signal:AbortSignal.timeout(300000)},ok);
   req.on('error',no);
 });
 const {statusCode:status,headers,socket}=response;
 assert.equal(status,200);
 assert.equal(socket.authorized,true);
 assert.match(headers['content-type'],/^text\/html/i);
 const hash=createHash('sha256');
 const git=createHash('sha1').update('blob '+n+'\0');
 let bytes=0,encodedBytes=0;
 const encoding=headers['content-encoding']||'identity';
 assert.ok(['gzip','identity'].includes(encoding));
 const counter=new Transform({transform(data,enc,cb){
   encodedBytes+=data.length;
   if(encodedBytes>32000000)return cb(new Error('size limit'));
   cb(null,data);
 }});
 const out=new Writable({write(data,enc,cb){
   bytes+=data.length;
   if(bytes>n)return cb(new Error('unexpected HTML length'));
   hash.update(data);git.update(data);cb();
 }});
 await pipeline(response,counter,...(encoding==='gzip'?[createGunzip()]:[]),out);
 assert.ok(response.complete);
 assert.equal(bytes,n);
 const sha256=hash.digest('hex'), gitBlob=git.digest('hex');
 assert.equal(sha256,expected);
 assert.equal(gitBlob,'e18c40b54e960d8a7c27a203487a8c9b0b5f4dcf');
 console.log(JSON.stringify({timeUTC,endUTC:new Date().toISOString(),status,url,encoding,encodedBytes,bytes,
     etag:headers.etag,tlsAuthorized:true,gitBlob,sha256,releaseMatches:true},null,2));
};
main().catch(e=>{console.error(e.message);process.exitCode=1;});
