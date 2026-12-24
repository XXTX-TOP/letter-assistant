// Optional native Qwen3 provider for the shared inline completion controller.
// No network, document reads, mutation or independent editing handlers here.
(()=>{
 const controller=globalThis.letterCompletion;
 if(!controller||typeof controller.registerProvider!=='function')return;
 const kinds=new Set(["工作联系函","函","协调函","整改函","催办函","回复函","请示","项目请示","报告","工作报告","专题报告","通知","对外通知","公告","通告","会议通知","温馨提示","整改通知书"]);
 const prefixPattern=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const privatePattern=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
 const suffixPattern=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u;
 let ready=false;
 const bridge=()=>globalThis.webkit?.messageHandlers?.letterSemantic;
 function setReady(value){
  ready=value===true&&!!bridge();
  controller.providerChanged?.();
 }
 globalThis.letterSemanticCompletion=Object.freeze({setReady});
 function valid(context){
  return context&&Object.keys(context).length===2&&Object.hasOwn(context,'kind')&&Object.hasOwn(context,'prefix')&&
    kinds.has(context.kind)&&typeof context.prefix==='string'&&context.prefix.length>=4&&context.prefix.length<=120&&
    !/[\r\n]/.test(context.prefix)&&prefixPattern.test(context.prefix)&&!privatePattern.test(context.prefix);
 }
 function suggest(context,signal){
  const handler=bridge();
  if(!ready||!handler||!valid(context)||!signal||signal.aborted)return Promise.resolve(null);
  let id;
  try{id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')}
  catch(_){return Promise.resolve(null)}
  return new Promise(resolve=>{
   let settled=false,timer;
   const finish=value=>{
    if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);
    resolve(typeof value==='string'&&value.length>=1&&value.length<=32&&!/[\r\n]/.test(value)&&suffixPattern.test(value)&&!context.prefix.endsWith(value)&&ready&&!signal.aborted?value:null);
   };
   const abort=()=>{
    // Native replies once; async cancellation tells the persistent worker
    // to discard stale work rather than starting another process.
    try{Promise.resolve(handler.postMessage({action:'cancel',id})).catch(()=>{})}catch(_){}
    finish(null);
   };
   signal.addEventListener('abort',abort,{once:true});
   timer=setTimeout(abort,1700);
   try{Promise.resolve(handler.postMessage({action:'suggest',id,kind:context.kind,prefix:context.prefix})).then(finish,()=>finish(null))}
   catch(_){finish(null)}
  });
 }
 controller.registerProvider(Object.freeze({enabled:()=>ready&&!!bridge(),suggest}));
})();
