// Publication copies and the regular downward red-header form share one issue
// number. This component neither allocates serials nor infers publication rights.
const dispatchNotice=(()=>{
 const gov=typeof module!=='undefined'&&module.exports?require('./government.js'):governmentFormat;
 const kind='印发通知',gap='　　';
 const defaults=()=>({prefix:'',year:'',serial:'',note:false});
 const blank=()=>({dispatch:defaults(),standard:'official',layout:'plain',issuer:'',dept:'',recordCode:'',
  effective:'',branding:false,weekday:false,pageStyle:'dash',embed:false,size:16,leading:29,
  top:37,bottom:35,left:28,right:26});
 const digits=s=>s.trim().replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248));
 const prefixOK=s=>/^[\u3400-\u9fffA-Za-z0-9·]{1,36}$/.test(s);
 const cleanSerial=s=>digits(s).replace(/^0+(?=\d)/,'');
 // Text controls in Word can be temporarily empty while editing.
 // Null means invalid (no write); an empty string restores the placeholder.
 function issuePart(key,raw){
  const s=raw.trim();
  if(!s)return '';
  if(key==='prefix')return prefixOK(s)?s:null;
  const n=digits(s);
  if(key==='year')return /^[1-9]\d{3}$/.test(n)?n:null;
  if(key==='serial'&&/^\d{1,20}$/.test(n)&&/[1-9]/.test(n))return cleanSerial(n);
  return null;
 }
 // The draft retains a blank year for date-following mode. Never convert
 // the serial to a JS number or pad it when importing an old printed copy.
 function number(q,day){
  const year=issuePart('year',q.year.trim()||(day||'').slice(0,4));
  const serial=issuePart('serial',q.serial),prefix=issuePart('prefix',q.prefix);
  if(!prefix||!serial||!year)return '';
  const no=prefix+'〔'+year+'〕'+serial+'号';
  return gov.validNumber(no)?no:'';
 }
 function parseNumber(raw){
  if(typeof raw!=='string'||raw.length>96||/[\n\r\u2028\u2029]/.test(raw))return null;
  const s=digits(raw).replace(/^(?:文号|发文字号)[：:]\s*/,'').replace(/[ \t　]+/g,'');
  const m=/^([\u3400-\u9fffA-Za-z0-9·]{1,36})([〔【\[（(])([1-9]\d{3})([〕】\]）)])第?(\d{1,20})号$/.exec(s);
  if(!m||'〔【[（('.indexOf(m[2])!=='〕】]）)'.indexOf(m[4]))return null;
  const q={prefix:m[1],year:m[3],serial:cleanSerial(m[5])};
  return number(q,'')?q:null;
 }
 function normalize(d,strict){
  const q=d.dispatch;
  if(!q||typeof q!=='object'||Array.isArray(q)||typeof q.note!=='boolean'||
   Object.keys(q).some(k=>!Object.prototype.hasOwnProperty.call(defaults(),k))||
   Object.entries({prefix:36,year:4,serial:20}).some(([k,len])=>
    typeof q[k]!=='string'||q[k].length>len||/[\u0000-\u001f\u0085\u2028\u2029\ufffe\uffff]/.test(q[k])))
   throw Error('印发通知的发文字号或附注格式有误。');
  if(!['plain','red'].includes(d.layout)||d.standard!=='official')throw Error('印发通知请选择公开稿或红头印发稿。');
  d.dispatch={...q};
  if(d.number){
   const parsed=parseNumber(d.number);
   if(!parsed)throw Error('请核对发文字号，如示办〔2026〕12号。');
   if(q.prefix||q.year||q.serial){
    if(number(q,d.date)!==number(parsed,''))throw Error('整行文号与分项填写的文号不一致。');
   }else Object.assign(d.dispatch,parsed);
   d.number=''; // Single source of truth after import.
  }
  if(!strict)return;
  const issue=number(d.dispatch,d.date);
  if(!issuePart('prefix',d.dispatch.prefix))throw Error('请填写主办机关代字，如示办。');
  if(!issuePart('year',d.dispatch.year.trim()||d.date.slice(0,4)))throw Error('请核对发文年份，留空时使用成文日期的年份。');
  if(!issue)throw Error('请填写正整数发文序号，不需要加“第”或“号”。');
  if(Array.from(issue).length>28)throw Error('发文字号过长，请核对机关代字与序号，确保文号独占一行。');
  if(!d.showDate||!d.date)throw Error('请填写并显示成文日期。');
  if(!d.to.replace(/[：:\s]/g,''))throw Error('请填写主送机关。');
  if(d.dept.trim()&&d.dept.trim()===d.issuer.trim())throw Error('联合发文机关与主办机关相同，单独发文请将联合机关留空。');
 }
 const agencies=d=>[d.issuer.trim(),d.dept.trim()].filter(Boolean);
 function fullTitle(d){
  const title=d.title.trim();
  if(!title||title==='{{完整标题}}'||/通知$/.test(title))return title;
  const file=title.startsWith('《')&&title.endsWith('》')?title:'《'+title+'》';
  return agencies(d).join(gap)+'关于印发'+file+'的通知';
 }
 const phrases=/关于印发|移动互联网|互联网|应用程序|规范化|办公厅|办公室|管理办法|实施细则|工作规定|工作方案|的通知/gu;
 function titleRows(d,width){
  const all=agencies(d),at=d.title.indexOf('关于印发');
  const intro=at>0?d.title.slice(0,at):'';
  if(all.length===2&&intro.replace(/\s+/g,'')===all.join('').replace(/\s+/g,'')&&
    Array.from(intro).length*440<=width){
   return [{text:intro,offset:0},...gov.titleLines(d.title.slice(intro.length),width,phrases)
    .map(r=>({...r,offset:r.offset+intro.length}))];
  }
  return gov.titleLines(d.title,width,phrases);
 }
 function render(d,build){
  const view={...d,originalTitle:d.title.trim(),title:fullTitle(d),number:number(d.dispatch,d.date)||d.number,
   to:d.to.trim().replace(/[：:\s]+$/u,''),masthead:d.layout==='red'?d.masthead:''};
  const m=gov.apply(view,build(view),(_,width)=>titleRows(view,width));
  // This notice never implies a classification, urgency or an official approval.
  const {title,number:no,issuer,date}=m.gov.fields;
  m.gov.fields={title,number:no,issuer,date};
  m.pageStyle=d.pageStyle;
  const titles=m.items.filter(p=>p.role==='title');
  if(view.title!==d.title)for(const part of titles)delete part.offset;
  if(view.layout==='plain'&&no&&titles.length){
   const at=m.items.findIndex(p=>p.field==='number');
   const [block]=m.items.splice(at,1);
   const last=titles.at(-1);
   last.after=0;
   m.items.splice(m.items.indexOf(last)+1,0,{...block,after:m.line,keep:true});
  }
  const signature=m.items.find(p=>p.role==='signature');
  if(signature){
   const names=agencies(view),joint=names.join(gap);
   const rows=Array.from(joint).length<=28?[joint]:names;
   if(d.showDate&&date)rows.push(signature.text.split('\n').at(-1));
   signature.text=rows.filter(Boolean).join('\n');
   const length=Math.max(11,...rows.map(s=>Array.from(s).length));
   signature.left=Math.max(0,m.geo.width-length*320-20);
   signature.keep=d.dispatch.note;
   if(d.dispatch.note)m.items.splice(m.items.indexOf(signature)+1,0,{type:'p',field:'publicationNote',text:'（此件公开发布）',gov:true,
    font:signature.font,size:16,tracking:signature.tracking,line:m.line,align:'left',indent:2*(320+signature.tracking)/320,
    before:0,after:0,keep:false,together:true});
  }
  return m;
 }
 // Supply editable tokens to Word and to the reusable import template.
 // A generated placeholder must never become an approval or a saved ledger number.
 function fillable(source,model){
  const d={...source},q=d.dispatch;
  d.title||='{{完整标题}}';
  d.to||='{{主送机关}}';d.body||='{{正文}}';d.issuer||='{{发文机关}}';
  d.number=[q.prefix||'{{机关代字}}','〔',q.year||'{{年份}}','〕',q.serial||'{{发文序号}}','号'].join('');
  const m=model(d);
  // The add-in creates its own editable controls. Nesting SDTs would
  // lock the fields. Never store placeholder values as document properties.
  m.gov.fields={};m.gov.names={};
  const sign=m.items.find(i=>i.role==='signature');
  sign.text=agencies(d).join(gap)+'\n{{成文日期}}';
  return m;
 }
 function parse(raw,d){
  const rows=raw.split(/\r\n?|\n/).map(s=>s.trim()).filter(Boolean);
  const ids=rows.map((s,i)=>parseNumber(s)?i:-1).filter(i=>i>=0);
  if(ids.length!==1)throw Error('请将一条完整发文字号单独放在一行。');
  const at=ids[0],red=at===0||at===1&&!rows[0].endsWith('通知')&&!/[：:]$/.test(rows[at+1]);
  const rest=rows.slice(at+1);
  const main=rest.findIndex(s=>/[：:]$/.test(s));
  if(main<0)throw Error('请将主送机关单列，并以冒号结尾。');
  const head=red?rest.splice(0,main):rows.slice(0,at);
  if(!red&&main!==0||!head.length)throw Error('请核对通知标题、发文字号与主送机关的顺序。');
  d.title=head.join('').replace(/^#\s+/,'');
  if(!d.title.endsWith('通知'))throw Error('请核对标题，完整标题应以“通知”结尾。');
  d.layout=red?'red':'plain';
  if(red&&at===1)d.masthead=rows[0];
  d.dispatch={...parseNumber(rows[at]),note:/^[（(]此件公开发布[）)]$/.test(rest.at(-1))};
  if(d.dispatch.note)rest.pop();
  d.to=rest.shift().replace(/[：:]+$/,'');
  const stamp=/^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日$/.exec(rest.at(-1));
  if(!stamp||rest.length<3)throw Error('请核对正文、署名和成文日期，分别单列。');
  rest.pop();
  d.date=stamp[1]+'-'+stamp[2].padStart(2,'0')+'-'+stamp[3].padStart(2,'0');
  const sign=rest.pop().split(/(?:　+| {2,}|\t+)/);
  if(sign.length===1&&rest.length>1&&rest.at(-1).length<=36&&d.title.startsWith(rest.at(-1))&&
     d.title.slice(rest.at(-1).length).trimStart().startsWith(sign[0]))sign.unshift(rest.pop());
  d.issuer=sign.shift();
  d.dept=sign.join(gap);
  d.body=rest.join('\n');
  return d;
 }
 return {kind,blank,number,issuePart,parseNumber,normalize,fullTitle,render,parse,fillable};
})();
if(typeof module!=='undefined')module.exports=dispatchNotice;
