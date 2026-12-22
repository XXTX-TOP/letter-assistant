'use strict';
// No UI or user data. The real WebKit export and ordered media checks run in
// the hosted TextKit photo probe. This test injects faults at both boundaries.
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const makeDocx=require('../src/docx.js');
const {packParts}=makeDocx(require('../src/letter.js'),{extra:[]});

async function checkChunks(){
 const pack=file=>packParts([['word/media/test.png',file]]);
 const raw=Uint8Array.of(23,103,19,70);
 const small=new Blob([raw]);
 small.slice=()=>{throw Error('unnecessary slice')};
 const file=await pack(small);
 const bytes=new Uint8Array(await file.arrayBuffer());
 const view=new DataView(bytes.buffer);
 assert.equal(view.getUint32(14,true),(~makeDocx.crc(raw))>>>0);
 const at=30+view.getUint16(26,true);
 assert.deepEqual(bytes.slice(at,at+raw.length),raw);
 small.arrayBuffer=async()=>new ArrayBuffer(2);
 await assert.rejects(pack(small),{name:'PhotoReadError'});
 const wrap=(imageBlob,slot=0)=>({imageBlob,slot,byteLength:4,type:'image/png'});
 const fallback=readPhoto=>makeDocx(require('../src/letter.js'),{extra:[],readPhoto}).packParts;
 const bytesFor=async(data,read)=>new Uint8Array(await (await fallback(read)([['word/media/test.png',data]])).arrayBuffer());
 const requests=[],read=async index=>{requests.push(index);return raw};
 await bytesFor(wrap(new Blob([raw])),read);
 assert.deepEqual(requests,[],'readable photos should need no IPC');
 const restored=await bytesFor(wrap(small,7),read);
 assert.deepEqual(restored.slice(at,at+raw.length),raw);
 assert.equal(new DataView(restored.buffer).getUint32(14,true),(~makeDocx.crc(raw))>>>0);
 await bytesFor(wrap(new Blob([]),9),read);
 assert.deepEqual(requests,[7,9]);
 await assert.rejects(bytesFor(wrap(small),async()=>raw.slice(1)),/完整读取导出原图/);
 await assert.rejects(bytesFor(wrap(small,-1),read),/索引/);
 await assert.rejects(bytesFor(wrap(small,-1),read),{name:'PhotoReadError'});
 await assert.rejects(bytesFor(wrap(small),async()=>raw.slice(1)),{name:'PhotoReadError'});
 await assert.rejects(bytesFor(wrap(small),async()=>{throw Error('cancelled')}),/cancelled/);
 const chunk=1<<20,large=new Blob([new Uint8Array(chunk+4)]);
 const cuts=[],slice=large.slice.bind(large);
 large.slice=(a,b)=>{cuts.push([a,b]);return slice(a,b)};
 await pack(large);
 assert.deepEqual(cuts,[[0,chunk],[chunk,chunk+4]]);
 large.slice=(a,b)=>{if(a)throw Error('unreadable');return slice(a,b)};
 await assert.rejects(pack(large),{name:'PhotoReadError'});
}

async function checkWorker(){
 let worker;
 const sent=[],url='data:image/png;base64,F2cTRg==';
 const image=new Blob([Uint8Array.of(23,103,19,70)],{type:'image/png'});
 const original={blocks:[{caption:'合成图注',pics:[{url}]}],body:'原文'};
 const context={
  wordOutput:{model:model=>model,record:()=>assert.fail('unexpected file')},
  URL,Blob,DOMException,photoSources:new Map([[url,{source:image}]]),
  documentArtwork:()=>({}),personalFonts:{hasOriginalFang:()=>false},
  $:()=>({}),window:{addEventListener(){}},setTimeout:()=>0,clearTimeout(){},
  Worker:class{
   constructor(){worker=this}
   postMessage(m){sent.push(m)}
   terminate(){this.stopped=true}
  }
 };
 const client=fs.readFileSync(path.join(__dirname,'../src/export-client.js'),'utf8');
 const {exporter,docx}=vm.runInNewContext(client+'\n({exporter:exportThread,docx})',context);
 const reply=(job,message)=>worker.onmessage({target:worker,data:{job,...message}});
 const pic=original.blocks[0].pics[0];
 original.blocks[0].pics.push({url});
 const first=exporter.write(original);
 const start=sent.at(-1);
 const [a,b]=start.model.blocks[0].pics;
 assert.equal(a.url,b.url);
 assert.equal(a.url.imageBlob,image);
 assert.equal(a.url.slot,0);
 assert.equal(a.url.type,'image/png');
 assert.equal(a.url.byteLength,4);
 context.photoSources.clear();
 pic.url='data:image/png;base64,QUJDRA==';
 original.body='已经修改';
 const ask=(job,token,key)=>reply(job,{token,type:'photo',key});
 await ask(start.job-1,1,0);
 assert.equal(sent.length,1);
 await ask(start.job,2,0);
 assert.equal(sent.at(-1).bytes,url,'returned a later edit instead of the original');
 assert.equal(start.model.body,'原文');
 for(const key of [0,'0',1,-1,0.5,'length','__proto__']){
  await ask(start.job,3,key);
  assert.equal(sent.at(-1).error,true,'retried or allowed an invalid source');
 }
 await reply(start.job-1,{file:'stale'});
 await reply(start.job,{file:'verified'});
 assert.equal(await first,'verified');
 assert.equal(sent.filter(task=>task.model).length,1,'retried the entire document');
 pic.url=url;
 context.photoSources.set(url,{source:image});
 const project={project:true,items:[{type:'sheetPage',rows:[{cells:[{paras:[{pics:[{photo:pic}]}]}]}]}]};
 const second=exporter.write(project),sheet=sent.at(-1);
 assert.equal(sheet.model.items[0].rows[0].cells[0].paras[0].pics[0].photo.url.imageBlob,image);
 await ask(sheet.job,4,0);
 assert.equal(sent.at(-1).bytes,url);
 await reply(sheet.job,{file:'sheet'});
 assert.equal(await second,'sheet');
 for(const subsetFonts of [true,false]){
  const rejected=assert.rejects(docx({...original,subsetFonts}),error=>
   error.name==='PhotoReadError'&&error.message.includes('附图')&&!error.message.includes('嵌字')&&!error.message.includes('synthetic.png'));
  await reply(sent.at(-1).job,{error:'synthetic.png',photoError:true});
  await rejected;
 }
 const font=assert.rejects(docx({...original,subsetFonts:true}),/精简嵌字未完成/);
 await reply(sent.at(-1).job,{error:'font'});
 await font;
 const denied=assert.rejects(exporter.write(original),/font/);
 const count=sent.length;
 await reply(sent.at(-1).job,{error:'font'});
 await denied;
 assert.equal(sent.length,count,'unexpected non-image retry');
 const cancel=assert.rejects(exporter.write(original),{name:'AbortError'});
 const late=sent.at(-1);
 exporter.cancel();await cancel;
 assert.ok(worker.stopped);
 await ask(late.job,5,0);
 await reply(late.job,{file:'stale'});
 assert.equal(sent.length,count+1,'late reply restarted cancelled export');
}
(async()=>{
 await checkChunks();
 await checkWorker();
 console.log('PASS bounded photo chunks, CRC, one original retry, cancellation and stale replies');
})().catch(e=>{console.error(e);process.exitCode=1});
