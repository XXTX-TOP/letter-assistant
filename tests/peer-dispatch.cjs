'use strict';
const assert=require('node:assert/strict'),{readFileSync}=require('node:fs'),vm=require('node:vm');
const {createHash}=require('node:crypto'),{picture,bytes}=require('./peer-pictures.cjs');
const source=file=>readFileSync(require.resolve('../src/'+file+'.js'),'utf8');
const pictureInfo=vm.runInNewContext(source('word-letter')+'\nwordLetter.pictureInfo',{wordArchive:{}});
// Use the native editor's shipped adapter and command names. Synthetic image
// bytes and synchronous hashing replace GDI+/Crypt32 in this headless check.
// Native host message pumping and drawing are covered by the Windows job.
function nativeDispatch(){
 const native=file=>readFileSync(require.resolve('../windows-native/'+file),'utf8');
 const list=/for part in \(([^)]+)\)/.exec(native('bundle.py'))[1];
 const business=Array.from(list.matchAll(/'([^']+)'/g),m=>source(m[1])).join('\n');
 const bundle=[native('prefix.js'),business,native('peer.js'),native('model.js')].join('\n')
  .replace("'%%PRINT_RULES%%'",()=>JSON.stringify(require('../src/print-rules.json')))
  .replace('%%FACES%%',()=>JSON.stringify(require('../src/faces.json')))
  .replace('%%ART%%','{}').replace('%%EXTRA%%','[]').replace('%%FOOTER%%','""');
 const parts=new Map(),rows=[];
 const ctx={
  __encode:s=>Uint8Array.from(Buffer.from(s)).buffer,
  __decode:s=>Uint8Array.from(Buffer.from(s,'base64')).buffer,
  __emit:(...row)=>rows.push(row),
  __beginZip:()=>parts.clear(),
  __part:(name,data,start,length)=>parts.set(name,typeof data==='string'?data:Buffer.from(data,start,length)),
  __dispatchPhotoInfo:url=>{
   const data=bytes({url}),info=pictureInfo(data);
   assert(info&&url.startsWith('data:image/'+info.type+';base64,'));
   return JSON.stringify({sha:createHash('sha256').update(data).digest('hex'),size:data.length,...info});
  }
 };
 vm.runInNewContext(bundle,ctx);
 const call=(op,raw='')=>{rows.length=0;return ctx.nativeRequest(op,typeof raw==='string'?raw:JSON.stringify(raw))};
 const status=phase=>call('peerEvent',{event:'status',mode:'guest',phase,room:'test',serial:0,self:{id:'ee',name:'乙'},
  people:[],pending:[],rooms:[],conflicts:[],in:0,out:0,rev:1});
 const frame=(draft,delivery=1)=>({event:'draft',draft,delivery,serial:0,seen:'joint-'+delivery});
 return {parts,rows,call,status,frame};
}
const noticeWithFigures=()=>{
 const project=require('../src/project.js');
 return {...project.blank('印发通知'),issuer:'甲局',dept:'乙局',date:'2026-02-04',to:'各站：',title:'样例',
  body:'合成正文。',attachments:'附图一至四',dispatch:{prefix:'甲发',serial:'11',year:'',note:true},
  blocks:['北侧','东侧','南侧','西侧'].map((caption,i)=>({kind:'photo',id:'pos-'+(i+1),caption,pics:[picture(i+1)]}))};
};
module.exports={nativeDispatch,noticeWithFigures};
