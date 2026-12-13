const $=id=>document.getElementById(id);
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const defaults=()=>({mode:'both',footerMode:'standard',subject:'',to:'鑫远集团长沙项目开发管理中心',seq:'',date:today(),body:'',closing:'',attachment:'',org:'深圳市北方物业管理有限公司',branch:'湖南分公司',stem:'BFWY/HN',agent:'',receiver:'',salute:'auto',signDate:today()});
const ids=Object.keys(defaults()),KEY='bfwy.letter.draft.1';
let blocks=[],scale=0,flashTimeout,renderTimer,storeTimer,revision=0,pending=0;
const clean=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/\r\n?/g,'\n');
const one=s=>clean(s).replace(/[\t\n]+/g,' ').trim();
const stripSubject=s=>one(s).replace(/^主题\s*[:：]\s*/,'');
const stripTo=s=>one(s).replace(/^致\s*[:：]\s*/,'').replace(/[：:]\s*$/,'').trim();
const lines=s=>clean(s).split('\n').map(p=>p.trim()).filter(Boolean);
const symbols={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'};
const esc=s=>clean(s).replace(/[&<>"']/g,c=>symbols[c]);
function notify(s){$('flash').textContent=s;$('flash').hidden=false;clearTimeout(flashTimeout);flashTimeout=setTimeout(()=>$('flash').hidden=true,4300)}
function getDraft(){
 const d={version:1,embed:$('embed').checked,level:document.querySelector('[name=level]:checked').value,sync:$('sync').checked,blocks};
 for(const k of ids)d[k]=$(k).value;
 return d;
}
function model(){
 const d=getDraft(),two=d.mode==='both';
 const [y,m,day]=(d.date||today()).split('-'),[yy,mm,dd]=((d.sync?d.date:d.signDate)||d.date||today()).split('-');
 const prefix=one(d.stem).replace(/-+$/,'')+'-'+y+'-'+m+'-';
 const no=prefix+(d.seq?d.seq.padStart(3,'0'):'___');
 const to=stripTo(d.to),subject=stripSubject(d.subject);
 const greeting=(d.salute==='zhi'||(d.salute==='auto'&&!two))?'致：'+to:to+'：';
 const issuer=[one(d.org),one(d.branch)].filter(Boolean);
 const rows=[['发文部门',issuer.join('\n'),'经办人',one(d.agent),'签发','']];
 if(two)rows.push(['收文部门',to,'经办人',one(d.receiver),'签收','']);
 const body=lines(d.body);
 const closing=one(d.closing);
 const attachments=lines(d.attachment).map((s,i,a)=>(i===0?'附件：':'')+(a.length>1?(i+1)+'、':'')+s.replace(/^附件[：:]\s*/,'').replace(a.length>1?/^\d+[、.．]\s*/:/^$/,''));
 const sign=[...issuer,yy+'年'+Number(mm)+'月'+Number(dd)+'日'];
 // All lines use the company name's horizontal center, even for single-digit months.
 const signWidth=Math.min(31,Math.max(10,Array.from(issuer[0]||'').length)+0.25);
 const geo=two?{w:11906,h:16838,l:1247,r:1247,t:851,b:850}:{w:11900,h:16840,l:1247,r:1247,t:851,b:816};
 geo.width=geo.w-geo.l-geo.r;
 geo.footer=({standard:510,high:992,classic:799})[d.footerMode]||510;
 geo.b=d.footerMode==='classic'?816:709;
 geo.safeBottom=Math.max(geo.b,geo.footer+535);
 return {...d,subject,two,geo,to,prefix,no,greeting,rows,body,closing:body[body.length-1]===closing?'':closing,attachments,sign,signWidth,stamp:y+'.'+Number(m)+'.'+Number(day)};
}
const col=[1199,3196,990,1278,993,1700],levels=['加急','紧急','普通'];
const isHeading=s=>/^[一二三四五六七八九十百]+[、.．]/.test(s)&&s.length<=42;
const imageFit=(pic,W,H)=>{const ratio=Math.min(W/pic.w,H/pic.h);return [pic.w*ratio,pic.h*ratio]};
function picDimensions(b,pic,geo){
 const pair=b.pics.length===2,cell=b.kind==='point';
 return imageFit(pic,((geo.width/20-(cell?16:0))-(pair?6:0))/(pair?2:1),cell?188:(pair?244:345));
}
function head(m){
 const boxes=levels.map(l=>'<i>'+(m.level===l?'☑':'□')+'</i>'+l).join(' ');
 return `<div class="headrule"><img alt="北方物业" src="${logo}"></div><div class="lettername">工作联系函</div>
 <div class="code"><span>文件编号:<span class="n">${esc(m.no)}</span></span><span>紧急程度：${boxes}</span><span>发文时间${m.stamp}</span></div>
 <table class="offices"><colgroup>${col.map(n=>'<col style="width:'+n/93.56+'%">').join('')}</colgroup>${m.rows.map(row=>'<tr>'+row.map(s=>'<td>'+esc(s).replace(/\n/g,'<br>')+'</td>').join('')+'</tr>').join('')}</table>
 <div class="subject">主题：${esc(m.subject)||'<span class="dim">关于……的函</span>'}</div><div>${esc(m.greeting)}</div>`;
}
function previewBlock(b,geo){
 const pics=b.pics.map(pic=>{const [w,h]=picDimensions(b,pic,geo);return `<img alt="插图" src="${pic.url}" style="width:${w}pt;height:${h}pt">`}).join('');
 const row=pics?'<div class="pics">'+pics+'</div>':'';
 if(b.kind==='photo')return `<div class="picblock">${row}<div class="caption">${esc(b.caption)}</div></div>`;
 return `<div class="picblock"><table class="issue"><tr><td style="width:19%">专业：</td><td colspan="3">${esc(b.trade)}</td></tr>
 <tr><td>图纸名称：</td><td style="width:31%">${esc(b.drawing)}</td><td>图纸点位</td><td>${esc(b.place)}</td></tr>
 ${pics?'<tr><td colspan="4">'+row+'</td></tr>':''}
 <tr><td colspan="4" class="desc">问题：${esc(b.problem)}</td></tr><tr><td colspan="4" class="desc">建议：${esc(b.advice)}</td></tr></table></div>`;
}
function render(target){
 const desk=$('desk'),oldY=desk.scrollTop,oldX=desk.scrollLeft;
 const m=model(),g=m.geo,px=1/15,room=(g.h-g.t-g.safeBottom)*px-.5,measure=$('measure');
 $('prefix').textContent=m.prefix;$('receive').hidden=!m.two;$('ownDate').hidden=m.sync;
 $('signDate').required=!m.sync;$('signDate').disabled=m.sync;
 if(m.sync)$('signDate').value=m.date;
 $('count').textContent=Array.from(m.body.join('').replace(/\s/g,'')).length+' 字';
 $('itemcount').textContent=blocks.length?blocks.length+' 组':m.attachments.length?m.attachments.length+' 项':'选填';
 measure.style.width=g.width*px+'px';
 const pp=[[]];let used=0;
 function size(s){measure.innerHTML=s;return measure.getBoundingClientRect().height}
 function next(){if(used){pp.push([]);used=0}}
 function put(s,h=size(s)){
  if(used+h>room)next();
  pp[pp.length-1].push(s);used+=h;
 }
 function para(s,reserve=0,offset=-1){
  let first=true;
  const isH=isHeading(s),chars=Array.from(s);
  const wrap=n=>'<div '+(offset>=0?'data-offset="'+offset+'" ':'')+'class="para'+(!first||isH?' head':'')+'">'+esc(chars.slice(0,n).join(''))+'</div>';
  while(chars.length){
   const chunk=wrap(Math.min(1200,chars.length)),h=size(chunk);
   if(h+used+reserve<=room&&chars.length<=1200){put(chunk,h);return}
   if(isH||(h+reserve<=room&&h<=74&&chars.length<=1200)){next();put(chunk,h);return}
   if(room-used<70){next();continue}
   let a=0,b=Math.min(chars.length,1200);
   while(a<b){const n=Math.ceil((a+b)/2);if(size(wrap(n))<=room-used)a=n;else b=n-1}
   if(a===chars.length&&reserve){if(h+reserve<=room&&h<180){next();continue}a=Math.max(0,a-32)}
   if(a>0&&a<chars.length){
    let lo=0,hi=a,h0=size(wrap(a));
    while(lo<hi){const mid=(lo+hi)>>1;if(size(wrap(mid))>=h0)hi=mid;else lo=mid+1}
    if(chars.length-a<19&&lo>1)a=lo-1;
    while(a>1&&/[，。！？）】、；：”》]/.test(chars[a]))a--;
   }
   if(a===0){next();continue}
   put(wrap(a));if(offset>=0)offset+=chars.slice(0,a).join("").length;chars.splice(0,a);first=false;next();
  }
 }
 put(head(m));
 const sig='<div class="sign" style="width:'+m.signWidth+'em">'+m.sign.map(t=>'<div class="sigline"><span>'+esc(t)+'</span></div>').join('')+'</div>';
 const tail=[m.closing,...m.attachments].filter(Boolean);
 const end=tail.map(t=>'<div class="para">'+esc(t)+'</div>').join('')+sig;
 if(!m.body.length)put('<div class="para dim" data-offset="0">在左侧填写正文，内容将在这里自动排版。</div>');
 const endSize=size(end);
 let searchAt=0;const source=$('body').value;
 m.body.forEach((s,i)=>{
  const offset=source.indexOf(s,searchAt);searchAt=offset+s.length;
  para(s,isHeading(s)?36:i===m.body.length-1&&!blocks.length&&endSize<room*.65?endSize:0,offset);
 });
 for(const b of blocks){
  const html=previewBlock(b,g);
  if(size(html)<=room)put(html);
  else if(b.kind==='point'){
   put(previewBlock({...b,problem:'',advice:''},g).replace(/<tr><td colspan="4" class="desc">.*/s,'</table></div>'));
   para('问题：'+b.problem);para('建议：'+b.advice)
  }else{put(previewBlock({...b,caption:''},g));para(b.caption)}
 }
 if(endSize<room*.65)put(end,endSize);
 else{tail.forEach((s,i)=>para(s,i===tail.length-1?size(sig):0));put(sig)}
 measure.replaceChildren();
 $('sheets').innerHTML=pp.map((parts,i)=>`<div class="frame"><article class="paper" style="width:${g.w*px}px;height:${g.h*px}px;padding:${g.t*px}px ${g.r*px}px ${g.b*px}px ${g.l*px}px">${parts.join('')}<div class="pagenum ${m.footerMode}" style="bottom:${g.footer/20+13.1}pt">第<span class="latin"> ${i+1} </span>页<span class="latin"> </span>共<span class="latin"> ${pp.length} </span>页</div></article></div>`).join('');
 zoom();desk.scrollTop=oldY;desk.scrollLeft=oldX;followInput(target);countPages();
}
function countPages(){
 const desk=$('desk'),frames=$('sheets').children;if(!frames.length)return;
 const step=frames[0].offsetHeight+22;
 const current=Math.min(frames.length,1+Math.floor((desk.scrollTop+desk.clientHeight*.5)/step));
 $('pages').textContent='A4 · '+(frames.length>1?current+' / ':'')+frames.length+' 页';
}
$('desk').addEventListener('scroll',countPages,{passive:true});
function followInput(target){
 if(!target||!$('follow').checked||innerWidth<=760)return;
 const desk=$('desk'),s=$('sheets'),bounds=desk.getBoundingClientRect();
 let rect=null;
 if(target==='footerMode'){
  rect=s.querySelector('.pagenum').getBoundingClientRect();
 }else if(target==='body'){
  const caret=$('body').selectionEnd;let node=null;
  for(const part of s.querySelectorAll('[data-offset]')){
   if(+part.dataset.offset>caret&&node)break;
   node=part;
  }
  if(!node||!node.firstChild)return;
  const range=document.createRange();
  range.setStart(node.firstChild,Math.max(0,Math.min(caret-Number(node.dataset.offset),node.firstChild.length)));
  range.collapse(true);
  rect=range.getBoundingClientRect();
  if(!rect.height)rect=node.getBoundingClientRect();
 }else if(target.startsWith('block:')){
  const e=s.querySelectorAll('.picblock')[Number(target.split(':')[1])];
  if(e)rect=e.getBoundingClientRect();
 }else if(['closing','attachment','signDate','sync'].includes(target)){
  const e=s.querySelector('.sign');if(e)rect=e.getBoundingClientRect();
 }else if(['subject','to','seq','date','stem','agent','receiver','level','salute','mode','org','branch'].includes(target)){
  const e=s.querySelector(['subject','to','salute'].includes(target)?'.subject':'.code');
  if(e)rect=e.getBoundingClientRect();
 }
 if(!rect)return;
 if(rect.top<bounds.top+18||rect.bottom>bounds.bottom-18){
  const gap=rect.height>bounds.height*0.6?24:bounds.height*(target==='body'?0.58:0.39);
  desk.scrollTop+=rect.top-bounds.top-gap;
 }
 if(rect.width<bounds.width&& (rect.left<bounds.left+8||rect.right>bounds.right-8))desk.scrollLeft+=rect.left-bounds.left-bounds.width/2;
}
function zoom(){
 const page=document.querySelector('.paper');if(!page)return;
 const avail=$('desk').clientWidth-parseFloat(getComputedStyle($('desk')).paddingLeft)*2-2;
 const factor=scale||Math.min(1.14,avail/page.offsetWidth);
 document.querySelectorAll('.frame').forEach(f=>{f.style.width=page.offsetWidth*factor+'px';f.style.height=page.offsetHeight*factor+'px';f.firstChild.style.transform='scale('+factor+')'});
 $('zoom').textContent=Math.round(factor*100)+'%';countPages();
}
$('less').onclick=()=>{scale=Math.max(.25,parseInt($('zoom').textContent)/100-.1);zoom()};
$('plus').onclick=()=>{scale=Math.min(1.8,parseInt($('zoom').textContent)/100+.1);zoom()};
$('fit').onclick=()=>{scale=0;zoom()};
window.addEventListener('resize',zoom);
$('look').onclick=()=>document.querySelector('.view').scrollIntoView();
$('edit').onclick=()=>window.scrollTo(0,0);
