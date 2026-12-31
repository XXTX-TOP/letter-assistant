// Standalone, isolated host for the shared measured paginator and native OOXML writer.
const $=id=>document.getElementById(id),layout=northLayout,esc=hkLetter.esc;
const writeWord=hkLetter.writer(makeDocx,writeProject);
const personalFonts={apply(m){
 if(!Object.hasOwn(hkLetter.options.font,m.family)||m.embed)throw Error('不支援此字型設定。');
 const key=m.family+'|'+m.latin;
 if(document.body.dataset.font!==key){
  document.documentElement.style.setProperty('--latin','"'+m.latin+'"');

  document.body.dataset.font=key;document.documentElement.style.setProperty('--face','"'+m.family+'"');
  resetMetrics();
 }
}};
const foundFaces=new Map();
function installed(face){
 if(!foundFaces.has(face)){
  const cv=document.createElement('canvas').getContext('2d');
  const widths=['serif','monospace','sans-serif'].map(base=>{
   cv.font='40px "'+face+'",'+base;
   return cv.measureText('WWwwii復核香港').width;
  });
  foundFaces.set(face,new Set(widths).size===1);
 }
 return foundFaces.get(face);
}
// Known gaps from a particular HKSCS-2016 probe, never a claim about every install.
const warnings={
 'PingFang HK':/\u35e9/u,
 'Songti TC':/[\u01cd\u01d1\u0250\u0254\u025b\u026a\u0275\u0283\u028a\u1ebe-\u1ec1\u21b8\u21b9\u21e7\u273d\u9fd0\uffed\u{270f0}\u{2a3ed}\u{2bb37}\u{2d25d}]/u
};
function assessFonts(m,d){
 const hit=warnings[m.family]?.exec(Object.values(d).join(''));
 const risk=hit?'曾在此字型發現缺字風險 '+hit[0]+' (U+'+hit[0].codePointAt(0).toString(16).toUpperCase()+')。':'';
 $('fonts').dataset.risk=hit?'1':'0';
 const absent=[m.family,m.latin].filter(face=>!installed(face));
 const regional=/ TC$|^MingLiU$/.test(m.family)?'已選其他繁體字型，部分香港字形可能有差異。':'';
 $('fonts').textContent=risk+regional+(absent.length?'未偵測到 '+absent.join('、')+'，可能改用替代字型。':'已按本機字寬初檢。')+
  '請另核港字字形、缺字及列印結果。Word 不嵌入字型。';
}
function letterhead(h){
 const group=rows=>'<div>'+rows.map(esc).join('\n')+'</div>';
 const img=h.url?'<img alt="信箋圖案" src="'+esc(h.url)+'" style="width:'+h.w+'pt;height:'+h.h+'pt">':'<span></span>';
 return '<div class="mast">'+h.top.map(t=>'<div>'+esc(t)+'</div>').join('')+
  '<section>'+group(h.left)+img+group(h.right)+'</section><section>'+group(h.refs)+group(h.contacts)+'</section></div>';
}
function verticalPreview(m,field){
 personalFonts.apply(m);
 const body=document.createElement('div');
 body.className='vertical';
 for(const b of m.items){
  const p=document.createElement('div');
  p.className='docP';p.dataset.field=b.field;p.textContent=b.text;
  p.style.cssText='font-size:'+b.size+'pt;line-height:'+b.line/20+'pt;text-indent:'+b.indent+'em;text-align:'+
   (b.align==='both'?'justify':b.align==='right'?'end':b.align==='left'?'start':b.align)+
   ';padding-block:'+b.before/20+'pt '+b.after/20+'pt;font-weight:'+(b.bold?'bold':'normal');
  body.append(p);
 }
 updateSheets([[body.outerHTML]],m,layout.units.px(1));
 zoom();countPages();followInput(field);
 const box=$('sheets').querySelector('.vertical');
 if(box.scrollWidth>box.clientWidth+1||box.scrollHeight>box.clientHeight+1)throw Error('直式短函超過一頁，請縮短內容或另選橫式。');
 return [];
}
function updateSheets(pages,m,px){
 const g=m.geo,root=$('sheets');
 pages.forEach((items,i)=>{
  let el=root.children[i];
  if(!el){el=document.createElement('article');el.className='paper';root.append(el)}
  el.style.cssText='width:'+g.w*px+'px;height:'+g.h*px+'px;padding:'+g.t*px+'px '+g.l*px+'px '+g.b*px+'px';
  const html=(!i&&m.mast?letterhead(m.mast):'')+items.join('');
  if(frameMarkup.get(el)!==html){
   el.innerHTML=html;frameMarkup.set(el,html);frameCursors.set(el,el.querySelectorAll('[data-offset]'));
  }
 });
 while(root.childElementCount>pages.length)root.lastChild.remove();
}
function zoom(){
 $('sheets').style.zoom=Math.min(1,Math.max(.25,($('desk').clientWidth-32)/layout.units.px(11906)));
}
function followInput(field){
 if(!field)return;
 const blocks=Array.from($('sheets').querySelectorAll('[data-field]')).filter(x=>x.dataset.field===field);
 if(!blocks.length)return;
 const pos=$(field).selectionEnd||0;
 const block=blocks.filter(x=>Number(x.dataset.offset)<=pos).pop()||blocks[0];
 const box=block.getBoundingClientRect(),desk=$('desk').getBoundingClientRect();
 if(box.bottom<desk.top||box.top>desk.bottom)block.scrollIntoView({block:'nearest'});
}
function countPages(){$('status').textContent=($('orientation').value==='vertical'?'直式':'橫式')+'預覽　·　A4　·　'+$('sheets').childElementCount+' 頁'}
const labels={orientation:'書寫方向',latin:'英文字型',font:'公函字型（請選本機已安裝字型）',scene:'收信對象',titleStyle:'標題樣式',numbering:'段次',signing:'簽發方式',dateStyle:'日期格式',opening:'信封開啓語',enclosed:'附件標示'};
const rows={body:9,address:3,copies:3,office:2,attachments:3};
function control(group,k){
 const label=document.createElement('label'),options=hkLetter.options[k];
 label.textContent=labels[k]||hkLetter.fields[k];
 const el=document.createElement(options?'select':rows[k]?'textarea':'input');
 el.id=k;
 if(options)for(const [v,t] of Object.entries(options))el.add(new Option(t,v));
 else if(k==='date')el.type='date';
 else{el.maxLength=k==='body'?60000:rows[k]?3000:200;if(rows[k])el.rows=rows[k]}
 label.append(el);group.append(label);
}
for(const key of ['scene','orientation','font','latin'])control($('form'),key);
const hint=document.createElement('p');hint.className='hint';$('form').append(hint);
for(const [title,keys] of [
 ['信箋與檔號','department reference reply phone email english office fax classification delivery'],
 ['收信人','address postal organisation position recipient salute'],
 ['標題與正文','title titleStyle numbering body greeting'],
 ['下款與日期','signing officeTitle signer date dateStyle'],
 ['附件與副本','enclosed attachments copies archive']
]){
 const section=document.createElement('details'),summary=document.createElement('summary');
 summary.textContent=title;section.append(summary);section.open=!title.startsWith('附件');
 for(const k of keys.split(' '))control(section,k);
 $('form').append(section);
}
control($('mail'),'opening');
$('body').placeholder='每段一行，首行自動縮入兩字。選用自動段次時請勿另輸編號。';
const keys=Object.keys(hkLetter.blank()).filter(k=>k!=='standard');
function read(){
 if(!$('enabled').checked)throw Error('請先啟用香港公函。');
 const d=hkLetter.blank();
 for(const k of keys)d[k]=$(k).value;
 if(d.orientation==='vertical')d.standard=hkLetter.verticalId;
 return hkLetter.normalize(d);
}
function fill(raw){
 const d=hkLetter.normalize(raw);
 for(const k of keys)$(k).value=d[k];
 $('enabled').checked=true;resetMetrics();render();
}
let asset=null,loading=false,blocked=false;
$('official').hidden=!officialHost;
$('stationery').onclick=async()=>{
 if(!officialHost||loading)return;
 if(asset||blocked){
  asset=null;blocked=false;
  $('stationery').textContent='香港政府專用公函';resetMetrics();render();return;
 }
 loading=true;render();
 try{
  const res=await fetch('asset',{method:'POST',headers:{'X-HK-Official':'1'},redirect:'error',credentials:'omit'});
  if(!res.ok||res.headers.get('content-type')!=='image/gif')throw Error();
  const url=await new Promise((ok,fail)=>{
   const reader=new FileReader();
   reader.onload=()=>ok(reader.result);reader.onerror=fail;
   res.blob().then(blob=>reader.readAsDataURL(blob)).catch(fail);
  });
  const img=new Image();img.src=url;await img.decode();
  asset={url,ratio:img.naturalWidth/img.naturalHeight};
  $('stationery').textContent='政府專用信箋已啟用 · 切回普通公函';
 }catch{
  blocked=true;$('stationery').textContent='返回普通公函';
 }finally{loading=false;resetMetrics();render()}
};
function render(field){
 const active=$('enabled').checked;
 $('form').hidden=!active;$('official').hidden=!officialHost||!active;
 $('open').disabled=loading;
 for(const key of ['save','print','word'])$(key).disabled=!active;
 $('message').textContent='';
 $('mail').parentElement.hidden=!active;
 if(!active){$('sheets').replaceChildren();$('envelope').value='';$('status').textContent='香港公函已停用，內容保留在本頁。';resetMetrics();return}
 try{
  if(loading||blocked)throw Error(loading?'正在載入專用信箋…':'無法取得合規圖案。請檢查網絡或本機快取，或返回普通公函。');
  const mail=$('scene').value==='emailReply';
  if(mail&&asset){
   asset=null;$('stationery').textContent='香港政府專用公函';resetMetrics();
  }
  $('stationery').disabled=mail;
  if(mail&&$('orientation').value==='vertical')$('orientation').value='horizontal';
  for(const k of 'orientation reference reply english office classification delivery address organisation position titleStyle date dateStyle enclosed attachments archive'.split(' '))$(k).parentElement.hidden=mail;
  $('recipient').parentNode.firstChild.nodeValue=mail?'收件人電郵':hkLetter.fields.recipient;
  $('email').parentNode.firstChild.nodeValue=mail?'寄件人電郵':hkLetter.fields.email;
  $('mail').parentElement.hidden=mail;
  const vertical=$('orientation').value==='vertical';
  for(const [k,value] of Object.entries({dateStyle:'han',numbering:'off',titleStyle:'bold'})){
   $(k).disabled=vertical;
   if(vertical)$(k).value=value;
  }
  const d=read();
  hint.textContent=hkLetter.hints[d.scene];
  $('postal').parentElement.hidden=mail||(d.scene!=='mainland'&&!d.postal);
  $('envelope').value=hkLetter.envelope(d);
  const model=hkLetter.model(d,false,asset);
  assessFonts(model,d);
  const issues=vertical?verticalPreview(model,field):projectPreview.render(model,field);
  const head=$('sheets').querySelector('.mast');
  if(head&&head.offsetHeight>(model.geo.t-model.geo.header-200)/15)throw Error('信頭過長，請縮短部門名稱、地址或聯絡資料。');
  if(issues.length||[...$('sheets').children].some(p=>p.scrollHeight>p.clientHeight+1))throw Error('版面超出紙張，請縮短過長的欄位。');
  $('status').textContent+='　·　'+hkLetter.options.scene[d.scene];
  return d;
 }catch(e){
  $('message').textContent=e.message;$('word').disabled=$('print').disabled=true;
  $('sheets').replaceChildren();$('status').textContent='預覽暫停';resetMetrics();
 }
}
function download(blob,name){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function action(id,fn){
 $(id).onclick=async()=>{try{await fn()}catch(e){$('message').textContent=e.message}};
}
action('save',()=>download(new Blob([JSON.stringify(read())],{type:'application/json'}),'香港公函.草稿.json'));
function ready(){
 const d=render();
 if(!d)return;
 hkLetter.model(d,true,asset);
 if(($('fonts').dataset.risk==='1'||[d.font,d.latin].some(face=>!installed(face)))&&!confirm($('fonts').textContent+' 仍要繼續？'))return;
 return d;
}
action('word',async()=>{
 const d=ready();if(!d)return;
 const log=globalThis.letterLog?.operation?.('REGION_BUILD','web','pack');
 let blob;
 try{blob=await writeWord(d,asset);log?.ok()}
 catch(error){log?.fail();throw error}
 download(blob,'香港公函.docx');
});
action('print',async()=>{await document.fonts.ready;const d=ready();if(d){await Promise.all([...$("sheets").querySelectorAll("img")].map(img=>img.decode()));window.print()}});
action('open',()=>$('file').click());
$('file').onchange=async()=>{
 const f=$('file').files[0];$('file').value='';
 if(!f)return;
 try{
  if(f.size>1000000)throw Error('草稿過大。');
  const d=hkLetter.normalize(JSON.parse(await f.text()));
  if(keys.some(k=>$(k).value!==initial[k])&&!confirm('要以這份草稿取代目前填寫的內容嗎？'))return;
  // A draft can never opt itself into official stationery.
  asset=null;blocked=false;$('stationery').textContent='香港政府專用公函';
  fill(d);
 }catch(e){$('message').textContent=e instanceof SyntaxError?'草稿格式無效。':e.message}
};
document.querySelector('aside').oninput=e=>{if(e.target.id!=='file')render(e.target.id)};
window.addEventListener('resize',zoom);
document.fonts.addEventListener('loadingdone',()=>{foundFaces.clear();resetMetrics();render()});
const now=new Date();
const initial={...hkLetter.blank(),font:Object.keys(hkLetter.options.font).slice(0,4).find(installed)||'Noto Serif CJK HK',
 latin:Object.keys(hkLetter.options.latin).find(installed)||'Times New Roman',
 date:new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,10)};
$('orientation').addEventListener('input',()=>resetMetrics());
fill(initial);
