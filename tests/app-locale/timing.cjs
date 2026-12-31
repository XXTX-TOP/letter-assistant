'use strict';
// The fixture uses local synthetic files. Keep paths, locale contents and
// browser errors out of the timing record. Do not reload or extend deadlines.
const {performance}=require('node:perf_hooks');
const ms=t=>Math.round((performance.now()-t)*10)/10;

async function phase(name,operation){
 const start=performance.now();
 let done=false;
 try{
  const result=await operation();
  done=true;
  return result;
 }finally{
  console.log('locale-startup',JSON.stringify({name,ms:ms(start),done}));
 }
}

async function navigate(page,url,name){
 const stages={name,committed:null,domReady:null,loaded:null,done:false};
 const commit=frame=>{if(frame===page.mainFrame())stages.committed=ms(start)};
 const dom=()=>{stages.domReady=ms(start)};
 const load=()=>{stages.loaded=ms(start)};
 const start=performance.now();
 page.on('framenavigated',commit);
 page.on('domcontentloaded',dom);
 page.on('load',load);
 try{
  await page.goto(url);
  stages.done=true;
 }finally{
  page.off('framenavigated',commit);
  page.off('domcontentloaded',dom);
  page.off('load',load);
  console.log('locale-navigation',JSON.stringify({...stages,ms:ms(start)}));
 }
}
module.exports={phase,navigate};
