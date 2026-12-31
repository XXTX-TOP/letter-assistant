// A local, region-scoped document variant. No global registration or implicit user data.
const letterZhTW = (() => {
  'use strict';
  const id='tw-letter', format='tw-letter/v1', locale='zh-Hant-TW', region='TW', lang='zh-TW';
  const pt=n=>Math.round(n*20), mm=n=>Math.round(n*1440/25.4);
  const page=Object.freeze({
    w:mm(210), h:mm(297), t:mm(25), b:mm(25), l:mm(25), r:mm(25),
    width:mm(210)-2*mm(25), height:mm(297)-2*mm(25), header:mm(6), footer:mm(12),
    binding:mm(15)
  });
  const sizes=Object.freeze({10:10,12:15,16:28,20:36});
  const fonts=Object.freeze({
    standard:['DFKai-SB','標楷體','BiauKaiTC','標楷體-繁','TW-Kai','教育部標準楷書'],
    substitute:['Noto Serif CJK TC','Source Han Serif TC','Songti TC','PingFang TC','Microsoft JhengHei','Noto Sans CJK TC'],
    latin:['Times New Roman','Liberation Serif','Times']
  });
  Object.values(fonts).forEach(Object.freeze);
  const sections=Object.freeze(['行文資料','主旨與內文','附件與分送','歸檔及簽署','收發地址']);
  // Numbers and postcodes are text. Labels may change without changing saved keys.
  const fields=Object.freeze([
    ['issuer','發文機關全銜',0,72,'text','只填全銜，文別自動加上。',true],
    ['recipient','受文者',0,140,'text','這一份函的實際受文者。',true],
    ['date','發文日期',0,10,'date','以西元選日，函上顯示民國紀年。',true],
    ['number','發文字號',0,96,'text','依實際核給的字號填寫，保留前導零。',true],
    ['speed','速別',0,10,'select','限期公文不填速別。',false,['普通件','速件','最速件','限期公文']],
    ['channel','製作方式',0,10,'select','電子版僅供擬稿，不執行電子交換。',false,['紙本函','電子發文函']],
    ['subject','主旨',1,600,'textarea','直接寫目的及請求，不另編號。',true],
    ['explanation','說明',1,16000,'textarea','每行一項，只有一項可直接接在段名後。'],
    ['actionLabel','末段名稱',1,10,'select','末段空白時不顯示段名。',false,['辦法','建議','擬辦','核復事項']],
    ['actions','辦理內容',1,16000,'textarea','每行一項，每兩個前置空格降一層，最多四層。'],
    ['attachments','附件',2,2400,'textarea','每行一種，寫明名稱、媒體及數量。兩種以上自動編號。請另行隨文附送檔案。'],
    ['originals','正本',2,1500,'textarea','每行一個全銜。留白時沿用受文者。'],
    ['copies','副本',2,1500,'textarea','收到附件者請註明所含附件。每行一個全銜。'],
    ['fileNo','檔號',3,36,'text','按機關分類填寫，不由發文字號推算。'],
    ['retention','保存年限',3,12,'text','依所屬機關檔案規定填寫。'],
    ['direction','行文方向',3,8,'select','依行文關係及核定授權辦理。',false,['平行文','下行文','上行文']],
    ['signature','署名文字',3,70,'text','僅輸入已核對的職銜及姓名。本文末保留實際簽署位置。'],
    ['address','發文地址',4,150,'text',''],
    ['contact','聯絡方式',4,220,'textarea','可分行填寫承辦人、電話及電子信箱。'],
    ['postcode','收件郵遞區號',4,6,'text','新件請核對 3+3 碼。舊五碼原樣保留。'],
    ['destination','收件地址',4,180,'text','需要郵寄時填寫。']
  ].map(([key,label,group,max,type,help,required=false,options])=>
    Object.freeze({key,label,group,max,type,help,required,options:options&&Object.freeze(options)})));
  function init() {
    return Object.fromEntries(fields.map(f=>[f.key,f.options?.[0] || '']));
  }
  function today(now=new Date()) {
    const day=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'});
    const parts=Object.fromEntries(day.formatToParts(now).map(x=>[x.type,x.value]));
    return [parts.year,parts.month,parts.day].join('-');
  }
  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [y,m,d]=value.split('-').map(Number);
    const date=new Date(Date.UTC(y,m-1,d));
    return date.getUTCFullYear()===y && date.getUTCMonth()===m-1 && date.getUTCDate()===d;
  }
  function displayDate(value) {
    if (!validDate(value)) return '';
    const [y,m,d]=value.split('-').map(Number);
    if (y<1912) return '';
    return '中華民國'+(y-1911)+'年'+m+'月'+d+'日';
  }
  const sample=()=>Object.assign(init(),{
    issuer:'晴灣園區設施管理處（虛構）',recipient:'青嶼園區管理中心（虛構）',
    date:'2026-12-21',number:'晴設字第1150000027號',fileNo:'0115/0420/01',retention:'5年',
    address:'示例市晴灣區步道街8號',contact:'維護組　service@example.invalid',
    subject:'請協助確認青嶼步道照明改善工程的夜間會勘時段，並於115年12月25日前回復。',speed:'限期公文',
    explanation:'西側步道2處轉角照明不均，雨後反光影響辨識。\n擬會同貴中心於夜間量測照度，位置詳附件1。',
    actions:'請勾選附件2所列的可行時段，並註明現場聯絡窗口。',
    attachments:'步道照明位置圖（PDF檔1份）\n會勘時段回復表（ODT檔1份）',
    copies:'晴灣園區設施管理處維護組（含附件1）'
  });
  const lines=text=>text.split('\n').filter(x=>x.trim());
  const fullDigits=n=>String(n).replace(/\d/g,s=>String.fromCharCode(0xff10+Number(s)));
  function numeral(n) {
    const digits='〇一二三四五六七八九';
    if (n<10) return digits[n];
    if (n<100) return (n<20?'':digits[Math.floor(n/10)])+'十'+(n%10?digits[n%10]:'');
    throw Error('單層超過99項，請改以附件列示。');
  }
  const itemPrefix=/^(?:[一二三四五六七八九十百〇]+、|\([一二三四五六七八九十百〇]+\)|[０-９]+、|\([０-９]+\))/u;
  function structured(text) {
    const raw=lines(text),explicit=raw.some(x=>itemPrefix.test(x.trim()));
    const counts=[0,0,0,0];
    let previous=-1;
    return raw.map(s=>{
      const row=s.trim();
      const depth=explicit ? (/^\([０-９]/.test(row)?3:/^[０-９]/.test(row)?2:row.startsWith('(')?1:0) :
        Math.floor(s.match(/^\s*/)[0].replace(/[\t　]/g,'  ').length/2);
      if (explicit&&!itemPrefix.test(row)) throw Error('請統一手動標號，或移除標號改用自動分項。');
      if (depth>3||depth>previous+1) throw Error('分項不可跳層，最多四層。');
      previous=depth;
      counts.fill(0,depth+1);
      const n=++counts[depth];
      const prefix=explicit?row.match(itemPrefix)[0]:[numeral(n)+'、','('+numeral(n)+')',fullDigits(n)+'、','('+fullDigits(n)+')'][depth];
      return {text:explicit?row:prefix+row,depth,width:depth%2?prefix.length-1:prefix.length};
    });
  }

  function fileRows(text) {
    const raw=lines(text).map(s=>s.trim());
    if (raw.length<2) return raw;
    return raw.map((s,i)=>{
      // Do not truncate a filename such as 1.5公尺照度分布圖 or 3.14.pdf.
      const label=/^(?:附件)?([0-9０-９]+)(?:[、：:]|[.．](?=\s))\s*/u.exec(s);
      if (label&&Number(label[1].normalize('NFKC'))!==i+1)
        throw Error('附件編號與列序不符，請核對內文及附件。');
      const name=label?s.slice(label[0].length):s;
      if (!name) throw Error('請補上附件名稱。');
      return '附件'+(i+1)+'　'+name;
    });
  }

  function canonical(input) {
    if (!input || Array.isArray(input) || typeof input!=='object' ||
        Object.keys(input).some(k=>!fields.some(f=>f.key===k))) throw Error('欄位不屬於臺灣地區的函，請先確認文種。');
    const d=init();
    for (const f of fields) {
      if (!Object.hasOwn(input,f.key)) continue;
      const value=input[f.key];
      if (typeof value!=='string' || value.length>f.max ||
          /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\uD800-\uDFFF\u202A-\u202E\u2066-\u2069]/u.test(value) ||
          (f.type!=='textarea' && /[\r\n\t]/.test(value)) ||
          (f.options && !f.options.includes(value))) throw Error(f.label+'的內容或長度不符。');
      d[f.key]=value.replace(/\r\n?/g,'\n');
    }
    return d;
  }
  function serialize(input) {
    const values=canonical(input);
    if (values.date&&!validDate(values.date)) throw Error('請檢查草稿日期。');
    return JSON.stringify({format,template:id,region,document:locale,fields:values},null,2);
  }
  function readDraft(text) {
    if (typeof text!=='string'||text.length>300000) throw Error('草稿須為小於300 KB的文字檔。');
    const d=JSON.parse(text.replace(/^\uFEFF/,''));
    if (d?.format!==format || d.template!==id || d.region!==region ||
        ![locale,lang].includes(d.document) || !d.fields || Object.keys(d).length!==5 ||
        Object.keys(d.fields).length!==fields.length) throw Error('只接受同一地區與版本的公函草稿。');
    const values=canonical(d.fields);
    if (values.date&&!validDate(values.date)) throw Error('日期無法呈現，未載入草稿。');
    return values;
  }
  function check(input) {
    const d=canonical(input), errors=[], warnings=[];
    for (const f of fields) if (f.required&&!d[f.key].trim()) errors.push({field:f.key,message:'請填寫'+f.label+'。'});
    if (d.date&&!displayDate(d.date)) errors.push({field:'date',message:'請核對日期。支援1912年起的有效日期。'});
    if (d.channel==='紙本函' && d.postcode && !/^\d{5,6}$/.test(d.postcode)) errors.push({field:'postcode',message:'請填5或6個半形數字，或留空。'});
    if (d.channel==='紙本函'&&d.postcode.length===5) warnings.push('已保留舊制五碼，寄件前請核對現行六碼。');
    if (/\n/.test(d.subject.trim()) || itemPrefix.test(d.subject.trim())) errors.push({field:'subject',message:'主旨請用單段，不分項編號。'});
    for (const key of ['explanation','actions']) {
      const entries=lines(d[key]);
      if (entries.length>1 || entries.length===1&&itemPrefix.test(entries[0].trim())) {
        try { structured(d[key]); } catch (e) { errors.push({field:key,message:e.message}); }
      }
    }
    try {fileRows(d.attachments);} catch (e) {errors.push({field:'attachments',message:e.message});}
    if (d.channel==='電子發文函' && (d.postcode||d.destination||d.signature))
      warnings.push('收件地址、郵遞區號及紙本署名只保留在草稿中，不輸出到電子函。');
    if (/\s函$/.test(d.issuer.trim())) errors.push({field:'issuer',message:'文別「函」由版面加入，請只填機關全銜。'});
    if (!d.fileNo.trim()||!d.retention.trim()) warnings.push('檔號與保存年限請依機關核定資料補齊。');
    if (d.direction==='上行文' && !d.signature.trim() && d.channel==='紙本函') warnings.push('上行文尚未填署名，發文前請核實首長職銜及姓名。');
    if (d.speed==='限期公文'&&!/期限|限期|[日號]前|日內|以前/.test(d.subject+d.actions+d.explanation)) warnings.push('限期文書不列速別，請確認內文有具體期限。');
    if (d.copies.trim()&&d.attachments.trim()&&!/含.+附件|含附件|不附|無附件/.test(d.copies)) warnings.push('請確認副本收件者是否隨附資料，並於副本欄註記。');
    if (/[０-９Ａ-Ｚａ-ｚ]/.test([d.number,d.contact,d.subject,d.address].join(''))) warnings.push('文號及內文中的數字、英文字母請核對半形。');
    if (/[\u{20000}-\u{323AF}\uE000-\uF8FF]/u.test(Object.values(d).join(''))) warnings.push('含罕用字或自訂字，請在收件端逐字核對。');
    if (d.channel==='紙本函') warnings.push('紙本如超過一頁，請核對頁碼、裝訂及騎縫章。');
    return {errors,warnings};
  }
  function facePlan(families=null,preferred='') {
    const known=Array.isArray(families);
    const has=f=>known&&families.includes(f);
    if (preferred && !fonts.standard.includes(preferred)) throw Error('無法識別指定的楷書字型。');
    const east=preferred||fonts.standard.find(has)||fonts.standard[0];
    const alternative=fonts.standard.find(has)||fonts.substitute.find(has);
    const latin=fonts.latin.find(has);
    const status=!known?'unknown':has(east)?latin===fonts.latin[0]?'available':'latin-fallback':alternative?'fallback':'missing';
    return {east,western:fonts.latin[0],preview:has(east)?east:alternative||east,latin:latin||fonts.latin[0],status};
  }
  function signatureNote(d) {
    if (d.channel==='電子發文函') return '本工具不簽署、不交換。電子行文是否免簽章，依適用規定辦理。';
    return (d.direction==='上行文'?'上行文末署首長職銜與姓名，按規定蓋職章。':'平、下行文於文末依規定蓋職銜簽字章。')+
      '如另須機關印信，請核對首頁右上方留白與權限。';
  }
  function prepare(input,{face='',strict=true}={}) {
    const d=canonical(input),{errors,warnings}=check(d);
    if (strict&&errors.length) throw Object.assign(Error(errors[0].message),{issues:errors});
    const font=facePlan(null,face).east;
    const items=[];
    function add(field,text,size=12,options={}) {
      items.push({type:'p',field,text,font,size,line:pt(sizes[size]),indent:0,left:0,
        align:'left',keep:false,together:false,before:0,after:0,...options});
    }
    const tag=(key,label,value=d[key].trim(),size=12,options={})=>{
      const n=label.length+1;
      add(key,label+'：'+value,size,{left:pt(size*n),indent:-n,...options});
    };
    const addressOffset=mm(70);
    const link={keep:true,together:true};
    add('issuer',d.issuer.trim()+'　函',20,{...link,role:'title',align:'center'});
    tag('address','地址',d.address.trim(),12,{keep:true,left:addressOffset+pt(36)});
    tag('contact','聯絡方式',d.contact.trim(),12,{left:addressOffset+pt(60)});
    if (d.channel==='紙本函' && d.postcode) add('postcode',d.postcode,12,link);
    if (d.channel==='紙本函' && d.destination.trim()) add('destination',d.destination.trim(),12,link);
    tag('recipient','受文者',d.recipient.trim(),16,{...link,before:pt(4)});
    tag('date','發文日期',displayDate(d.date),12,link);
    tag('number','發文字號',d.number.trim(),12,link);
    tag('speed','速別',d.speed==='限期公文'?'':d.speed,12,link);
    // Ordinary non-classified correspondence only. Do not solicit or save a classification.
    tag('classification','密等及解密條件或保密期限','',12,link);
    const files=errors.some(e=>e.field==='attachments')?[d.attachments]:fileRows(d.attachments);
    if (files.length<2) tag('attachments','附件',files[0]||'');
    else {
      add('attachments','附件：',12,link);
      for (const text of files) add('attachments',text,12,{left:pt(60),indent:-4});
    }
    tag('subject','主旨',d.subject.trim(),16,{before:pt(6)});
    function article(key,label) {
      const rows=lines(d[key]);
      if (!rows.length) return;
      if (rows.length===1&&!itemPrefix.test(rows[0].trim())) {tag(key,label,rows[0].trim(),16);return}
      add(key,label+'：',16,link);
      if (errors.some(e=>e.field===key)) {add(key,d[key],16);return}
      for (const {text,depth,width} of structured(d[key])) {
        add(key,text,16,{indent:-width,left:pt((1+2*depth+width)*16)});
      }
    }
    article('explanation','說明');
    article('actions',d.actionLabel);
    // Keep the end of the body with distribution and, on paper, the signature.
    items[items.length-1].keep=true;
    tag('originals','正本',lines(d.originals).map(x=>x.trim()).join('、')||d.recipient.trim(),12,{keep:true,before:pt(6)});
    tag('copies','副本',lines(d.copies).map(x=>x.trim()).join('、'),12,{keep:d.channel==='紙本函'});
    if (d.channel==='紙本函') add('signature',d.signature.trim(),16,{together:true,before:pt(10),after:pt(12)});
    // Reserve two lines for the file ID, including when the value is short.
    const fileLength=Array.from(d.fileNo.trim()).reduce((n,c)=>n+(/[0-9/.-]/.test(c)?0.55:1),0);
    const archiveWidth=Math.max(mm(52),pt((6+Math.max(Math.ceil(fileLength/2),d.retention.length))*10.5));
    const archiveGap=pt((5+fileLength)*10.5)<=archiveWidth?pt(11):0;
    return {d,m:{project:true,template:id,format,region,locale,lang,geo:page,pageStyle:'total',archiveWidth,archiveGap,
      family:font,size:16,embed:false,items,archive:[d.fileNo.trim(),d.retention.trim()]},
      errors,warnings,signatureNote:signatureNote(d)};
  }

  // Word uses its regular project writer for editable paragraphs, typography,
  // pagination settings, package relationships and ZIP. Adapt only this job.
  const xmlEscape=s=>String(s).replace(/[&<>"']/g,ch=>({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;'
  })[ch]);
  const node=typeof module!=='undefined'&&module.exports;
  function core() {
    if (node) return {make:require('../../docx.js'),writer:require('../../project-docx.js')};
    if (typeof makeDocx!=='function'||typeof writeProject!=='function'||
        typeof textMarks==='undefined'||typeof northLayout==='undefined') return null;
    return {make:makeDocx,writer:writeProject};
  }
  function wordAvailable() {
    try {return !!core();} catch {return false;}
  }
  function marginMark() {
    // Four pieces of the dotted guide and the three characters are vector/text only.
    const line=(a,b)=>'<v:line style="position:absolute;mso-position-horizontal-relative:page;'+
      'mso-position-vertical-relative:page;z-index:-1" from="42.52pt,'+a+'pt" to="42.52pt,'+b+
      'pt" strokecolor="#939393" strokeweight="0.45pt"><v:stroke dashstyle="dot"/></v:line>';
    // One shape per pict. Several readers discard all but the last shape in a run.
    return [[71,223],[240,412],[429,601],[618,771]].map(([a,b])=>
      '<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml">'+line(a,b)+'</w:pict></w:r>').join('');
  }
  function header(kit,m,first) {
    const {font,p,run,xml,ns}=kit;
    const f=font(m.family,20);
    const mark=[['裝',226],['訂',415],['線',604]].map(([s,y])=>
      p(run(s,f),{f,line:pt(12),align:'center'}).replace('<w:pPr>','<w:pPr>'+
        '<w:framePr w:w="'+pt(18)+'" w:wrap="none" w:vAnchor="page" w:hAnchor="page" w:x="'+
        (page.binding-pt(9))+'" w:y="'+pt(y)+'"/>')).join('');
    const left=page.width-m.archiveWidth;
    const block=first?
      p(marginMark()+run('檔　　號：'+m.archive[0],f),{f,left,line:pt(11),after:m.archiveGap})+
      p(run('保存年限：'+m.archive[1],f),{f,left,line:pt(11)}):
      p(marginMark(),{f,line:pt(11)});
    // Keep a normal terminal paragraph. Writer otherwise flattens the last framed character.
    return xml+'<w:hdr '+ns+'>'+block+mark+p('',{line:pt(1),f:font(m.family,2)})+'</w:hdr>';
  }
  function footer(kit,m) {
    const {font,p,run,xml,ns}=kit, f=font(m.family,20);
    const pageField=name=>'<w:fldSimple w:instr="'+name+'">'+run('1',f)+'</w:fldSimple>';
    return xml+'<w:ftr '+ns+'>'+p(run('第',f)+pageField('PAGE')+run('頁，共',f)+
      pageField('NUMPAGES')+run('頁',f),{f,line:pt(12),align:'center'})+'</w:ftr>';
  }
  async function docx(input,options={}) {
    const {m}=prepare(input,{face:options.face});
    const host=core();
    if (!host) throw Error('未載入共用 Word 引擎。可先儲存草稿。');
    let firstID,foot;
    const projectWriter=(model,kit)=>{
      const {files,links}=kit;
      const parts=host.writer(model,kit);
      for (const i of [1,2]) {
        const file='header'+i+'.xml';
        firstID=links.length+1;
        files.push(['word/'+file,header(kit,model,i===2)]);
        links.push([firstID,'header',file]);
      }
      foot=footer(kit,model);
      return parts;
    };
    const writer=host.make({esc:xmlEscape},{projectWriter,packageWriter(files){
      const fontTag='<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="'+
        m.family+'" w:cs="Times New Roman" w:hint="default"/>';
      for (const part of files) {
        const name=part[0];
        if (name==='word/footer1.xml') part[1]=foot;
        if (name==='word/document.xml') part[1]=part[1]
          .replace('<w:sectPr>','<w:sectPr><w:headerReference w:type="first" r:id="rId'+firstID+'"/>')
          .replace('<w:pgSz ','<w:footerReference w:type="first" r:id="rId2"/><w:pgSz ')
          .replace('<w:docGrid ','<w:titlePg/><w:docGrid ');
        if (name==='[Content_Types].xml') part[1]=part[1].replace('</Types>',
          '<Override PartName="/word/header2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>');
        if (/^word\/(?:document|styles|header[12]|footer1)\.xml$/.test(name)) {
          part[1]=part[1].replace(/<w:rFonts [^>]+\/>/g,fontTag)
            .replace(/<w:lang [^>]+\/>/g,'<w:lang w:val="en-US" w:eastAsia="zh-TW"/>');
        }
      }
      const main=files.find(p=>p[0]==='word/document.xml')?.[1]||'';
      if (!main.includes('<w:titlePg/>')||!main.includes('w:eastAsia="zh-TW"')||
          !main.includes('w:type="first" r:id="rId'+firstID+'"')||!foot)
        throw Error('Word 版面設定不相容，請先保留草稿。');
      return writer.packParts(files);
    }});
    return writer(m);
  }
  return Object.freeze({id,format,region,locale,lang,kind:'函',name:'公函',paper:'A4',
    fields,sections,fonts,page,sizes,init,today,displayDate,sample,check,prepare,
    serialize,readDraft,facePlan,signatureNote,docx,wordAvailable});
})();
if (typeof module!=='undefined'&&module.exports) module.exports=letterZhTW;
