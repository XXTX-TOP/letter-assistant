'use strict';
// A reproducible letter with one lossless two-piece original per caption.
const assert=require('node:assert/strict'),{deflateSync,crc32}=require('node:zlib');
const letter=require('../src/letter.js');
const step=192*1024,w=257,h=256;
const number=n=>{const bytes=Buffer.alloc(4);bytes.writeUInt32BE(n);return bytes};
function chunk(tag,data){
 const content=Buffer.concat([Buffer.from(tag),data]);
 return Buffer.concat([number(data.length),content,number(crc32(content))]);
}
function picture(id){
 const header=Buffer.concat([number(w),number(h),Buffer.from([8,2,0,0,0])]);
 const rgb=Buffer.alloc(h*(w*3+1),id);
 for(let i=0;i<h;i++)rgb[i*(w*3+1)]=0;
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
  chunk('IDAT',deflateSync(rgb,{level:0})),chunk('IEND',Buffer.alloc(0))]);
 assert(png.length>step&&png.length<2*step);
 return {url:'data:image/png;base64,'+png.toString('base64'),w,h};
}
const original=()=>({...letter.defaults(),version:1,level:'普通',embed:true,sync:true,
 org:'合成发文单位',branch:'样例',to:'示例收件方',subject:'合成检查',body:'附件见后',
 blocks:['北侧','东侧','南侧','西侧'].map((caption,i)=>({kind:'photo',caption,
  trade:'',place:'',drawing:'',problem:'',advice:'',pics:[picture(i+1)]}))});
const bytes=p=>Buffer.from(p.url.slice(p.url.indexOf(',')+1),'base64');
module.exports={step,w,h,picture,original,bytes};
