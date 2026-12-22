const letterMarks=typeof module!=='undefined'?require('./marks.js'):textMarks;
const layout=typeof module!=='undefined'?require('./layout.js'):northLayout;
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const defaults=()=>({template:'legacy',mode:'both',footerMode:'standard',subject:'',to:'鑫远集团长沙项目开发管理中心',numberYear:'',numberMonth:'',seq:'',date:today(),body:'',closing:'',attachment:'',org:'深圳市北方物业管理有限公司',branch:'湖南分公司',stem:'BFWY/HN',agent:'',receiver:'',salute:'auto',signDate:today()});
const clean=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/\r\n?/g,'\n');
const one=s=>clean(s).replace(/[\t\n]+/g,' ').trim();
// Compare aliases without rewriting project names in the document. Like
// roomKey, these helpers must also work alone in the paste worker.
const projectKey=s=>(typeof s==='string'?s:'').normalize('NFKC').replace(/\s+/g,'').toLowerCase().replace(/紫樾府/g,'紫境雅苑');
const uncertainRoom=id=>!id||/^-|-$|(?:^|-)(?:_+|待核(?:实)?|待定|未知|未确认|待确认)(?:-|$)/.test(id);
// One household key for both the dispatch ledger and urgent daily rows.
// Keep the original spelling and leading zeroes in the saved document.
const roomKey=s=>{
 let id=String(s??'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
 // Interpret a floor sign before collapsing separators. Keep this function
 // self-contained for the paste worker. Do not strip leading room zeroes.
 if(/[层楼]/.test(id))id=id
  .replace(/(^|栋|幢|号楼|单元|[-#~—])[-−](?=[\d一二三四五六七八九十]+[层楼])/g,'$1负')
  .replace(/(^|栋|幢|号楼|单元|[-#~—])(负?)([一二三四五六七八九])(?=[层楼])/g,
   (_,prefix,sign,n)=>prefix+sign+'〇一二三四五六七八九'.indexOf(n))
  .replace(/([\d一二三四五六七八九十])[层楼]/g,'$1层')
  .replace(/层(?=[^-])/g,'层-');
 return id.replace(/幢|栋|号楼|单元|[~～—－#]/g,'-').replace(/-+/g,'-').replace(/室$/,'');
};
// Excel and WPS delimit rows with a newline but can also quote a cell
// containing tabs, line breaks or double quotes. Keep the first physical
// line for error messages. The ledger worker serializes this function alone.
function* pastedRows(raw,{trim=true,keepBlank=false}={}){
 const text=raw.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
 function need(ok,why){if(!ok)throw Error(why)}
 let i=0,line=1;
 while(i<text.length){
  const at=line,row=[];
  for(;;){
   need(row.length<64,'第 '+at+' 行超过 64 列，请只复制所需列。');
   let v='';
   if(text[i]==='"'){
    ++i;
    for(;;){
     const end=text.indexOf('"',i);
     need(end>=0,'第 '+at+' 行有未配对的引号。');
     const part=text.slice(i,end);
     line+=(part.match(/\n/g)||[]).length;
     v+=part;i=end+1;
     if(text[i]!=='"')break;
     ++i;v+='"';
    }
    need(i===text.length||text[i]==='\t'||text[i]==='\n','第 '+at+' 行的引号后有未识别的内容。');
   }else{
    const start=i;
    while(i<text.length&&text[i]!=='\t'&&text[i]!=='\n')++i;
    v=text.slice(start,i);
   }
   row.push(trim?v.trim():v);
   if(text[i]!=='\t')break;
   ++i;
  }
  if(keepBlank||row.some(Boolean))yield {row,at};
  ++line;++i;
 }
}
const stripSubject=s=>one(s).replace(/^主题\s*[:：]\s*/,'');
const stripTo=s=>one(s).replace(/^致\s*[:：]\s*/,'').replace(/[：:]\s*$/,'').trim();
const lines=s=>clean(s).split('\n').map(p=>p.trim()).filter(Boolean);
const symbols={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'};
const esc=s=>clean(s).replace(/[&<>"']/g,c=>symbols[c]);
function letterModel(d,body=lines(d.body),{preview=false}={}){
 const two=d.mode==='both';
 const [y,m,day]=(d.date||today()).split('-'),[yy,mm,dd]=((d.sync?d.date:d.signDate)||d.date||today()).split('-');
 const stem=one(d.stem).replace(/-+$/,'');
 const prefix=stem+'-'+(d.numberYear||y)+'-'+(d.numberMonth||m).padStart(2,'0')+'-';
 const no=prefix+(d.seq?d.seq.padStart(3,'0'):'___');
 const to=stripTo(d.to),subject=stripSubject(d.subject);
 const greeting=(d.salute==='zhi'||(d.salute==='auto'&&!two))?'致：'+to:to+'：';
 const issuer=[one(d.org),one(d.branch)].filter(Boolean);
 const rows=[['发文部门',issuer.join('\n'),'经办人',one(d.agent),'签发','']];
 if(two)rows.push(['收文部门',to,'经办人',one(d.receiver),'签收','']);
 const closing=one(d.closing);
 const attachments=lines(d.attachment).map((s,i,a)=>(i===0?'附件：':'')+(a.length>1?(i+1)+'、':'')+s.replace(/^附件[：:]\s*/,'').replace(a.length>1?/^\d+[、.．]\s*/:/^$/,''));
 const sign=[...issuer,yy+'年'+Number(mm)+'月'+Number(dd)+'日'];
 // All lines use the company name's horizontal center, even for single-digit months.
 const signWidth=Math.min(31,Math.max(10,Array.from(issuer[0]||'').length)+0.25);
 const geo=layout.page(d);
 const subjectLines=d.template==='legacy'?['主题：'+subject]:layout.title(subject,geo);
 // Preview reads absolute UTF-16 runs for each fragment it actually draws.
 // Export uses the normal model and receives the full per-paragraph mapping.
 const rich=d.marks?letterMarks.letter(d,{subject,subjectLines,body:preview?[]:body,rows,greeting,closing,sign,attachments,to}):null;
 return {...d,...(rich?{rich}:{}),subject,subjectLines,two,geo,to,stem,prefix,no,greeting,rows,body,closing:body[body.length-1]===closing?'':closing,attachments,sign,signWidth,stamp:y+'.'+Number(m)+'.'+Number(day)};
}
const col=[1199,3196,990,1278,993,1700],levels=['加急','紧急','普通'];
const isHeading=s=>/^[一二三四五六七八九十百]+[、.．]/.test(s)&&s.length<=42;
const imageFit=(pic,W,H)=>{const ratio=Math.min(W/pic.w,H/pic.h);return [pic.w*ratio,pic.h*ratio]};
function picDimensions(b,pic,geo){
 const pair=b.pics.length===2,cell=b.kind==='point';
 return imageFit(pic,((geo.width/20-(cell?16:0))-(pair?6:0))/(pair?2:1),cell?188:(pair?244:345));
}
// A letter can be validated on every synchronized text change. Cache only
// the immutable data URL, and recheck it whenever the property is replaced.
const checkedLetterImages=new WeakMap();
function validateDraft(d){
 letterMarks.validate(d);
 if(d?.version!==1||typeof d.sync!=='boolean'||!levels.includes(d.level)||!['both','one'].includes(d.mode)||!['auto','colon','zhi'].includes(d.salute)||!Array.isArray(d.blocks)||d.blocks.length>80)throw Error();
 layout.apply(d);
 // v1.0.x drafts always took the number from the issue date.
 if(d.numberYear==null)d.numberYear='';
 if(d.numberMonth==null)d.numberMonth='';
 if(d.footerMode==null)d.footerMode='standard';
 const limits={subject:180,to:90,seq:3,numberYear:4,numberMonth:2,closing:300,org:70,branch:50,stem:12,agent:20,receiver:20};
 for(const k of Object.keys(defaults())){
  if(typeof d[k]!=='string'||d[k].length>(limits[k]||50000))throw Error('字段缺失或过长 '+k);
 }
 for(const b of d.blocks){
  if(!['photo','point'].includes(b.kind)||!Array.isArray(b.pics)||b.pics.length>2)throw Error();
  for(const k of ['caption','trade','drawing','place','problem','advice'])if(typeof b[k]!=='string'||b[k].length>5000)throw Error();
  for(const p of b.pics){
   if(!Number.isInteger(p.w)||!Number.isInteger(p.h)||p.w<=0||p.h<=0||p.w>60000||p.h>60000||typeof p.url!=='string'||checkedLetterImages.get(p)!==p.url&&!/^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)[a-zA-Z0-9+/]+={0,2}$/.test(p.url))throw Error();
   checkedLetterImages.set(p,p.url);
  }
 }
 if(!['standard','high','classic'].includes(d.footerMode))d.footerMode='standard';
 return d;
}
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function dateOK(s) {
  return /^(?:19|[2-9]\d)\d\d-\d\d-\d\d$/.test(s)
    && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
}
function known(data, fields) {
  check(data && typeof data === 'object' && !Array.isArray(data), '请提供 JSON 对象');
  for (const key of Object.keys(data)) check(Object.prototype.hasOwnProperty.call(fields,key), '未知字段 '+key);
}
function prepare(input) {
  if (input?.format==='letter-assistant/v1') {
    input={...input};delete input.format;
  }
  const base = {...defaults(),version:1,level:'普通',embed:true,sync:true,blocks:[]};
  known(input,{...base,marks:{},typography:{}});
  // The editor's suggested recipient is never a safe default for another project.
  check(typeof input.to === 'string' && input.to.trim(), '请明确收文单位 to');
  const d = {...base,...input};
  if (input.signDate !== undefined && input.sync === undefined) d.sync=false;
  if (d.sync) d.signDate=d.date;
  check(typeof d.embed === 'boolean' && typeof d.sync === 'boolean','请用布尔值指定 embed、sync');
  check(['standard','high','classic'].includes(d.footerMode),'页脚版式无效');
  check(dateOK(d.date) && dateOK(d.signDate),'请填写有效的 YYYY-MM-DD 日期');
  check(Array.isArray(d.blocks) && d.blocks.length<=80,'最多 80 组材料');
  const blank={kind:'point',trade:'',drawing:'',place:'',problem:'',advice:'',caption:'',pics:[]};
  d.blocks=d.blocks.map(block=>{known(block,blank);return {...blank,...block}});
  validateDraft(d);
  check(!d.numberYear || /^(?:19|[2-9]\d)\d{2}$/.test(d.numberYear),'编号年份须为 1900 至 9999');
  check(!d.numberMonth || /^(?:0?[1-9]|1[0-2])$/.test(d.numberMonth),'编号月份须为 01 至 12');
  check(/^\d{0,3}$/.test(d.seq),'流水号须为 1 至 3 位数字或留空');
  if(d.numberMonth)d.numberMonth=d.numberMonth.padStart(2,'0');
  if(d.seq)d.seq=d.seq.padStart(3,'0');
  for (const [key,value] of Object.entries(d)) {
    if(typeof value==='string' && !['body','attachment'].includes(key))
      check(!/[\r\n]/.test(value),'该字段应为单行 '+key);
  }
  let total=0;
  for(const [i,b] of d.blocks.entries()) {
    check(b.kind==='photo'?b.pics.length:b.problem.trim() && b.advice.trim(),'请补全第 '+(i+1)+' 组的照片或问题建议');
    for(const pic of b.pics){
      known(pic,{url:'',w:0,h:0});
      total+=pic.url.length;
      check(total < 110*1024*1024,'图片过大，请压缩后重试');
    }
  }
  const m=letterModel(d);
  check(m.subject && m.to && m.body.length && m.org.trim() && m.stem,'请填写主题、主送、正文、公司与编号前缀');
  return {d,m};
}
const letterTools={projectKey,uncertainRoom,roomKey,pastedRows,clean,dateOK,one,lines,prepare,validateDraft,defaults,today,letterModel,esc,col,levels,isHeading,picDimensions};
if(typeof module!=='undefined')module.exports=letterTools;
