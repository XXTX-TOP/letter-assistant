// Explicit opt-in. No registration in mainland defaults or the shared draft store.
const hkLetter=(()=>{
 const id='HK/official-correspondence/3.2021-01/zh-Hant/horizontal';
 const verticalId=id.replace('horizontal','vertical');
 const locale=Object.freeze({region:'HK',document:'zh-Hant-HK',paper:'A4'});
 const name='香港政府公函 · 繁體中文 · 第三版（2021.01）';
 const scenes=Object.freeze({
  individual:'致個別市民',organisation:'致公營或私營機構',internal:'致公務員同事',
  joint:'回覆聯署人或聯署機構',emailReply:'公務電郵草擬',department:'致政府部門',mainland:'致內地政府單位或機構'
 });
 const hints={
  individual:'通訊姓名連稱謂填寫。上款一般用姓氏加稱謂，短函可不設標題。',
  organisation:'按地址、機構及職銜、姓名稱謂排列。上款選用與本函有關的稱謂。',
  internal:'內部派遞可省地址及機構名稱。請清楚列明組別、職銜或姓名。',
  department:'請核對收件部門與經辦人。經內部收發系統派遞時，信封可省地址。',
  joint:'如來信已指定聯絡人，直接回覆該人。否則可按回郵地址及聯署次序選代表，同姓者宜寫全名。機構聯署可在末段請代表轉達並列其他機構。',
  emailReply:'電郵草擬稿。姓名欄填收件地址，電郵欄填寄件地址，副本列於頁首，附件請在正文說明。只供複製，不傳送、不加徽號。內部短郵可酌情省略上款。',
  mainland:'格式可按對象選用。郵編列在地址後，右下款宜列發文機關全稱與首長職銜。請另核簽署和印章位置。'
 };
 const fields={
  department:'發信部門',english:'部門英文名稱',office:'發信地址或網址',reference:'本函檔號',reply:'來函檔號',
  phone:'電話',fax:'傳真',email:'電郵',classification:'密級',delivery:'送遞方式',
  address:'收信地址',postal:'郵政編碼',organisation:'機構或組別',position:'職銜',recipient:'姓名及稱謂',
  salute:'上款',title:'標題',body:'正文',greeting:'另段祝頌',officeTitle:'署名職銜（代行時填首長職銜）',
  signer:'署名人或代行人',attachments:'附件清單',copies:'副本受文人及備註',archive:'副本存檔號',date:'發函日期'
 };
 const options={
  orientation:{horizontal:'橫式',vertical:'直式短函'},latin:{'Times New Roman':'Times New Roman',Arial:'Arial','Liberation Serif':'Liberation Serif'},
  scene:scenes,font:{'PingFang HK':'蘋方－香港','MingLiU_HKSCS':'細明體 HKSCS','Noto Serif CJK HK':'Noto Serif CJK HK','Noto Sans CJK HK':'Noto Sans CJK HK','Songti TC':'宋體－繁（macOS）',MingLiU:'細明體（Windows）','Noto Serif CJK TC':'思源宋體（Noto Serif CJK TC）'},titleStyle:{bold:'粗體',underline:'底線'},numbering:{off:'不編段次',on:'由第二段起編號'},
  signing:{direct:'本人',delegate:'授權代行'},dateStyle:{han:'漢字',arabic:'阿拉伯數字'},
  opening:{'收啓':'收啓','啓':'啓','台啓':'台啓'},enclosed:{list:'逐件列明或無附件',brief:'只註明連附件'}
 };
 const lines=s=>s.split('\n').map(t=>t.trim()).filter(Boolean);
 function blank(scene='individual'){
  return {standard:id,...Object.fromEntries(Object.keys(fields).map(k=>[k,''])),
   ...Object.fromEntries(Object.entries(options).map(([k,v])=>[k,Object.keys(v)[0]])),scene};
 }
 function normalize(raw){
  if(!raw||raw.standard!==(raw.orientation==='vertical'?verticalId:id))throw Error('請選用本版香港公函草稿。');
  const d=blank();
  for(const k of Object.keys(raw)){
   const v=raw[k];
   if(!Object.hasOwn(d,k)||typeof v!=='string'||v.length>(k==='body'?60000:3000)||
      /[\u0000-\u0009\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.test(v)||
      (options[k]&&!Object.hasOwn(options[k],v)))throw Error('欄位或選項無效。');
   const multi=['body','address','office','attachments','copies'].includes(k);
   if(!multi&&(/[\r\n]/.test(v)||v.length>200))throw Error('單行欄位過長或含換行。');
   d[k]=v.replace(/\r\n?/g,'\n');
  }
  if(d.date&&(!/^[1-9]\d{3}-\d\d-\d\d$/.test(d.date)||!Number.isFinite(Date.parse(d.date))||
     new Date(d.date).toISOString().slice(0,10)!==d.date))throw Error('請核對發函日期。');
  if(d.orientation==='vertical'&&(d.dateStyle!=='han'||d.numbering!=='off'||d.titleStyle!=='bold'))throw Error('直式短函須用漢字日期、無段次及粗體標題。');
  return d;
 }
 function dateText(d){
  if(!d.date)return '';
  const [y,m,day]=d.date.split('-'),h='零一二三四五六七八九';
  const number=n=>n<10?h[n]:(n<20?'':h[Math.floor(n/10)])+'十'+(n%10?h[n%10]:'');
  return d.dateStyle==='han'?[...y].map(n=>h[n]).join('')+'年'+number(+m)+'月'+number(+day)+'日':
   y+'年'+Number(m)+'月'+Number(day)+'日';
 }
 function address(d){
  return [...lines(d.address),d.scene==='mainland'?d.postal:'',d.organisation,d.position,d.recipient].map(s=>s.trim()).filter(Boolean);
 }
 function envelope(raw){
  const d=normalize(raw),a=address(d);
  if(d.scene==='emailReply')return '';
  if(!d.recipient.trim()&&!d.position.trim()&&!d.organisation.trim())return '';
  return a.join('\n')+'　'+d.opening;
 }
 function check(d){
  if(d.scene==='emailReply'){
   if(![d.recipient,d.email].every(v=>/^[^\s@]+@[^\s@]+$/.test(v)))throw Error('請填寫寄件人及收件人的電郵地址。');
   if(![d.recipient,d.email,d.title,d.body,d.officeTitle,d.signer,d.department].every(x=>x.trim()))throw Error('請填妥電郵收件人、寄件人、標題、正文及署名資料。');
   return;
  }
  if(d.scene==='joint'&&!d.recipient.trim()&&!d.organisation.trim())throw Error('請填寫聯署代表或收信機構。');
  const required=['department','reference','salute','body','officeTitle','signer','date'];
  if(d.scene==='individual'){
   required.push('recipient');
   if(d.orientation!=='vertical')required.push('address');
  }
  if(/^[：:]+$/.test(d.salute.trim()))throw Error('請填寫上款稱謂。');
  if(['department','mainland','organisation'].includes(d.scene))required.push('organisation');
  if(d.scene==='internal'&&!d.position.trim())required.push('recipient');
  const missing=required.filter(k=>!d[k].trim()).map(k=>fields[k]);
  if(missing.length)throw Error('匯出前請填寫　'+missing.join('、'));
  if(d.scene!=='mainland'&&d.postal.trim())throw Error('轉換場景後，請將郵編併入地址或清空郵編。');
  if(d.enclosed==='brief'&&d.attachments.trim())throw Error('已填附件清單，請改選逐件列明或清空清單。');
 }
 function model(raw,final=false,asset=null){
  const d=normalize(raw);
  if(final)check(d);
  const items=[],font=d.font,size=13;
  function add(field,text,opts={}){
   if(text.trim())items.push({type:'p',field,text:text.trim(),font,size,indent:0,line:440,
    align:'left',before:0,after:0,...opts});
  }
  const small={size:11,line:330},center={align:'center'},right={align:'right'};
  if(d.scene==='emailReply'){
   if(asset||d.orientation!=='horizontal')throw Error('公務電郵只用普通橫式，請先切回普通公函。');
   if(d.email)add('email','寄件人：'+d.email,small);
   if(d.recipient)add('recipient','收件人：'+d.recipient,small);
   if(d.copies.trim())add('copies','副本送：'+lines(d.copies).join('、'),small);
   if(d.title)add('title','標題：'+d.title,{bold:true,keep:true,after:440});
  }else{
   add('classification',d.classification,{...center,bold:true,keep:true});
   add('delivery',d.delivery,{...right,...small,keep:true});
   add('department',d.department,{...center,bold:true,size:17,line:510,keep:true});
   add('english',d.english,{...small,...center,keep:true});
   for(const s of lines(d.office))add('office',s,{...small,...center});
   for(const k of ['reference','reply'])if(d[k].trim())add(k,fields[k]+'　'+d[k],small);
   const contact=['phone','fax','email'].filter(k=>d[k].trim()).map(k=>fields[k]+'　'+d[k]).join('　　');
   add('contact',contact,{...right,...small});
  }
  const mail=d.scene==='emailReply',vertical=d.orientation==='vertical';
  let mast=null;
  if(asset||vertical){
   if(asset&&(typeof asset.url!=='string'||asset.url.length>700000||!/^data:image\/gif;base64,R0lGOD[dl][A-Za-z0-9+/]+=*$/.test(asset.url)||
      !Number.isFinite(asset.ratio)||Math.abs(asset.ratio-1)>.05))throw Error('信箋圖像無效。');
   const take=(...keys)=>items.filter(x=>keys.includes(x.field)).map(x=>x.text);
   mast={top:take('classification','delivery'),left:take('department','english'),right:take('office'),
    refs:take('reference','reply'),contacts:['phone','fax','email'].filter(k=>d[k].trim()).map(k=>fields[k]+'　'+d[k]),
    url:asset?.url,w:48*Math.min(1,asset?.ratio||1),h:48/Math.max(1,asset?.ratio||1)};
   items.length=0;
  }
  if(!mail)address(d).forEach((s,i)=>add('address',s,{line:370,before:i?0:220,keep:true}));
  if(d.salute.trim())add('salute',d.salute.trim().replace(/[：:]+$/,'')+'：',{before:180,keep:true});
  if(!mail)add('title',d.title,{...center,bold:d.titleStyle==='bold',underline:d.titleStyle==='underline',before:90,after:100,keep:true,together:true});
  const paragraphs=lines(d.body);
  if(final&&(vertical||d.numbering==='on')&&paragraphs.some(s=>/^\d+(?:[.．](?!\d)|、)/.test(s)))throw Error('正文已有段次，請先核對段落編號及方向。');
  let cursor=0;
  paragraphs.forEach((s,i)=>{
   const numbered=d.numbering==='on'&&i>0;
   const start=d.body.indexOf(s,cursor);cursor=start+s.length;
   // A reference number occupies the indent; it must not push the text
   // another two characters to the right. The tab is generated, never input.
   const tabs=numbered?'<w:tabs><w:tab w:val="left" w:pos="'+(size*40)+'"/></w:tabs>':'';
   add('body',numbered?String(i+1)+'.\t'+s:s,{align:'both',indent:numbered?0:2,flow:true,after:mail?440:100,tabs,offset:start});
  });
  add('greeting',d.greeting,{indent:2,keep:true});
  if(mail){
   add('department',d.department,{keep:true});
   add('officeTitle',d.officeTitle,{keep:true});
   add('signer',d.signing==='delegate'&&d.signer?'（'+d.signer+'　代行）':d.signer);
   for(const k of ['phone','fax'])if(d[k])add(k,fields[k]+'　'+d[k],small);
  }else{
   add('officeTitle',d.officeTitle,{...right,before:240,keep:true});
   add('signer',d.signer.trim()&&d.signing==='delegate'?'（'+d.signer.trim()+'　代行）':d.signer,{...right,together:true,after:160});
   if(d.enclosed==='brief')add('attachments','連附件',small);
   else lines(d.attachments).forEach((s,i)=>add('attachments',i?s:'附件：'+s,{...small,left:i?660:0}));
   lines(d.copies).forEach((s,i)=>add('copies',i?s:'副本送：'+s,{...small,left:i?880:0}));
   if(d.archive.trim())add('archive','副本存：'+d.archive,small);
   if(d.date&&items.length)items.at(-1).keep=true;
   add('date',dateText(d),{before:160});
  }
  const t=mast?1248+3000+mast.top.length*300:1248;
  return {project:true,kind:d.standard,latin:d.latin,vertical,mast,geo:{w:11906,h:16838,width:9410,t,b:1248,l:1248,r:1248,header:mast?1248:480,
   footer:480,printTop:t,safeBottom:1248},family:font,size,items,embed:false,pageStyle:'none'};
 }
 const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
 function header(m,k){
  const h=m.mast,rs=[],f=k.font(m.family,21);
  const parts=(rows,align)=>rows.length?rows.map(t=>k.textP(t,{f,align,line:300})).join(''):'<w:p/>';
  const center=h.url?k.p(k.imageRun(h.url,h.w,h.h,rs,'信箋圖案'),{f,align:'center',line:1100}):'<w:p/>';
  const block=h.top.map(t=>k.textP(t,{f,align:'center',line:300})).join('')+
   k.table([3905,1600,3905],[[[parts(h.left,'left')],[center],[parts(h.right,'right')]]],1200,0,true)+
   k.table([4705,4705],[[[parts(h.refs,'left'),1,true],[parts(h.contacts,'right'),1,true]]],0,0,true);
  k.files.push(['word/header1.xml',k.xml+'<w:hdr '+k.ns+'>'+block+'</w:hdr>']);
  if(rs.length)k.files.push(['word/_rels/header1.xml.rels',k.rels(rs).replace('image1.jpeg','image1.gif')]);
  k.links.push([k.links.length+1,'header','header1.xml']);
 }
 function writer(factory,projectWriter){
  return (raw,asset=null)=>{
   const modelled=model(raw,true,asset);
   const engine=factory({esc},{projectWriter:(m,k)=>{
    if(m.mast)header(m,k);
    return projectWriter(m,k);
   },packageWriter:files=>{
    for(const entry of files){
     if(entry[0]==='word/media/image1.jpeg'&&asset)entry[0]='word/media/image1.gif';
     if(entry[0]==='[Content_Types].xml'&&asset)entry[1]=entry[1].replace('<Default ','<Default Extension="gif" ContentType="image/gif"/><Default ');
     if(['word/document.xml','word/header1.xml','word/styles.xml'].includes(entry[0]))
      entry[1]=entry[1].replaceAll('w:eastAsia="zh-CN"','w:eastAsia="zh-HK"').replaceAll('w:val="en-US"','w:val="en-GB"')
       .replace(/<w:rFonts [^>]*\/>/g,()=>'<w:rFonts w:ascii="'+modelled.latin+'" w:hAnsi="'+modelled.latin+'" w:eastAsia="'+modelled.family+'" w:cs="'+modelled.latin+'"/>');
    }
    const document=files.find(([path])=>path==='word/document.xml');
    document[1]=document[1].replace(/(<w:t xml:space="preserve">\d+\.)\t/g,'$1</w:t><w:tab/><w:t xml:space="preserve">');
    if(modelled.mast)document[1]=document[1].replace('<w:headerReference w:type="default"','<w:headerReference w:type="first"')
     .replace('<w:docGrid','<w:titlePg/>'+(modelled.vertical?'<w:textDirection w:val="tbRl"/>':'')+'<w:docGrid');
    return engine.packParts(files);
   }});
   return engine(modelled);
  };
 }
 return Object.freeze({id,verticalId,locale,name,fields,options,hints,blank,normalize,model,envelope,writer,esc});
})();
if(typeof module!=='undefined')module.exports=hkLetter;
