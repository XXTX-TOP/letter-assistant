// Opt-in horizontal, non-classified Chinese government documents.
// Measurements are in twips. Document control fields are application metadata,
// not a WPS private field type or a claim of OA certification.
const governmentFormat=(()=>{
 const book=typeof module!=='undefined'&&module.exports?require('./official-rules.js'):officialRules;
 const {pageMM,unitProfile,usual}=book.spec;
 const twips=mm=>Math.round(mm*1440/25.4);
 const label='党政公文 · 信创';
 const supported=['plain','red','report'];
 const available=d=>supported.includes(d.layout)&&!d.sheet&&!d.rect&&!d.job&&!d.request&&!d.daily&&!d.contract;
 const defaults=()=>({classification:'公开',urgency:'普通',signer:'',reserve:false});
 const names={title:'标题',number:'发文字号',classification:'密级',urgency:'紧急程度',signer:'签发人',issuer:'发文机关',date:'成文日期'};
 const keys=Object.keys(defaults());
 const {validNumber}=book;
 const formatNumber=s=>s.trim().replace(/(?:\[([0-9]{4})\]|【([0-9]{4})】|（([0-9]{4})）|\(([0-9]{4})\))/,
  (_,a,b,c,d)=>'〔'+(a||b||c||d)+'〕');
 function normalize(d,strict){
  if(!available(d))throw Error('信创公文适用于普通公文、红头文件及报告式，不改写专用表格。');
  const v=d.gov===undefined?defaults():d.gov;
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>k!=='grid'&&!keys.includes(k))||
    !['公开','内部'].includes(v.classification)||!['普通','加急','特急'].includes(v.urgency)||
    typeof v.signer!=='string'||v.signer.length>36||/[\u0000-\u001f\u0085\u2028\u2029\ufffe\uffff]/.test(v.signer)||
    typeof v.reserve!=='boolean')throw Error('请核对公文属性，仅支持非涉密文稿。');
  d.gov={...v};
  if(Object.hasOwnProperty.call(v,'grid')){
   const g=v.grid;
   if(!g||typeof g!=='object'||Array.isArray(g)||Object.keys(g).some(k=>!['rows','columns','reason'].includes(k))||
     !Number.isInteger(g.rows)||g.rows<16||g.rows>28||!Number.isInteger(g.columns)||g.columns<20||g.columns>32||
     typeof g.reason!=='string'||g.reason.length>100||/[\u0000-\u001f\ufffe\uffff]/.test(g.reason))
    throw Error('请核对单位例外的行数、字数和调整依据。');
   if(strict&&(g.rows!==usual.rows||g.columns!==usual.columns)&&!g.reason.trim())throw Error('请填写行字数调整依据，或恢复 22 行 × 28 字。');
   // The reason is an internal drafting note. Never copy it to output metadata.
   d.gov.grid={...g};
  }
  if(!strict)return;
  if((d.layout==='red'||d.gov.signer.trim())&&!d.number.trim())throw Error('请填写发文字号。');
  if(d.number.trim()&&!validNumber(d.number.trim()))throw Error('请核对发文字号，如“示办〔2026〕1号”，年份用六角括号，序号不编虚位。');
  if(!book.issueFits(d.number.trim(),d.gov.signer.trim(),book.gridOf(d).columns))throw Error('发文字号与签发人过长，无法保证同排。请核对联合行文版式。');
  if(d.gov.reserve&&(!d.issuer.trim()||!d.showDate||!d.date))throw Error('预留签章位置需要完整的署名和成文日期。');
  if(d.typography&&Object.keys(d.typography).length)throw Error('此稿另选了全文字体。请先在字体面板恢复模板字体，或切换为自定义排版。');
 }
 const heading=s=>book.outline(s)?.level||0;
 let segmenter;
 function titleLines(title,width,terms){
  // Balance long titles at word boundaries without rewriting the draft.
  // Offsets stay in UTF-16, even when a name contains supplementary characters.
  if(!title)return [];
  const limit=Math.floor(width/(22*20)),result=[];
  let start=0;
  const points=Array.from(title),offsets=[0],boundaries=new Set();
  for(const c of points)offsets.push(offsets.at(-1)+c.length);
  if(points.length<=limit)return [{text:title,offset:0}];
  if(typeof Intl.Segmenter==='function'){
   segmenter??=new Intl.Segmenter('zh',{granularity:'word'});
   for(const part of segmenter.segment(title))boundaries.add(part.index);
  }
  // Platform dictionaries can disagree about boundaries inside names
  // and compounds. Use the template's soft constraints in UTF-16 units,
  // without changing the text or overriding the physical line width.
  const inside=new Set();
  if(terms)for(const {index,0:word} of title.matchAll(terms)){
   boundaries.add(index);boundaries.add(index+word.length);
   for(let i=1;i<word.length;i++)inside.add(index+i);
  }
  while(points.length-start>limit){
   const left=points.length-start,rows=Math.ceil(left/limit),balance=Math.ceil(left/rows);
   let cut=balance,best=Infinity;
   const lower=Math.max(2,left-(rows-1)*limit);
   for(let i=lower;i<=Math.min(limit,left-2);i++){
    const at=start+i,c=points[at],prior=points[at-1];
    const score=Math.abs(i-balance)*2+(inside.has(offsets[at])?60:boundaries.has(offsets[at])?0:9)+
     (/[（《“〔(]/.test(prior)||/[，、。）》”〕：；）)]/.test(c)?90:0)+
     (/[A-Za-z0-9]/.test(c)&&/[A-Za-z0-9]/.test(prior)?60:0);
    if(score<best){best=score;cut=i}
   }
   result.push({offset:offsets[start],text:points.slice(start,start+cut).join('')});
   start+=cut;
  }
  result.push({offset:offsets[start],text:points.slice(start).join('')});
  return result;
 }
 function apply(d,m,splitTitle=titleLines){
  const gov=d.gov||defaults(),line=m.line,{body,title,level1,level2}=unitProfile;
  const {rows,columns}=book.gridOf(d);
  const issuer=[d.issuer,d.dept].map(s=>s.trim()).filter(Boolean).join('\n');
  const fields={title:m.subject,number:m.no,classification:gov.classification,urgency:gov.urgency,
   signer:gov.signer.trim(),issuer,date:d.showDate?d.date:''};
  m.gov={fields,names,reserve:gov.reserve,rows,columns};
  m.pageStyle='dash';
  // Page number line centre 7 mm below the text rectangle. Word positions
  // footers from the bottom of their line box; preview uses the same metric.
  m.geo.footer=m.geo.b-twips(pageMM.pageNumberGap)-150;
  m.geo.pageInset=280;
  const result=[];
  const make=(text,field,props={})=>({type:'p',field,text,gov:true,font:body,size:16,line,align:'left',
   indent:0,before:0,after:0,keep:true,together:true,...props});
  if(gov.classification==='内部')result.push(make('内部','classification',{font:level1}));
  if(gov.urgency!=='普通')result.push(make(gov.urgency,'urgency',{font:level1}));
  for(const item of m.items){
   if(item.type!=='p'){result.push(item);continue}
   let b={...item,gov:true};
   if(b.role==='masthead'){
    const size=Math.min(32,Math.floor(m.geo.width*2/(3*20*Math.max(1,Array.from(b.text).length))));
    Object.assign(b,{font:title,size:Math.max(16,size),bold:false,color:'FF0000',line:820,
     before:Math.max(0,twips(pageMM.headerGap)-result.length*line),after:line*2});
   }else if(b.field==='number'){
    Object.assign(b,{font:body,align:fields.signer?'left':'center',size:16,line,after:0,together:true,
     ruleGap:b.rule?twips(pageMM.ruleGap):0});
    if(fields.signer){
     b.issue={number:b.text,label:'签发人：',signer:fields.signer,font:level2};
     b.text+=b.issue.label+fields.signer;
    }
   }else if(b.role==='title'){
    const rows=splitTitle(b.text,m.geo.width);
    rows.forEach((row,i)=>result.push({...b,...row,font:title,bold:false,size:22,line:700,align:'center',
     before:i===0&&d.layout==='red'?line*2:0,after:i===rows.length-1?line:0}));
    continue;
   }else if(b.field==='to'){
    Object.assign(b,{text:b.text.replace(/[：:]+$/,'')+'：',font:body,align:'left',indent:0,line});
   }else if(b.role==='signature'){
    Object.assign(b,{line,before:gov.reserve?Math.max(line*3,twips(40)-line):line,together:true});
    const previous=result.at(-1);
    if(previous?.type==='p'&&previous.text.length<100)previous.keep=true;
   }else if(['body','afterTable'].includes(b.field)){
    const part=book.outline(b.text);
    // Explicit Markdown and chapter headings are already identified by
    // the project parser. Never promote a numbered sentence by that fallback.
    const explicit=b.role==='heading'?1:b.role==='subheading'?2:0;
    const numbered=/^(?:[一二三四五六七八九十百]+[、.．]|[（(][一二三四五六七八九十百]+)/.test(b.text);
    const level=part?(part.end?0:part.level):numbered?0:explicit;
    if(part?.end&&!b.handLines&&!b.noticeKey){
     b.lead={level:part.level,end:part.end,font:part.level===1?level1:part.level===2?level2:body};
    }
    const font=level===1?level1:level===2?level2:body;
    Object.assign(b,{font,bold:level>2,strong:false,level,indent:2,align:level?'left':'both',
     before:0,after:0,line,keep:!!level,together:!!level,role:level?'heading'+level:'text'});
   }
   result.push(b);
  }
  // 28 CJK cells at 16 pt are slightly wider than 156 mm. Quantize
  // the per-character adjustment once for CSS layout and OOXML runs.
  const tracking=Math.floor(m.geo.width/columns)-320;
  for(const b of result)if(b.gov&&b.size===16){
   b.tracking=tracking;
   if(b.issue)b.issue.inset=320+tracking;
   if(b.indent===2)b.indent=(320+tracking)*2/320;
  }
  m.items=result;
  return m;
 }
 function decode(bytes,encoding='auto'){
  if(!(bytes instanceof Uint8Array)||bytes.byteLength>1024*1024)throw Error('请选择不超过 1 MB 的纯文本。');
  if(!['auto','utf-8','gb18030'].includes(encoding))throw Error('请选择 UTF-8 或 GB18030。');
  const read=name=>new TextDecoder(name,{fatal:true}).decode(bytes);
  let text,used=encoding;
  try{
   if(encoding==='auto'){
    try{text=read('utf-8');used='utf-8'}catch{used='gb18030';text=read(used)}
   }else text=read(encoding);
  }catch{throw Error('无法按所选编码完整读取，请核对源文件。')}
  if(!text.trim()||text.length>50000||/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(text))
   throw Error('仅接受不超过 5 万字的非空纯文本。');
  return {text:text.replace(/\r\n?/g,'\n'),encoding:used};
 }
 return {label,supported,available,defaults,names,normalize,apply,heading,titleLines,formatNumber,validNumber,decode,book};
})();
if(typeof module!=='undefined')module.exports=governmentFormat;
