globalThis.letterPrintRules={"schema":"letter-print/1","unit":"twip","page":{"spring":{"mode":"one","footerMode":"classic","l":1247,"r":1247,"header":720},"august":{"mode":"both","footerMode":"high","l":1247,"r":1247,"header":851},"november":{"mode":"both","footerMode":"standard","l":1417,"r":1531,"header":851}},"letter":{"body":{"font":"仿宋_GB2312","halfPoints":28,"line":520,"firstLine":560},"heading":{"keepNext":true,"keepLines":true,"firstLine":0},"sign":{"line":480,"before":520,"trialBefore":120,"keepLines":true},"maxTrialCount":1},"paragraph":{"widowControl":true,"kinsoku":true,"wordWrap":true,"overflowPunct":false,"topLinePunct":false,"autoSpaceDE":false,"autoSpaceDN":false,"snapToGrid":false},"section":{"docGrid":"default","compatibilityMode":15,"characterSpacingControl":"doNotCompress"},"roles":{"subject":"^主题[：:]","title":"^(?:工作联系函|.*(?:通知书|公告|通知|报告|纪要|请示|温馨提示))$","heading1":"^[一二三四五六七八九十百]+[、.．]","heading2":"^[（(][一二三四五六七八九十百]+[）)]","heading3":"^[0-9]{1,3}[、.．](?![0-9])","heading4":"^[（(][0-9]{1,3}[）)]","date":"^[0-9〇零一二三四五六七八九]{4}年[0-9一二三四五六七八九十]{1,3}月[0-9一二三四五六七八九十廿三]{1,3}日$","attachment":"^附件(?:[0-9一二三四五六七八九十]+)?[：:]","signature":"(?:公司|分公司|管理处|办公室|服务中心|事业部|项目部|工程部)$"}};
// Included in each package's local rules.js. No persistent storage, network,
// font installation, browser font enumeration or document writes.
(function(root,build){
 const api=build();
 if(typeof module!=='undefined')module.exports=api;
 else root.letterFontCheck=api;
})(globalThis,function(){
 'use strict';
 const clean=name=>{
  if(typeof name!=='string'||name.length>100||/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/u.test(name))return '';
  const s=name.trim().replace(/^@/,'');
  return /^[+#]/.test(s)?'':s;
 };
 const normalized=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
 const aliases=new Map();
 // Distinct GB2312 families must not be merged with their modern namesakes.
 for(const names of [['宋体','SimSun'],['新宋体','NSimSun'],['黑体','SimHei'],['微软雅黑','Microsoft YaHei'],
  ['仿宋','FangSong'],['楷体','KaiTi'],['仿宋_GB2312','FangSong_GB2312','FangSong GB2312'],
  ['楷体_GB2312','KaiTi_GB2312','KaiTi GB2312'],['等线','DengXian'],['华文仿宋','STFangsong']]){
  for(const name of names)aliases.set(normalized(name),names[0]);
 }
 const key=name=>aliases.get(normalized(name))||normalized(name);
 function references(){
  const found=new Map();
  let partial=false;
  function use(text,lookup){
   if(typeof text!=='string'){partial=true;return}
   // A run often declares four faces. Only test slots actually relevant to
   // its visible characters, never the entire document's font table.
   if(!text.trim())return;
   const slots=[];
   if(/[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff01-\uff60\u{20000}-\u{323af}]/u.test(text))slots.push('eastAsia');
   if(/[A-Za-z0-9]/.test(text))slots.push('ascii');
   if(/[\u00c0-\u024f\u0370-\u052f]/.test(text))slots.push('hAnsi');
   if(/[\u0590-\u08ff]/.test(text))slots.push('cs');
   if(!slots.length){partial=true;return}
   for(const slot of slots){
    const label=clean(lookup(slot));
    if(!label){partial=true;continue}
    if(found.size>=128){partial=true;return}
    found.set(key(label),label);
   }
  }
  return {use,found,limit(){partial=true},get partial(){return partial}};
 }
 function compare(refs,names,embedded=[]){
  // An incomplete catalog cannot prove that a particular face is missing.
  const complete=Array.isArray(names)&&names.length>0&&names.every(n=>!!clean(n));
  const catalog=new Set(complete?names.map(n=>key(clean(n))):[]);
  const embeds=new Set(embedded.map(clean).filter(Boolean).map(key));
  const result={complete,partial:refs.partial,checked:refs.found.size,unlisted:[],embedded:[],unknown:[]};
  const rows=Array.from(refs.found).sort(([a],[b])=>a<b?-1:a>b?1:0);
  for(const [family,label] of rows){
   if(catalog.has(family))continue;
   if(embeds.has(family))result.embedded.push(label);
   else if(complete)result.unlisted.push(label);
   else result.unknown.push(label);
  }
  return result;
 }
 function describe(engine,result){
  const list=names=>'「'+names.slice(0,4).join('」「')+'」'+(names.length>4?'等 '+names.length+' 种字体':'');
  if(!result)return ['unknown','请先打开文档。'];
  if(!result.checked)return ['unknown','未取得可核对的正文字体名。请在客户端查看实际字形。'];
  const notes=[];
  if(result.unlisted.length)notes.push(engine+' 可用字体列表中未检出'+list(result.unlisted)+'。嵌字或字体替换情况尚未确认，请核对字形和换行。');
  if(result.unknown.length)notes.push('此窗格未取得完整的 '+engine+' 字体列表，无法判断'+list(result.unknown)+'是否可用。');
  if(result.embedded.length)notes.push(list(result.embedded)+'有文档嵌字引用，是否成功加载需查看实际版面。');
  if(!notes.length)notes.push(engine+' 列表中已找到所查的 '+result.checked+' 种字体名。未验证每个字符的字形。');
  if(result.partial)notes.push('仅核对了可识别的部分正文。');
  return [result.unlisted.length?'notice':result.unknown.length||result.embedded.length?'unknown':'checked',notes.join('')];
 }
 // One unobtrusive status in the active pane. Cancel stale work, collapse
 // open/activate events and avoid announcing the same result repeatedly.
 function mount(engine,scan,listen){
  const auto=document.getElementById('fontAuto'),retry=document.getElementById('fontRetry');
  const output=document.getElementById('fontMessage');
  let revision=0,timer=0,hidden=false,closed=false,hooks=null,running=false,queued=false;
  const visible=()=>!closed&&!hidden&&!document.hidden;
  function render(level,message){
   if(output.textContent===message&&output.dataset.level===level)return;
   output.dataset.level=level;
   output.textContent=message;
  }
  function cancel(){
   revision++;
   clearTimeout(timer);queued=false;
  }
  async function start(){
   if(!visible())return;
   if(running){queued=true;return}
   const id=revision,cancelled=()=>id!==revision||!visible();
   running=retry.disabled=true;
   try{
    const result=await scan(cancelled);
    if(!cancelled())render(...describe(engine,result));
   }catch(_){
    if(!cancelled())render('unknown','此窗格暂时无法检查字体，请在 '+engine+' 中核对实际显示。');
   }finally{
    running=retry.disabled=false;
    if(queued&&visible()){queued=false;timer=setTimeout(start,0)}
   }
  }
  function schedule(){
   cancel();
   if(visible()&&auto.checked)timer=setTimeout(start,220);
  }
  function update(){
   cancel();
   if(closed||!auto.checked){hooks?.close();hooks=null;return}
   if(!visible()){hooks?.pause();return}
   if(listen&&!hooks)hooks=listen({change:schedule,hide:()=>{hidden=true;update()},show:()=>{hidden=false;update()}});
   hooks?.resume();schedule();
  }
  retry.disabled=auto.disabled=false;
  auto.checked=true;
  auto.onchange=()=>{
   update();
   render('unknown',auto.checked?'正在核对正文字体…':'自动检查已关闭，可手动复查。');
  };
  retry.onclick=()=>{cancel();start()};
  window.addEventListener('pagehide',()=>{closed=true;update()});
  window.addEventListener('pageshow',()=>{closed=false;hidden=false;update()});
  document.addEventListener('visibilitychange',update);
  render('unknown','正在核对正文字体…');
  update();
 }
 return {references,compare,describe,mount};
});

globalThis.letterVersion="1.6.10";
globalThis.letterBuild="7d1b26e0fa9a";
globalThis.letterRevision="6f4e9f91226f91e4";
