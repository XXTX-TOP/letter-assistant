// Check listener lifetime and single-ticket ownership with a synthetic clock.
// No webview, fixture text, native runner environment or timing evidence.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/stages.js','utf8');
const appkit=fs.readFileSync(__dirname+'/appkit.js','utf8');
const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
new AsyncFunction('hosted','const pairConfig={stages:true,pages:[50,100],samples:20,warmup:2,burst:20};\n'+src+appkit);
assert.doesNotMatch(src,/dispatchEvent|execCommand|setRangeText|\.value\s*=(?!=)|postMessage\(['"]/);
async function synthetic(fault){
 const delivered=[];
 let clock=1,scheduled=null,late=null,closed=0,active=0,flushed=0,condition='';
 const check=(ok,why)=>assert(ok,why);
 function events(){
  let listener=null;
  return {
   addEventListener(name,fn){assert.equal(name,'input');assert.equal(listener,null);active++;listener=fn},
   removeEventListener(name,fn){assert.equal(name,'input');assert.equal(listener,fn);listener=null;active--},
   blur(){},fire(e){listener(e)}
  };
 }
 const input=events(),window=events();
 class Channel{
  constructor(){
   this.port1={close(){closed++}};
   this.port2={postMessage:id=>{late=()=>this.port1.onmessage({data:id})},close(){closed++}};
  }
 }
 function request(fn,target,prompt,event){
  assert.equal(scheduled,null);scheduled=fn;
  delivered.push(event?.target===input);
 }
 function drain(){
  const fn=scheduled;scheduled=null;if(fn)fn();
 }
 const previewSync={request,flush(){flushed++;drain()}};
 const run=vm.runInNewContext(src+';inputStages',{window,queueMicrotask,previewSync,MessageChannel:Channel});
 const fixture=pages=>pages,setup=pages=>({pages}),verify=ctx=>({pagesAfter:ctx.pages});
 const edit=async()=>{
  const e={target:input,isTrusted:true,isComposing:false};
  input.fire(e);
  const fn=()=>{clock++};
  previewSync.request(fn,'body',fault!=='ordinary',e);
  const held=scheduled;
  if(late){late();late=null;assert.equal(held,scheduled,'stale task used the new ticket')}
  if(fault!=='missing')window.fire(e);
  if(fault==='message'&&late){late();late=null}
  await Promise.resolve();
  drain();
  if(fault==='duplicate')held();
  return {inputToDOM:0,inputToFrame:0};
 };
 try{
  const rows=await run({now:()=>clock++,tick:async()=>{},input,check,edit,fixture,setup,verify,
   samples:1,warmup:0,setStage(){},verifyInput(){}});
  assert.equal(rows.length,48);
  assert.equal(rows.filter(x=>x.policy==='product').length,12);
  assert.deepEqual(delivered,Array.from(rows,x=>x.policy==='product'));
  assert.equal(flushed,fault==='ordinary'?0:fault==='message'?24:12);
  assert.equal(rows.filter(row=>row.values[0].forced).length,flushed);
 }catch(e){condition=e.message}
 finally{
  assert.equal(closed,2);assert.equal(active,0);assert.equal(previewSync.request,request);
 }
 if(['missing','duplicate'].includes(fault))assert.match(condition,/stage counts/);
 else assert.equal(condition,'');
}
(async()=>{
 for(const mode of ['nominal','message','ordinary','duplicate','missing'])await synthetic(mode);
 console.log('Input stage listener, stale task, fallback and duplicate-write checks passed (synthetic only)');
})().catch(e=>{console.error(e);process.exitCode=1});
