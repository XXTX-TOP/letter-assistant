// Inline AppKit controls are a view over a single mounted draft field. The
// field and its original listeners still own marks, preview and persistence.
;(()=>{
'use strict';
const bridge=globalThis.webkit?.messageHandlers?.letterFormFields;
if(!bridge||globalThis.letterFormFields)return;
const letter={subject:'函件主题',to:'收文单位',org:'公司名称',branch:'分公司 / 部门',agent:'发文经办人',
 receiver:'收文经办人',numberYear:'编号年份',numberMonth:'编号月份',seq:'流水号',date:'发文日期',
 signDate:'落款日期',stem:'编号前缀',body:'正文',closing:'结语',attachment:'附件名称'};
const block={trade:'专业',place:'图纸点位',drawing:'图纸名称',problem:'问题',advice:'建议',caption:'图片说明'};
const areas={name:'板块名称',range:'楼栋 / 范围',progress:'本期进度'};
const doc={title:'标题',to:'称谓 / 主送',number:'文号',date:'落款日期',issuer:'署名单位',dept:'分公司 / 部门',
 contact:'联系方式',body:'正文',closing:'结语',attachments:'附件名称',venue:'会议地点',clock:'会议时段',host:'主持人',
 recorder:'记录人',attendees:'参会人员',excused:'请假人员',theme:'会议主题',recordCode:'表单文件编号',
 effective:'表单生效时间',tableTitle:'表格标题',afterTable:'表后补充',confirmation:'确认文字',
 scope:'涉及范围',period:'时间安排',masthead:'版头文字'};
const rectificationFields={room:'楼栋与房号',phone:'收件人联系电话',basis:'依据与风险说明',actions:'整改要求',
 reply:'反馈时限',due:'完成时限',review:'资料提交与复查',late:'逾期处理',service:'送达说明',handDate:'手写日期留空线'};
const special={requestTerms:'费用及主要条件',requestDecision:'费用来源与请示事项',requestCenter:'客户服务中心',
 meetDate:'会议日期',jobDate:'统计截止日',topicName:'通知事项'};
const own=(map,key)=>Object.prototype.hasOwnProperty.call(map,key)?map[key]:null;
let enabled=true,active=null,marked=null,tab=false,frame=0,skipClick=false,intent=0;
const post=m=>bridge.postMessage(m);
function blocked(){
 return !enabled||document.hidden||globalThis.letterDocumentCenter?.state().home||marked||pending||previewSync.imePending||wordSession.busy||dispatchHub.active||
  letterGuide.active||filing.printing||globalThis.letterPeers?.summary()||globalThis.letterVault?.busy||
  document.body.matches('.reading,.pdfCapture,.preparingPrint')||
  document.documentElement.matches('.nativeBodySide,.macPaperOnly')||
  $('nativeBodyOpen')?.disabled||$('nativeDocBodyOpen')?.disabled||
  document.querySelector('dialog[open],.tplBox[open]')||
  Array.from(document.querySelectorAll('[aria-modal="true"]')).some(el=>el.getClientRects().length);
}
function writer(kind){
 try{photoDrafts.checkWriter(kind);return true}catch{return false}
}
// These controls write back through a composed docBody. Only the narrative
// parts are eligible. Keep the surrounding names, dates and counters in WebKit.
function narrativePart(el){
 if(el.tagName!=='TEXTAREA'||!$('plainBody')?.hidden)return;
 const {id,dataset:d}=el,kind=projectUI.kind;
 if(kind==='会议通知'&&$('meetParts')?.contains(el)){
  if(id==='meetIntro')return '会议事由';
  const row=/^(agenda|rules)-(0|[1-9]\d{0,2})$/.exec(id);
  if(!row||d.meet!==row[1])return;
  const agenda=d.meet==='agenda';
  if($(agenda?'meetAgenda':'meetRules')?.contains(el))return (agenda?'会议议程 ':'会议要求 ')+(Number(row[2])+1);
 }
 if((kind==='人员分工'||kind==='工作日报')&&$('teamParts')?.contains(el)){
  if(id==='teamSummary')return kind==='人员分工'?'统一反馈要求':'汇总与需协调事项';
  if(/^team-plan[1-7]?\d$/.test(id))return '计划任务';
 }
}
function partCapacity(el){
 const body=$('docBody');
 if(!body?.isConnected||body.form!==el.form||body.richSource||previewSync.composing(body))return 0;
 // compose() trims each part. An empty intro drops its LF; an empty
 // numbered item or team field uses eight underscores, including on delete.
 const n=el.value.trim().length,intro=el.id==='meetIntro';
 const room=projectDocs.schema.body-body.value.length+(intro?(n||-1):(n||8));
 return !intro&&room<8?0:Math.min(room,el.maxLength>0?el.maxLength:projectDocs.schema.body);
}
// Never infer permission from visibility, a placeholder, or a parent label.
// In particular neither imported Word runs nor auxiliary forms qualify.
function describe(el){
 const other=projectUI.active,form=$(other?'docEditor':'entry');
 if(!el?.isConnected||el.form!==form||!form.contains(el)||el.richSource||el.list||
    /password|one-time-code|cc-/i.test(el.autocomplete)||
    !el.matches('textarea,input:not([type]),input[type=text],input[type=date],input[type=radio][name=level]')||
    el.matches(':disabled,[readonly]')||el.closest('dialog,[role=dialog],[hidden],[inert],[aria-hidden=true]')||
    !el.getClientRects().length||previewSync.composing(el))return;
 const {id,dataset:d}=el;
 let key=id,label,anchor=el,part=false;
 let kind=el.type==='radio'?'level':el.type==='date'?'date':el.tagName==='TEXTAREA'?'multiline':'text';
 if(!other){
  if(kind==='level'){
   anchor=el.closest('.priority .seg[role=radiogroup]');
   if(!anchor||!el.checked)return;
   const options=Array.from(anchor.querySelectorAll('input[type=radio][name=level]'));
   if(options.length!==3||options.some(x=>x.form!==form||x.matches(':disabled,[readonly]')||!letterTools.levels.includes(x.value)))return;
   key='level';label='紧急程度';
  }else if(id&&$(id)===el)label=own(letter,id);
  else if(!id&&el.closest('#materials .item')&&/^blocks\.\d+\.\w+$/.test(d.richPath)&&d.richPath.endsWith('.'+d.k)){
   key=d.richPath;label=own(block,d.k);
  }
 }else if(d.doc&&own(doc,d.doc)&&form.querySelector('[data-doc="'+d.doc+'"]')===el){
  key=d.doc;label=doc[key];
 }else if(/^dispatchPhoto\d+$/.test(id)&&$(id)===el&&el.closest('#dispatchPhotos .wfPhoto')&&
    d.richPath==='blocks.'+id.slice('dispatchPhoto'.length)+'.caption'){
  key=d.richPath;label='附图图注';
 }else if(id&&$(id)===el){
  label=own(special,id);
  if(!label&&(label=narrativePart(el))){
   part=true;
   // Row handlers flatten line breaks. Use the single-line host contract
   // so TextKit and the saved value cannot diverge after Enter or paste.
   if(id!=='meetIntro')kind='text';
  }
 }else if(!id&&own(rectificationFields,d.rect)&&form.querySelector('[data-rect="'+d.rect+'"]')===el){
  key='rect.'+d.rect;label=rectificationFields[d.rect];
 }else if(!id&&/^headers\.[012]$/.test(d.richPath)&&el.closest('#columnNames')){
  key=d.richPath;label='表格列名';
 }else if(!id&&/^job\.areas\.\d+\.\w+$/.test(d.richPath)&&d.richPath.endsWith('.'+d.area)&&el.closest('#jobAreas .jobArea')){
  key=d.richPath;label=own(areas,d.area);
 }else if(!id&&/^rows\.\d+\.[12]$/.test(d.richPath)&&el.closest('#gridRows .gridLine')){
  // Column zero owns a three-column Excel paste handler; leave it in WebKit.
  key=d.richPath;label='明细表内容';
 }
 if(!label||el.onpaste&&!key.startsWith('rows.')||(kind==='date')!==['date','signDate','meetDate','jobDate'].includes(key))return;
 const limit=part?partCapacity(el):kind==='date'?10:kind==='level'?2:key==='topicName'?projectDocs.schema.title-2-$('topicEnd').textContent.length:
  el.maxLength>0?Math.min(50000,el.maxLength):key==='attachment'?50000:0;
 if(!Number.isInteger(limit)||limit<=0)return;
 return {el,anchor,form,kind,label,key,limit,other,part};
}
function valid(s,value,start,length){
 const edge=i=>Number.isSafeInteger(i)&&i>=0&&i<=value.length&&!/[\udc00-\udfff]/.test(value.charAt(i));
 return typeof value==='string'&&value.length<=s.limit&&!/[\r\0\ufffc]|[\ud800-\udfff]/u.test(value)&&
  (s.kind==='multiline'||!/[\n\v\f\u0085\u2028\u2029]/.test(value))&&Number.isSafeInteger(length)&&length>=0&&edge(start)&&edge(start+length)&&
  (s.kind!=='date'||!value||letterTools.dateOK(value))&&(s.kind!=='level'||letterTools.levels.includes(value));
}
function geometry(anchor){
 const {x,y,width:w,height:h}=anchor.getBoundingClientRect(),viewport={w:innerWidth,h:innerHeight};
 if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<8||h<8||x+w>innerWidth||y+h>innerHeight||
    (globalThis.visualViewport?.scale??1)!==1)return;
 // Test the visible interior, including sticky bars and clipped scroll panes.
 for(const dx of [4,w/2,w-4])for(const dy of [4,h/2,h-4]){
  const hit=document.elementFromPoint(x+dx,y+dy);
  if(!hit||!anchor.contains(hit))return;
 }
 return {rect:{x,y,w,h},viewport};
}
// Formatted fields keep WebKit's native editing history and mark operations.
// Never call formatUI.collect with a partial document to inspect formatting.
function styled(field){
 if((field.key==='body'||field.part)&&formatUI.bodyStyled(field.other))return true;
 // The notice topic is just the middle of its actual formatted title.
 if(field.key==='topicName'&&formatUI.fieldStyled($('docTitle')))return true;
 return formatUI.fieldStyled(field.el);
}
function current(s){
 if(active!==s||s.identity!==letterIdentity||s.rev!==revision||s.stamp!==projectUI.stamp||
    s.documentKind!==projectUI.kind||blocked())return false;
 const field=describe(s.el);
 return !!field&&!styled(field)&&field.key===s.key&&field.kind===s.kind&&field.limit===s.limit&&field.part===s.part&&field.anchor===s.anchor&&
  field.form===s.form&&previewSync.read(s.el)===s.value;
}
// A writable native control is not necessarily a completion surface.
// The engine owns the vocabulary for each real kind. Do not relabel a
// document or send a secondary field through the semantic body adapter.
function role(s){
 const {key,other,el}=s;
 if(el.inputMode==='numeric'||el.inputMode==='decimal')return;
 if(key==='body'&&s.kind==='multiline'&&el.id===(other?'docBody':'body')&&$(el.id)===el)return 'body';
 if(key===(other?'title':'subject')&&el.id===(other?'docTitle':'subject')&&$(el.id)===el)return 'title';
 if(key==='topicName'&&other&&['对外通知','公告'].includes(s.documentKind))return 'topic';
 if(key==='closing')return 'closing';
 if(s.part||other&&s.documentKind==='整改通知书'&&key==='rect.actions'||
    !other&&/^blocks\.\d+\.(?:problem|advice)$/.test(key))return 'detail';
}
function cleanTitle(el,s){
 return el?.isConnected&&el.form===s.form&&s.form.contains(el)&&!el.richSource&&!el.list&&
  !el.matches(':disabled,[readonly]')&&!el.closest('dialog,[role=dialog],[inert],[aria-hidden=true]')&&
  !previewSync.composing(el)&&!formatUI.fieldStyled(el)&&
  previewSync.read(el)===el.value;
}
function visible(el){
 return !el.hidden&&!el.closest('[hidden],[inert],[aria-hidden=true]')&&el.getClientRects().length>0;
}
function topicTitle(s,title){
 const topic=$('topicName'),kind=s.documentKind;
 if(!['公告','对外通知'].includes(kind)||!title.hidden||title.dataset.doc!=='title'||!cleanTitle(topic,s)||!visible(topic)||
    $('topicEnd')?.textContent!==projectDocs.noticeEnding(kind))return null;
 const full=projectDocs.completeTitle(kind,topic.value);
 return full===title.value?full:null;
}
// Only a current, plain heading may add context. Never export a person's
// details, a numbered address or a payment reference as a topic.
function headingFor(s){
 const el=$(s.other?'docTitle':'subject');
 if(!cleanTitle(el,s)||s.other&&el.dataset.doc!=='title')return '';
 const raw=visible(el)?el.value:s.other?topicTitle(s,el)??'':'';
 if(!/^[\u3400-\u9fff、（）《》 ]{1,180}$/u.test(raw))return '';
 const text=raw.replace(/ /gu,'');
 const inactive=typeof letterContextCompletion!=='undefined'&&letterContextCompletion.withdrawnHeading;
 if(inactive?inactive(text):/撤回|作废|废止|撤销|中止|终止|失效/u.test(text))return '';
 if(/姓名|人名|某|先生|女士|联系[人方]|联络人|报修[人者]|报事人|投诉人|反馈人|填报人|申报人|登记人|受理人|申请人|经办人|签收人|签发人|收件人|签署人|签[字名]|电话|手机|身份|证件|地址|房号|住址|门牌|户号|邮编|邮箱/u.test(text))return '';
 if(/开户|账户|账号|帐号|密码|[密秘]钥|验证码|金额|单价|收款人|付款人|银行|卡号|税号|代码|编号|文号|保密|机密|秘密|[零一二三四五六七八九十百千万亿两壹贰叁肆伍陆柒捌玖拾佰仟萬]+(?:[年月日时分元圆角栋幢号层室]|单元)/u.test(text))return '';
 return raw;
}
function focused(s){
 return (!s.unfocused||s.nativeSeq===s.seq)&&document.activeElement===s.el&&s.el.selectionStart===s.start&&s.el.selectionEnd===s.start;
}
function contextFor(field){
 const s=active;
 // A sheet or split editor may lend its field to the local resolver only
 // during the synchronous acknowledgement of its own committed edit.
 if(!s)return globalThis.letterNativeBody?.contextFor?.(field)??null;
 if(field!==s.el||s.applying||s.held||!focused(s)||activeSaves||photoDrafts.busy||!current(s))return null;
 const purpose=role(s);
 if(!purpose||!writer(s.documentKind))return null;
 const title=purpose==='title'||purpose==='topic';
 if(purpose==='topic'&&(!cleanTitle($('docTitle'),s)||topicTitle(s,$('docTitle'))===null))return null;
 return {title,heading:title||purpose==='closing'?'':headingFor(s),kind:s.other?s.documentKind:'工作联系函'};
}
function closingHint(s,room){
 if(typeof letterCompletionPolicy==='undefined'||s.value.length>120)return null;
 const result=letterCompletionPolicy.resolveInline(s.other?s.documentKind:'工作联系函',s.value);
 if(result?.type==='unique'&&result.source==='dictionary'&&letterCompletionPolicy.validSuffix(result.suffix)&&
    result.suffix.length<=room&&/[。！？]$/u.test(result.suffix))return {suffix:result.suffix};
 return null;
}
// The prefix and ending belong to the template. Retain valid alternatives
// without inventing a primary choice for an unranked ambiguity.
function topicHint(s,hint){
 if(!hint||s.value.trimStart().startsWith('关于'))return null;
 const fits=x=>typeof x==='string'&&x.length<=Math.min(64,s.limit-s.value.length)&&/^[\u3400-\u9fff、（）《》]+$/u.test(x)&&
  !/^关于/u.test(x)&&!/(?:的|通知|公告)$/u.test(s.value+x);
 if(hint.alternatives===undefined)return hint.ranked===undefined&&fits(hint.suffix)?hint:null;
 if(!Array.isArray(hint.alternatives)||hint.alternatives.length<2||hint.alternatives.length>5||
    new Set(hint.alternatives).size!==hint.alternatives.length||
    !hint.alternatives.every(x=>letterCompletionPolicy.validSuffix(x)&&x.length<=s.limit-s.value.length))return null;
 if(hint.ranked!==undefined&&(hint.ranked!==true||!hint.suffix||hint.alternatives[0]!==hint.suffix))return null;
 if(!hint.ranked&&!hint.alternatives.every(x=>x.startsWith(hint.suffix)))return null;
 const choices=hint.alternatives.filter(fits);
 if(!choices.length)return null;
 if(hint.ranked)return choices.length===1?{suffix:choices[0]}:{suffix:choices[0],alternatives:choices,ranked:true};
 return choices.length>=2&&(hint.suffix===''||fits(hint.suffix))?
  {suffix:hint.suffix,alternatives:choices}:null;
}
function hintReceipt(session,seq,action,metrics){
 if(active?.session===session)globalThis.letterCompletionLog?.received(active,seq,action,metrics);
}
function suggest(s,suffix,alternatives,ranked,exploratory,trace,prediction){
 // Suggestions are optional. A refused hint must not reject an accepted edit.
 try{
  const message={op:'suggest',session:s.session,seq:s.seq,start:s.start,suffix};
  if(alternatives)message.alternatives=alternatives;
  if(ranked===true)message.ranked=true;
  if(explore&&exploratory===true&&alternatives&&!suffix)message.previewChoices=true;
  if(prediction)message.prediction=prediction;
  if(trace&&(suffix||alternatives||prediction))globalThis.letterCompletionLog?.offered(s,s.seq,trace,message,alternatives?.length||(suffix?1:0));
  post(message);s.offered=!!(suffix||alternatives||prediction);
 }catch{trace?.end('CP_FAULT','error')}
}
function withdraw(s,notify=true){
 if(!s)return;
 if(s.request){
  const request=s.request;s.request=null;
  clearTimeout(request.timer);
  if(!s.offered)request.trace?.end('CP_CANCEL','cancel');
  request.cancel?.();
 }
 if(notify&&s.offered)suggest(s,'');
}
function queueHint(s,changed,length,atExistingBreak){
 const source=globalThis.letterCompletion,start=s.start,seq=s.seq;
 const purpose=role(s),body=purpose==='body';
 if(!purpose||!source?.nativeOptions||!focused(s))return withdraw(s);
 // Count later paragraphs against the limit without passing them to the resolver.
 const room=s.limit-s.value.length;
 const lineEnd=(body||purpose==='detail')&&s.kind==='multiline'&&atExistingBreak;
 // A lone character isn't enough to turn a closing into a general word field.
 if(!changed||length||!start||room<=0||(start!==s.value.length&&!lineEnd)||
    purpose==='closing'&&s.value.trim().length<2)return withdraw(s);
 withdraw(s,false);
 const predictor=(body||purpose==='title')&&source.nativePredictor?.();
 const fallback=body&&!predictor&&source.nativeFallback?.();
 const trace=globalThis.letterCompletionLog?.begin('form');
 const request=s.request={trace};
 const live=()=>s.request===request&&s.seq===seq&&s.start===start&&role(s)===purpose&&focused(s)&&current(s)&&
  !activeSaves&&!photoDrafts.busy&&writer(s.documentKind)&&!!geometry(s.anchor);
 request.timer=setTimeout(()=>{
  if(active!==s||s.request!==request||seq!==s.seq){trace?.late();return}
  trace?.request();
  const startRoute=trace?.elapsed();
  let hint=null,prediction=null,origin='rule',routed=startRoute,failed=false;
  try{
   if(live()){
    // One extra unit distinguishes a 120-unit line from a truncated one.
    const tail=s.value.slice(Math.max(0,start-121),start),prefix=tail.slice(tail.lastIndexOf('\n')+1);
    trace?.step('CP_CONTEXT',undefined,undefined,trace.elapsed()-startRoute);
    routed=trace?.elapsed();
    if(purpose==='closing')hint=closingHint(s,room);
    if(hint)origin='dictionary';
    if(!hint)hint=source.nativeContinuation?.(s.el,start,room);
    if(hint?.complete){trace?.end('CP_FILTER','complete');return withdraw(s)}
    if(!hint&&prefix&&prefix.length<=120&&(body||purpose==='title'&&prefix===s.value))hint=source.nativeOptions(s.el,prefix,room);
    if(trace&&origin!=='dictionary')origin=source.nativeOrigin?.(hint)||'rule';
    if(purpose==='topic')hint=topicHint(s,hint);
    if(predictor&&live())prediction=predictor(s.el,start);
    if(!hint&&fallback&&live()){
     request.cancel=fallback(s.el,start,room,live,suffix=>{
      // Retiring an existing hint is safe during a save. Only the exact
      // session and request may do so, never a reply from the prior draft.
      if(active!==s||s.request!==request||s.seq!==seq||s.start!==start)return;
      if(suffix===''||live())suggest(s,suffix,undefined,undefined,undefined,trace);
     },trace);
     // AppKit has already retired the previous seq. An empty offer here
     // would discard the new seq before its asynchronous reply arrives.
     if(request.cancel){s.offered=false;return}
    }
   }
  }catch{failed=true;trace?.end('CP_FAULT','error')}
  if(s.request!==request){trace?.late();return}
  if(!prediction)s.request=null;
  if(trace&&!failed){
   const elapsed=trace.elapsed()-routed;
   trace.route(!hint&&prediction?'prediction':origin,elapsed);
   if(hint)trace.step('CP_GENERATE',undefined,hint.alternatives?.length||1,elapsed);
   else if(!prediction)trace.end('CP_FILTER','empty');
  }
  if(active===s&&seq===s.seq&&focused(s)&&(hint||s.offered||prediction))suggest(s,hint?.suffix??'',hint?.alternatives,hint?.ranked,hint?.exploratory,trace,prediction);
  else if(hint||prediction)trace?.late();
 },source.localDelay);
}
function finish(s){
 withdraw(s);
 active=null;
 if(s.dirty)s.el.dispatchEvent(new Event('change',{bubbles:true}));
 // AppKit may already have taken first responder. Preserve the original
 // number formatter on a safe exit, including scrolling out of view.
 if(['seq','numberMonth'].includes(s.key)&&s.identity===letterIdentity&&s.rev===revision&&s.stamp===projectUI.stamp)
  s.el.dispatchEvent(new Event('blur'));
}
// Called only for a rejected host request. Do not blur, format, notify the
// host again or steal focus from the user who stayed in the ordinary field.
function release(session){
 if(!active||active.applying||session!==active.session)return false;
 globalThis.letterLog?.add?.('FORM_RELEASE');
 withdraw(active,false);
 active=null;
 return true;
}
// Optional host notification for a marked-text start or withdrawal that
// AppKit does not mirror as an input. Never end the edit or touch its text.
function cancelHint(session,seq){
 if(!active||active.session!==session||active.seq!==seq)return false;
 if(active.nativeSeq===seq)active.nativeSeq=null;
 withdraw(active);return true;
}
function setEnabled(value){
 if(typeof value!=='boolean'||active||marked||previewSync.imePending||
    previewSync.composing(document.activeElement))return false;
 enabled=value;tab=false;intent++;
 return true;
}
function invalidate(finalize=false){
 const s=active;
 if(!s)return;
 if(finalize===true&&!s.applying&&current(s))finish(s);
 else {withdraw(s);active=null}
 post({op:'invalidate',session:s.session});
}
// Keep one native text control while its page is temporarily off screen.
// The two routes cannot resume one another. No text or undo data is copied.
function park(reason){
 const s=active;
 if(!s||s.held||s.applying||!['text','multiline'].includes(s.kind)||!current(s))return;
 withdraw(s);s.nativeSeq=null;s.held=reason;
 try{post({op:'pause'+reason,session:s.session,seq:s.seq});return s.el}catch{s.held=null}
}
function beginPDF(){park('PDF')}
function endPDF(){
 if(active?.held==='PDF')schedule();
}
function beginCenter(){
 if(!active||activeSaves||photoDrafts.busy||!writer(active.documentKind)||
    !['body','docBody','subject','docTitle'].includes(active.el.id))return;
 return park('Center');
}
function endCenter(previous,settled=false){
 const s=active;
 if(s?.held!=='Center')return false;
 if(!previous||previous!==s.el||document.activeElement!==s.el||activeSaves||photoDrafts.busy||
    !current(s)||!writer(s.documentKind))return invalidate();
 // WebKit can restore its viewport several frames before the window gets
 // focus. Reuse the bounded, trusted focus handshake for fresh fields.
 // Expiry only drops the parked control. It cannot grant input focus.
 if(document.hasFocus?.()===false){
  if(settled)return invalidate();
  const token=intent,start=previous.selectionStart,end=previous.selectionEnd;
  waitForCenterFocus(()=>{
   if(active!==s||s.held!=='Center')return;
   if(intent!==token||start!==previous.selectionStart||end!==previous.selectionEnd)return invalidate();
   endCenter(previous,true);
  },()=>{if(active===s&&s.held==='Center')invalidate()});
  return true;
 }
 const pos=geometry(s.anchor);
 if(!pos)return invalidate();
 s.held=null;s.unfocused=false;s.position=JSON.stringify(pos);
 post({op:'resumeCenter',session:s.session,seq:s.seq,...pos});
 return true;
}
// The web status banner must not occupy a native control's hit area, in
// particular between endPDF() and the next frame. Move only our own status,
// preferring the preview side. A genuine obstruction still fails geometry().
function placeNotice(){
 const flash=$('flash');
 if(!flash?.style)return;
 flash.style.translate='';
 if(!active?.anchor?.isConnected||flash.hidden||document.hidden)return;
 const {x,y,width:w,height:h}=active.anchor.getBoundingClientRect();
 const {x:left,y:top,width,height}=flash.getBoundingClientRect();
 if(!width||!height||!w||!h||left>=x+w||left+width<=x||top>=y+h||top+height<=y)return;
 const gap=10;
 if(x+w+width+2*gap<=innerWidth)flash.style.translate=Math.ceil(x+w+gap-left)+'px 0px';
 else if(y>=height+2*gap)flash.style.translate='0px '+Math.floor(y-gap-height-top)+'px';
 else if(x>=width+2*gap)flash.style.translate=Math.floor(x-gap-width-left)+'px 0px';
 else if(y+h+height+2*gap<=innerHeight)flash.style.translate='0px '+Math.ceil(y+h+gap-top)+'px';
}
function refresh(){
 frame=0;
 const s=active;
 if(!s)return;
 if(s.held==='Center'||(s.held==='PDF'&&(filing.printing||document.body.matches('.pdfCapture,.preparingPrint'))))return;
 const pos=current(s)&&geometry(s.anchor);
 if(s.held==='PDF'){
  if(!pos||!writer(s.documentKind))return invalidate();
  s.held=null;s.position=JSON.stringify(pos);
  post({op:'resumePDF',session:s.session,seq:s.seq,...pos});
  return;
 }
 if(!pos)return invalidate(true);
 const key=JSON.stringify(pos);
 if(key!==s.position){s.position=key;post({op:'move',session:s.session,...pos})}
}
function schedule(){
 if(active&&!frame)frame=requestAnimationFrame(refresh);
}
// A click can land in a body field whose last lines are below the editor
// pane. Expose only that field, then repeat the full native hit test. A
// clipped, oversized or covered control keeps the ordinary web editor.
function revealClick(el,event){
 if(!Number.isFinite(event?.clientX)||!Number.isFinite(event.clientY)||el!==document.activeElement||
    !['body','docBody','subject','docTitle'].includes(el.id)||
    (globalThis.visualViewport?.scale??1)!==1||document.elementFromPoint(event.clientX,event.clientY)!==el)return;
 const pane=el.closest('section.editor');
 if(!pane||pane.scrollHeight<=pane.clientHeight)return;
 const box=el.getBoundingClientRect(),area=pane.getBoundingClientRect();
 if(box.height>pane.clientHeight||box.x<area.left||box.x+box.width>area.right||
    (box.top>=area.top&&box.bottom<=area.bottom)||event.clientY<area.top||event.clientY>=area.bottom)return;
 const a=el.selectionStart,b=el.selectionEnd;
 el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
 if(el!==document.activeElement||a!==el.selectionStart||b!==el.selectionEnd||
    blocked()||activeSaves||photoDrafts.busy||previewSync.composing(el))return;
 return geometry(el);
}
function open(el,event){
 if(blocked()||activeSaves||photoDrafts.busy)return false;
 const field=describe(el);
 if(!field||styled(field))return false;
 const {anchor,kind,label,limit}=field,documentKind=projectUI.kind;
 const pos=geometry(anchor)||(event&&anchor===el&&writer(documentKind)&&revealClick(el,event));
 if(!pos||!writer(documentKind))return false;
 if(active?.anchor===anchor&&current(active)){active.unfocused=false;return true}
 invalidate(true);
 const value=el.value,text=kind==='text'||kind==='multiline';
 const start=text?el.selectionStart:0,length=text?el.selectionEnd-start:0;
 if(text&&!Number.isSafeInteger(el.selectionEnd)||!valid(field,value,start,length)||previewSync.read(el)!==value)return false;
 const session=crypto.randomUUID();
 active={...field,session,documentKind,seq:0,value,start,identity:letterIdentity,rev:revision,
  stamp:projectUI.stamp,position:JSON.stringify(pos),dirty:false,applying:false};
 try{globalThis.letterCompletion?.clear()}catch{}
 const target=role(active),scope=target==='body'||target==='title'?{predictionField:target}:{};
 const log=globalThis.letterLog?.operation?.('MAC_FORM','form','host');
 try{
  post({op:'open',session,kind,label,value,limit,start,length,...scope,...pos});
  // This bridge is one-way. Submission does not attest a rendered control.
  log?.ok('requested');return true;
 }catch{log?.fail();active=null;return false}
}
// Only an explicit transition from the center can wait for window focus.
// WebKit can show a frame before AppKit has restored its first responder.
// The timer only discards an abandoned handoff. It never opens a control.
let cancelCenterFocus;
function waitForCenterFocus(resume,discard){
 cancelCenterFocus?.();
 const now=()=>globalThis.performance?.now?.()??Date.now();
 const until=now()+1000;
 const clear=()=>{
  clearTimeout(timer);
  globalThis.removeEventListener('focus',focused);
  cancelCenterFocus=null;
 };
 const cancel=()=>{
  if(cancelCenterFocus!==cancel)return;
  clear();discard?.();
 };
 const focused=e=>{
  if(!e.isTrusted||cancelCenterFocus!==cancel)return;
  clear();
  if(now()<=until)queueMicrotask(resume);
  else discard?.();
 };
 const timer=setTimeout(cancel,1000);
 cancelCenterFocus=cancel;
 globalThis.addEventListener('focus',focused);
}
function enterFromCenter(el){
 cancelCenterFocus?.();
 const state=globalThis.letterDocumentCenter?.state();
 if(!state?.loaded||!state.active||state.home||active||!el||el!==document.activeElement||
    document.hidden||marked||previewSync.imePending)return false;
 const title=projectUI.active?'docTitle':'subject',body=projectUI.active?'docBody':'body';
 if(el!==$(title)&&el!==$(body)||el.inputMode==='numeric'||el.inputMode==='decimal')return false;
 const token=intent,identity=letterIdentity,rev=revision,stamp=projectUI.stamp;
 const start=el.selectionStart,end=el.selectionEnd,value=el.value;
 const resume=()=>{
  if(token===intent&&identity===letterIdentity&&rev===revision&&stamp===projectUI.stamp&&
     start===el.selectionStart&&end===el.selectionEnd&&value===el.value&&
     document.hasFocus?.()===true&&el===document.activeElement)enterFromCenter(el);
 };
 if(document.hasFocus?.()!==true){
  if(typeof globalThis.removeEventListener==='function')waitForCenterFocus(resume);
  return false;
 }
 if(globalThis.letterVault?.deferStartup?.(resume))return false;
 return open(el);
}
function navigate(s,direction){
 // The next editable field may belong to WebKit (calendar, number,
 // datalist, rich text, paste-aware grid). Navigate first, offer the
 // AppKit editor only if that exact target can be safely mounted.
 const fields=Array.from(s.form.elements);
 const index=fields.indexOf(s.el);
 if(index<0||fields.length<2)return;
 for(let i=1;i<fields.length;i++){
  const target=fields[(index+direction*i+fields.length)%fields.length];
  if(target.tabIndex<0||target.form!==s.form||!s.form.contains(target)||
     !['INPUT','TEXTAREA','SELECT'].includes(target.tagName)||target.matches(':disabled,[readonly]')||
     ['file','submit','button','hidden','reset','image'].includes(target.type)||
     target.type==='radio'&&!target.checked||target.closest('dialog,[role=dialog]')||!visible(target))continue;
  target.focus({preventScroll:true});
  if(document.activeElement!==target)continue;
  target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
  if(document.activeElement===target)open(target);
  return;
 }
}
function apply(message){
 const s=active;
 if(!s||s.applying||s.held||message?.session!==s.session||message.seq!==s.seq+1)return false;
 const log=globalThis.letterLog?.operation?.('MAC_WRITE','form','verify');
 try{
  const result=applyValue(s,message,log);
  if(!result)log?.cancel('changed');
  else if(message.action==='cancel')log?.cancel();else log?.ok();
  return result;
 }catch(e){log?.fail();throw e}
}
function applyValue(s,message,log){
 const {value,start,length,action}=message;
 if(!['change','cancel','done','next','previous'].includes(action)||!valid(s,value,start,length)||
    action==='cancel'&&value!==s.value){log?.fail('invalid');return false}
 if(!current(s)){invalidate();return false}
 const text=s.kind==='text'||s.kind==='multiline',changed=value!==s.value;
 // A caret parked inside a bulk multiline replacement is not a line-end
 // edit. Check for an existing LF at the same offset from the end, without
 // slicing or comparing the rest of the draft.
 const atExistingBreak=value[start]==='\n'&&s.value[s.value.length-(value.length-start)]==='\n';
 s.applying=true;
 log?.at('write');
 try{
  if(changed){
   // marks-ui captures the original selection here, before the replacement.
   if(text&&!s.el.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true})))return false;
   if(!current(s)){invalidate();return false}
   if(s.kind==='level'){
    const option=Array.from(s.anchor.querySelectorAll('input[type=radio][name=level]')).find(x=>x.value===value);
    if(!option)return false;
    option.checked=true;s.el=option;
   }else s.el.value=value;
  }
  if(text&&(changed||s.el.selectionStart!==start||s.el.selectionEnd!==start+length))s.el.setSelectionRange(start,start+length);
  if(changed){
   const prior=s.value,event=new Event('input',{bubbles:true});
   const tail=message.confirmedTail===true&&message.nativeFocused===true&&action==='change'&&
    s.kind==='multiline'&&(s.el.id==='body'||s.el.id==='docBody')&&!length&&start===value.length&&
    value.length>prior.length&&value.length-prior.length<=2&&
    !/[\r\n]/.test(value.slice(prior.length))&&value.startsWith(prior);
   s.dirty=true;s.value=value;
   if(tail)s.commitEvent=event;
   try{s.el.dispatchEvent(event)}finally{if(tail)s.commitEvent=null}
   if(s.other){
    // Trimming a structured row or a topic can leave the composition unchanged.
    if(!(s.part||s.key==='topicName')||projectUI.stamp!==s.stamp)s.stamp++;
   }else s.rev++;
   if(!current(s)){invalidate();return false}
  }
  s.seq=message.seq;s.start=start;
  // Moving into NSTextView blurs WebKit. Only the host's acknowledgement
  // for this edit can bridge that blur. Later cancellation revokes it.
  if(typeof message.nativeFocused==='boolean')s.unfocused=true;
  s.nativeSeq=changed&&text&&action==='change'&&message.nativeFocused===true?s.seq:null;
  if(action==='change'){
   schedule();
   try{queueHint(s,changed,length,atExistingBreak)}catch{}
   return true;
  }
  finish(s);
  if((action==='next'||action==='previous')&&s.identity===letterIdentity&&s.documentKind===projectUI.kind&&!blocked())
   navigate(s,action==='next'?1:-1);
  return true;
 }finally{s.applying=false}
}
// Use the browser's first click hit-test and its UTF-16 caret, never a focus
// listener on startup or an input event. An in-progress IME stays in WebKit.
document.addEventListener('compositionstart',e=>{intent++;marked=e.target;invalidate()},true);
document.addEventListener('compositionend',()=>{marked=null},true);
function loseFocus(){
 cancelCenterFocus?.();
 intent++;
 if(active){active.unfocused=true;active.nativeSeq=null;withdraw(active)}
}
document.addEventListener('focusout',e=>{
 if(!active)intent++;
 if(marked===e.target)marked=null;
 if(active?.el===e.target)loseFocus();
},true);
globalThis.addEventListener('blur',loseFocus);
document.addEventListener('blur',e=>{
 if(active?.el===e.target&&['seq','numberMonth'].includes(active.key)&&current(active))e.stopImmediatePropagation();
},true);
document.addEventListener('focusin',e=>{
 if(active&&active.el!==e.target)invalidate(true);
 if(active?.el===e.target)active.unfocused=false;
 if(tab){
  tab=false;
  const token=++intent;
  queueMicrotask(()=>{if(token===intent&&document.activeElement===e.target)open(e.target)});
 }
},true);
document.addEventListener('keydown',e=>{intent++;tab=enabled&&e.isTrusted&&e.key==='Tab'&&!e.isComposing&&!marked&&!e.defaultPrevented&&!e.altKey&&!e.ctrlKey&&!e.metaKey},true);
document.addEventListener('keyup',()=>{tab=false},true);
document.addEventListener('pointerdown',()=>{intent++;tab=false;skipClick=!!marked||previewSync.imePending},true);
document.addEventListener('click',e=>{
 if(skipClick||!e.isTrusted||e.defaultPrevented||e.button!==0||e.detail>1||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
 const el=e.target;
 if(el.tagName!=='INPUT'&&el.tagName!=='TEXTAREA')return;
 if(el.type==='radio'){
  // Allow the original radio click/input to finish before recording revision.
  const identity=letterIdentity,token=++intent;
  setTimeout(()=>{if(token===intent&&identity===letterIdentity&&el.checked&&!active)open(el)},0);
 }else if(e.detail===1&&open(el,e)&&el.type==='date')e.preventDefault();
});
for(const type of ['beforeinput','input','change'])document.addEventListener(type,e=>{
 if(active&&!active.applying&&active.form===e.target.form)invalidate();
},true);
for(const type of ['resize','scroll']) {
 globalThis.addEventListener(type,schedule,true);
 globalThis.visualViewport?.addEventListener(type,schedule);
}
globalThis.addEventListener('storage',()=>{if(active&&!writer(active.documentKind))invalidate()});
globalThis.addEventListener('pagehide',invalidate);
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){cancelCenterFocus?.();withdraw(active)}
 schedule();
});
document.addEventListener('selectionchange',()=>{
 const s=active;
 if(s?.request&&!s.applying&&(s.el.selectionStart!==s.start||s.el.selectionEnd!==s.start))withdraw(s);
});
document.addEventListener('keydown',e=>{
 if(active?.request&&e.key==='Escape'&&e.target===active.el)withdraw(active);
},true);
new MutationObserver(schedule).observe(document.body,{subtree:true,childList:true,attributes:true,
 attributeFilter:['class','style','hidden','open','disabled','readonly','inert','aria-hidden','aria-modal','type']});
// This switch belongs to the current window, independently of the optional
// dictionary-learning preference. It never enables a model or saves text.
let explore=globalThis.letterPersonal?.enabled('explore')??false;
function applyExplore(value){
 if(typeof value!=='boolean'||!globalThis.letterPersonal)return;
 explore=value;
 const input=document.getElementById('letterExploreToggle');
 if(input)input.checked=value;
 if(active)withdraw(active);
 globalThis.letterCompletion?.clear();
}
function mountSuggestionPreferences(dialog){
 if(!dialog||dialog.querySelector('#letterExploreToggle'))return;
 const label=document.createElement('label'),toggle=document.createElement('input');
 toggle.type='checkbox';toggle.id='letterExploreToggle';toggle.checked=explore;
 const caption=document.createTextNode('');
 label.append(toggle,caption);
 const help=document.createElement('p');help.id='letterExploreHelp';
 function labels(){
  const text=(key,raw)=>globalThis.letterAppLocale?.text?.('learn.'+key,raw)||raw;
  caption.data=' '+text('extend','主动续写更多词句（实验）');
  const scope=globalThis.letterPersonal?text('preview','此体验版会记住选择。'):text('session','仅本窗口生效。');
  help.textContent=scope+(/[.!?]$/.test(scope)?' ':'')+text('hint','原生标题和正文会在常规候选不足时，从本地词库补充建议。拼音选字时不打扰，确认采纳才会写入。');
 }
 labels();
 document.addEventListener('la-locale-change',labels);
 toggle.setAttribute('aria-describedby',help.id);
 toggle.addEventListener('change',()=>{
  if(globalThis.letterPersonal){
   if(!globalThis.letterPersonal.apply('explore',toggle.checked))toggle.checked=explore;
   return;
  }
  explore=toggle.checked;
  withdraw(active);
  globalThis.letterCompletion?.clear();
 });
 dialog.append(label,help);
}
const experimentEnabled=()=>explore;
// Allow a preview scheduling hint without making synthetic events trusted.
const confirmedTail=e=>!!e&&active?.applying===true&&active.commitEvent===e&&
 active.el===e.target&&active.el.value===active.value;
const owns=el=>active?active.el===el:!!globalThis.letterNativeBody?.contextFor?.(el);
Object.defineProperty(globalThis,'letterFormFields',{value:Object.freeze({apply,release,cancelHint,hintReceipt,setEnabled,contextFor,owns,beginPDF,endPDF,beginCenter,endCenter,placeNotice,enterFromCenter,
 confirmedTail,experimentEnabled,mountSuggestionPreferences,...(globalThis.letterPersonal?{applyExplore}:{})})});
})();
