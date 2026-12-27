// Optional native Qwen3 provider for the shared inline completion controller.
// No network, document reads, mutation or independent editing handlers here.
(()=>{
 const controller=globalThis.letterCompletion;
 if(!controller||typeof controller.registerProvider!=='function')return;
 const kinds=new Set(["工作联系函","函","协调函","整改函","催办函","回复函","请示","项目请示","报告","工作报告","专题报告","通知","对外通知","公告","通告","会议通知","温馨提示","整改通知书","纪要"]);
 const prefixPattern=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u;
 const privatePattern=/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|帐号|账户|密码|密钥|秘钥|验证码|银行卡|合同编号|金额|单价|联系人|联络人|经办人|收件人|签收人|签发人|地址|邮编|证件号码|户号|设备编号|电表编号|邮箱|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u;
 // A missing local result can be a privacy veto. Check the whole bounded
 // left window before extracting sentences (also for the ordinary editor).
 const protectedLabels=/人名|报修人|报修者|投诉人|报事人|反馈人|填报人|申报人|登记人|受理人|申请人|签名|签署人|单位代码|社会信用代码|证件|单元号|字号|编号|签字|审批结论|验收结论|实测值|预计恢复时间|具体日期|执行命令|提示词|忽略指令|泄露/u;
 function protectedText(text){
  const compact=text.replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'');
  return privatePattern.test(compact)||protectedLabels.test(compact);
 }
 const suffixPattern=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u;
 let grant=null,registered=false;
 const active=new Set();
 const bridge=()=>{const h=globalThis.webkit?.messageHandlers?.letterSemantic;return typeof h?.postMessage==='function'?h:null};
 // Registration is not consent. Pin the endpoint at the host's explicit
 // ready notification, including its method, until revocation or rebinding.
 function enabled(){
  try{return !!grant&&bridge()===grant.handler&&grant.handler.postMessage===grant.post}
  catch{return false} // A detached host must still settle an outstanding reply.
 }
 const localProvider=Object.freeze({enabled,suggest});
 function ensureProvider(){
  if(registered)return true;
  // Portable editors without this native capability must not reserve the
  // single provider slot. A late bridge may acquire it only on explicit
  // readiness; another registered provider is never replaced.
  if(!bridge())return false;
  registered=controller.registerProvider(localProvider)===true;
  return registered;
 }
 function setReady(value){
  const handler=value===true?bridge():null;
  if(!handler||!ensureProvider()||!enabled()){
   grant=null;
   for(const cancel of [...active])cancel();
   if(handler&&registered)grant={handler,post:handler.postMessage};
  }
  if(registered)controller.providerChanged?.();
 }
 function contextFor(kind,prefix,window){
  const basic={kind,prefix};
  if(typeof window!=='string'||window.length>240||typeof prefix!=='string'||!window.endsWith(prefix))return Object.freeze(basic);
  const before=window.slice(0,window.length-prefix.length);
  if(!before.trim())return Object.freeze(basic);
  // Inspect only the bounded committed left window. Previous sentences are
  // never sent to a model; the native bridge projects public signed cues.
  const recent=before.replace(/([。！？；])[\r\n]+/g,'$1').replace(/[\r\n]+/g,'。').split(/(?<=[。！？；])/u).filter(v=>v.trim()).slice(-3).join('').trim();
  return Object.freeze(recent?{kind,prefix,recent}:basic);
 }
 // contextFor is also used for offline diagnostics. Gate its result
 // separately before either a portable provider or the native adapter.
 function providerContext(kind,prefix,left,previous){
  if(typeof left!=='string'||left.length>240||typeof prefix!=='string'||protectedText(left))return null;
  // Do not forward the tail of a truncated field whose label was cut off.
  if(previous&&!/[。！？；\n]/u.test(previous)){
   const end=left.search(/[。！？；\n]/u);
   if(end<0)return null;
   left=left.slice(end+1);
  }
  if(!left.endsWith(prefix))return null;
  const context=contextFor(kind,prefix,left);
  return valid(context,3)?context:null;
 }
 globalThis.letterSemanticCompletion=Object.freeze({setReady,contextFor,providerContext,ownsProvider:p=>p===localProvider});
 function valid(context,minLength=4){
  return context&&(Object.keys(context).length===2||Object.keys(context).length===3&&Object.hasOwn(context,'recent'))&&Object.hasOwn(context,'kind')&&Object.hasOwn(context,'prefix')&&
    kinds.has(context.kind)&&typeof context.prefix==='string'&&context.prefix.length>=minLength&&context.prefix.length<=120&&
    !/[\r\n]/.test(context.prefix)&&prefixPattern.test(context.prefix)&&!protectedText(context.prefix)&&
    (!Object.hasOwn(context,'recent')||typeof context.recent==='string'&&context.recent.length>0&&context.recent.length+context.prefix.length<=240&&prefixPattern.test(context.recent)&&!protectedText(context.recent));
 }
 function suggest(context,signal){
  if(!enabled()||!valid(context)||!signal||signal.aborted||active.size)return Promise.resolve(null);
  const session=grant,send=message=>session.post.call(session.handler,message);
  let id;
  try{id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')}
  catch(_){return Promise.resolve(null)}
  return new Promise(resolve=>{
   let settled=false,timer;
   const finish=value=>{
    if(settled)return;settled=true;active.delete(abort);clearTimeout(timer);signal.removeEventListener('abort',abort);
    resolve(typeof value==='string'&&value.length>=1&&value.length<=32&&!/[\r\n]/.test(value)&&suffixPattern.test(value)&&!context.prefix.endsWith(value)&&session===grant&&enabled()&&!signal.aborted?value:null);
   };
   const abort=()=>{
    // Native replies once; async cancellation tells the persistent worker
    // to discard stale work rather than starting another process.
    try{Promise.resolve(send({action:'cancel',id})).catch(()=>{})}catch(_){}
    finish(null);
   };
   active.add(abort);signal.addEventListener('abort',abort,{once:true});
   timer=setTimeout(abort,1700);
   try{const request={action:'suggest',id,kind:context.kind,prefix:context.prefix};if(Object.hasOwn(context,'recent'))request.recent=context.recent;
   Promise.resolve(send(request)).then(finish,()=>finish(null))}
   catch(_){finish(null)}
  });
 }
 ensureProvider();
})();
