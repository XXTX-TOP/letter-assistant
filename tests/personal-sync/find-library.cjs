'use strict';
const {environment,previous}=require('./restart-host.cjs');
const {draft,sha}=require('./fixtures.cjs');
async function run(){
 const env=environment(),opts={probe:'find-library-probe.js'};
 const a=sha('A'),b=a.slice(0,8)+sha('B').slice(8);
 const p={a,b,draft:draft()};
 let report,closed;
 try{
  Object.assign(p,await env.processRun({...opts,old:true},page=>page.evaluate(x=>recoverLibraries.old(x),p)));
  report=await env.processRun({...opts,session:'local'},page=>page.evaluate(x=>recoverLibraries.current(x),p));
 }finally{closed=env.finish()}
 return {test:'LA-05 / 不提供旧库标识、无原生通道的重开',previous,...closed,...report,realICloud:'未验证'};
}
if(require.main===module)run().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{
 console.error(e.stack);process.exitCode=1;
});
module.exports={run};
