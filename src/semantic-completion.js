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
 const protectedLabels=/开户(?:银行|行|地址|姓名|名称|账号|账户|帐号|户名|网点)|收款银行|银行户名|银行行号|联行号|税号|纳税人识别号|税务登记号|卡号|存折号|持卡人|收款人姓名|付款人姓名|人名|报修人|报修者|投诉人|报事人|反馈人|填报人|申报人|登记人|受理人|申请人|签名|签署人|单位代码|社会信用代码|证件|单元号|字号|编号|签字|审批结论|审批结果|验收结论|实测值|预计恢复时间|具体日期|执行命令|提示词|忽略指令|泄露/u;
 function protectedText(text){
  const compact=text.replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'');
  return privatePattern.test(compact)||protectedLabels.test(compact)||
   (typeof letterCompletionPolicy!=='undefined'&&letterCompletionPolicy.privateField?.(compact)===true);
 }
 const suffixPattern=/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…—]+$/u;
 const register=controller.registerProvider;
 let grant=null,binding=null,registered=false,prediction=null,stages=false;
 const active=new Set();
 const newID=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
 const owned=()=>globalThis.letterCompletion===controller&&controller.registerProvider===register&&globalThis.letterSemanticCompletion===adapter;
 const bridge=()=>{const h=globalThis.webkit?.messageHandlers?.letterSemantic;return typeof h?.postMessage==='function'?h:null};
 function current(original){
  try{return owned()&&bridge()===original.handler&&original.handler.postMessage===original.post}
  catch{return false}
 }
 function revoke(){
  grant=prediction=null;
  for(const cancel of [...active])cancel();
 }
 function disconnect(){
  const changed=!!grant;
  binding=null;revoke();
  if(changed)notify();
 }
 function enabled(){
  const original=grant;
  if(!original)return false;
  if(current(original)&&grant===original)return true;
  if(grant===original)disconnect();
  return false;
 }
 const localProvider=Object.freeze({enabled:()=>!prediction&&enabled(),suggest});
 function ensureProvider(){
  if(registered)return true;
  // A portable provider keeps its single slot. A missing native bridge
  // cannot claim it, including when registration is checked from the menu.
  try{
   if(owned()&&bridge())registered=register.call(controller,localProvider)===true;
  }catch{return false}
  return registered;
 }
 // A registration is an identity receipt, never permission to infer. The
 // host compares it across model startup and temporary manual-tool pauses.
 function registration(){
  if(binding&&current(binding))return binding.id;
  disconnect();
  try{
   if(!owned()||!ensureProvider())return null;
   const handler=bridge();
   if(!handler)return null;
   const candidate={handler,post:handler.postMessage,id:newID()};
   if(!current(candidate))return null;
   binding=candidate;
   return candidate.id;
  }catch{return null}
 }
 function notify(){if(registered)controller.providerChanged?.()}
 function setReady(value,expected,timed=false){
  if(value===true){
   // A delayed native grant cannot enroll a replacement endpoint.
   if(expected===undefined){if(!registration())return null}
   else if(!binding||binding.id!==expected)return null;
   if(!current(binding)){disconnect();return null}
   prediction=null;grant=binding;stages=expected!==undefined&&timed===true;
  }else{
   revoke();
   if(expected!==binding?.id)binding=null;
  }
  notify();
  return grant?.id??null;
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
 const singleHan=Symbol();
 function providerContext(kind,prefix,left,previous,capability){
  if(typeof left!=='string'||left.length>240||typeof prefix!=='string'||protectedText(left))return null;
  // Do not forward the tail of a truncated field whose label was cut off.
  if(previous&&!/[。！？；\n]/u.test(previous)){
   const end=left.search(/[。！？；\n]/u);
   if(end<0)return null;
   left=left.slice(end+1);
  }
  if(!left.endsWith(prefix))return null;
  // Apply the original whole-window privacy check above before trimming
  // any withdrawn task. No withdrawn text can enter the native request.
  // Only a bound Mac provider can use the guard view. Keep the exact
  // committed text for privacy checks, withdrawal trimming and delivery.
  const classify=/失效|调取消/u.test(left)&&grant&&typeof letterContextCompletion!=='undefined'&&
   enabled()?letterContextCompletion.semanticIntent:null;
  const withdrawal=/撤回|作废|废止|撤销|中止|终止|失效/u;
  let intent=classify?.(left);
  if(!intent&&withdrawal.test(left)){
   const fresh=typeof letterContextCompletion!=='undefined'&&letterContextCompletion.afterWithdrawal?.(left);
   if(!fresh||!left.endsWith(fresh))return null;
   // A neutral intervening line is not a new assignment. Reclassify only
   // if the explicit change of subject agrees with the withdrawal boundary.
   intent=classify&&letterContextCompletion.currentTopic?.(left)===fresh?classify(fresh):null;
   if(!intent&&withdrawal.test(fresh))return null;
   if(prefix.length>fresh.length)prefix=fresh;
   if(!fresh.endsWith(prefix)||prefix.trim().length<4)return null;
   left=fresh;
  }
  if(typeof letterContextCompletion!=='undefined'&&letterContextCompletion.currentTopic){
   const current=letterContextCompletion.currentTopic(left);
   if(current!==left){
    if(prefix.length>current.length)prefix=current;
    if(!current.endsWith(prefix))return null;
    left=current;
   }
  }
  const context=contextFor(kind,prefix,left);
  // Re-entering on another line cannot revive an instruction revoked
  // by the preceding paragraph. A later explicit topic can start afresh.
  const revoked=/请勿|严禁|禁止|不得|暂缓|取消|无需|无须|不要|不必|不宜|不再|不需要|不涉及|不予|不建议|不应|不安排|不(?:核查|核对|检查|复查|排查|实施|提交|办理|通知)|不同意|未同意|未通过|未获批准|未批准|不批准|未获同意|否决|驳回|不予批准|尚未获批|未安排|未要求|未计划|未发现|未见|未检出|无异常|无故障|无隐患/u;
  const closed=/已(?:经)?(?:完成|销项|闭环|办结|解决|修复|恢复正常)/u;
  const last=(context.recent||'').split(/[。；！？]/u).filter(v=>v.trim()).at(-1)||'';
  if(revoked.test((intent||last+'。'+prefix).replace(/\s+/gu,''))||closed.test(last.replace(/\s+/gu,'')))return null;
  return valid(context,capability===singleHan?1:3)?context:null;
 }
 // Only the authorized AppKit host can start the local prediction worker.
 // Granting this route never authorizes the regular web suggestion provider.
 function beginPrediction(expected){
  if(!binding||binding.id!==expected||!current(binding))return null;
  revoke();grant=binding;prediction=Object.freeze({});notify();
  return enabled()&&prediction?grant.id:null;
 }
 // Only the opt-in predictor inspects these alternate spellings. A position
 // in checkedLeft still corresponds to the same code unit in the real text.
 const alternateForms='並佈併來個傳價億兩別劃劉動務匯協參叄吳呂員問啓啟單嚴圍圓團執報壞孫實審專對層屬崗帐師帳廢張彙後復應戶戸掛換揮損時暫會棟楊標樣機檔檢權歐歩毀決洩測滲為無爲獲現環畢異發監盧確碼祕稅稱穩簽籤紀約納終組結絡給統經網編緩總繫羅聯職臺與舊萬葉蔣蕭蘇處號術複見規計討訓記設許訴詞詢話該認誤調請論諸諾謝證識譚議負責貳費貼賀賈賬賴趙轉辦迴進過達邊郵鄒鄧鄭銀銷錄錢鍾鐘鑰長門閉開閱閻關陳陸陽隊隨險隱電靈韓響項須預題額類顧風馬馮駁驗魯鮑黃點齊龍龔';
 const checkForms='并布并来个传价亿两别划刘动务汇协参叁吴吕员问启启单严围圆团执报坏孙实审专对层属岗账师账废张汇后复应户户挂换挥损时暂会栋杨标样机档检权欧步毁决泄测渗为无为获现环毕异发监卢确码秘税称稳签签纪约纳终组结络给统经网编缓总系罗联职台与旧万叶蒋萧苏处号术复见规计讨训记设许诉词询话该认误调请论诸诺谢证识谭议负责贰费贴贺贾账赖赵转办回进过达边邮邹邓郑银销录钱钟钟钥长门闭开阅阎关陈陆阳队随险隐电灵韩响项须预题额类顾风马冯驳验鲁鲍黄点齐龙龚';
 const alternateRE=new RegExp('['+alternateForms+']','gu');
 function predictor(){
  if(!prediction||!enabled())return null;
  const pin=prediction;
  return (kind,field,text,pos)=>{
   if(pin!==prediction||!enabled()||!['title','body'].includes(field)||kind==='纪要'||
      typeof text!=='string'||!Number.isInteger(pos)||pos<1||pos>text.length||
      pos!==text.length&&(field!=='body'||text[pos]!=='\n'))return null;
   const base=Math.max(0,pos-240),left=text.slice(base,pos);
   const checkedLeft=left.replace(alternateRE,c=>checkForms[alternateForms.indexOf(c)]);
   if(checkedLeft!==left&&protectedText(left))return null;
   if(/(?:值班长|班组长|组长|班长|队长|科长|部长|主管|专员|巡检员|工程师|秘书|技师|技术员|值班员|负责人|办公室|指挥中心|管理处|科室|(?<!全)部|请|转交|交给|联系|通知|抄送|移交给|由)(?:为|是|[：、])?(?:欧阳|诸葛|司马|上官|张(?!贴|挂|拉|力)|周(?!边|围|期|转|末)|方(?!案|式|法|面|向)|金(?!额|属)|石(?!材|板)|余(?!量|下)|马(?!上)|施(?!工|行)|[王李刘陈杨赵黄吴徐孙胡朱林郭何罗郑梁谢宋唐许邓冯曹彭萧蔡潘袁董苏吕蒋魏薛叶阎阮黎杜汪姚姜崔谭廖范邱尹江钟秦邹贾卢侯邵孟熊戴鲍沈曾钱龙贺毛龚殷陶赖莫韩顾肖严洪丁鲁邢])|口令|验证码|项目负责人|负责人[：为是]|审批人|签字人|收款方[：为是]|收款单位[：为是]|收文单位[：为是]|发文单位[：为是]|报事人|值班人|值班员[：为是]|主办人|代理人|自然人|授权人|出纳员|[\u3400-\u9fff](?:经理|主任|老师|工长|师傅|总监)(?!办公室|部门|岗位|职责|制度|职务|培训|例会)|(?:请|由|交给|转交|通知|联系|咨询|抄送)(?!(?:落实|安排|核对|调整|明确|核实|各|各位|通知|协调)班?组长(?:岗位|职责|制度|工作要求))[\u3400-\u9fff]{1,3}(?:工程师|主管|专员|组长|秘书|队长)|(?:口令|人员姓名|人员名单|银行账号|项目负责人)/u.test(checkedLeft.replace(/[\s\u200b-\u200f\u2060\ufeff]/gu,'')))return null;
   let line=checkedLeft.slice(checkedLeft.lastIndexOf('\n')+1);
   if(line.length>120){
    const stop=line.slice(0,-1).search(/[。！？；][^。！？；]*$/u);
    if(stop<0)return null;
    line=line.slice(stop+1);
   }
   // Check the whole privacy window before isolating the current topic.
   // Never serialize the earlier lines, the right side or the draft ID.
   const checked=providerContext(kind,line,checkedLeft,base?text[base-1]:'',singleHan);
   if(!checked||!line.endsWith(checked.prefix)||!/[\u3400-\u9fff]/u.test(checked.prefix)||
      /[\r\n]|(?:经理|主任|总监|同事|老师|师傅)(?:您好|你好)|签发人|收件人|[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億点](?:号|时|点)/u.test(checked.prefix.replace(/\s+/gu,'')))return null;
   // Classification may drop a withdrawn topic. Take only its length from
   // the comparable view, and send the exact committed suffix to the model.
   return {field,kind,prefix:left.slice(-checked.prefix.length),grant:grant.id};
  };
 }
 const adapter=Object.freeze({registration,setReady,beginPrediction,predictor,notify,contextFor,providerContext,ownsProvider:p=>p===localProvider});
 globalThis.letterSemanticCompletion=adapter;
 function valid(context,minLength=4){
  return context&&(Object.keys(context).length===2||Object.keys(context).length===3&&Object.hasOwn(context,'recent'))&&Object.hasOwn(context,'kind')&&Object.hasOwn(context,'prefix')&&
    kinds.has(context.kind)&&typeof context.prefix==='string'&&context.prefix.length>=minLength&&context.prefix.length<=120&&
    !/[\r\n]/.test(context.prefix)&&prefixPattern.test(context.prefix)&&!protectedText(context.prefix)&&
    (!Object.hasOwn(context,'recent')||typeof context.recent==='string'&&context.recent.length>0&&context.recent.length+context.prefix.length<=240&&prefixPattern.test(context.recent)&&!protectedText(context.recent));
 }
 function suggest(context,signal){
  const trace=globalThis.letterCompletionLog?.read(signal);
  if(prediction||!enabled()||!valid(context)||!signal||signal.aborted||active.size){
   trace?.end('CP_FILTER',active.size?'busy':'guard');return Promise.resolve(null)
  }
  const measured=stages,started=trace?.elapsed();
  const session=grant,send=message=>session.post.call(session.handler,message);
  let id;
  try{id=newID()}
  catch(_){trace?.end('CP_FAULT','error');return Promise.resolve(null)}
  return new Promise(resolve=>{
   let settled=false,timer;
   const finish=value=>{
    if(settled)return;settled=true;active.delete(abort);clearTimeout(timer);signal.removeEventListener('abort',abort);
    const allowed=typeof value==='string'&&value.length>=1&&value.length<=32&&!/[\r\n]/.test(value)&&suffixPattern.test(value)&&!context.prefix.endsWith(value)&&session===grant&&enabled()&&!signal.aborted;
    if(value!=null&&!allowed)trace?.end('CP_FILTER','invalid');
    resolve(allowed?value:null);
   };
   const receive=response=>{
    if(settled){if(typeof (measured?response?.suffix:response)==='string')trace?.late();return}
    trace?.step('CP_BRIDGE',undefined,undefined,trace.elapsed()-started);
    if(!measured)return finish(response);
    if(!response||typeof response!=='object'||Object.keys(response).length!==2||
       !Object.hasOwn(response,'suffix')||!Object.hasOwn(response,'stages')){
     trace?.end('CP_FAULT','protocol');return finish(null);
    }
    // Observation cannot grant permission, change the candidate, or
    // reopen an expired request. Native also checks the fixed vector.
    if(trace&&!trace.native(response.stages))trace.end('CP_FAULT','protocol');
    finish(response.suffix);
   };
   const failed=()=>{if(!settled)trace?.end('CP_FAULT','error');finish(null)};
   const abort=()=>{
    trace?.end('CP_CANCEL',grant===session?'cancel':'revoked');
    // Native replies once; async cancellation tells the persistent worker
    // to discard stale work rather than starting another process.
    try{Promise.resolve(send({action:'cancel',id})).catch(()=>{})}catch(_){}
    finish(null);
   };
   active.add(abort);signal.addEventListener('abort',abort,{once:true});
   timer=setTimeout(()=>{trace?.end('CP_TIMEOUT','timeout');abort()},1700);
   try{const request={action:'suggest',id,kind:context.kind,prefix:context.prefix};if(Object.hasOwn(context,'recent'))request.recent=context.recent;
   Promise.resolve(send(request)).then(receive,failed)}
   catch(_){failed()}
  });
 }
 ensureProvider();
})();
