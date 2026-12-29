// en-US drafting profiles, no assumed agency affiliation. See docs/regions/en-US.md.
const letterUS=(()=>{
 'use strict';
 const locale='en-US',tnr='Times New Roman';
 const labels={date:'Date',to:'To',from:'From',address:'Inside address',subject:'Subject',
  greeting:'Salutation',body:'Body',close:'Complimentary close',name:'Typed name and title',
  through:'Through',tags:'TAGS',ref:'Reference',attachment:'Attachment titles, one per line',
  routing:'In reply refer to',purpose:'Purpose',spacing:'Body spacing',font:'Letter font profile'};
 const options={purpose:['INFORMATION','ACTION'],spacing:['Single','Double'],font:['Times New Roman 14','Calibri 15']};
 const profiles=[
  ['block','US block letter','date address greeting body close name','General drafting preset. No federal format is implied.'],
  ['state-letter','State · routine letter','date? address greeting body close name spacing font',
   'Leave date blank unless signed today and sent directly. Use Double for fewer than eight lines. Verify the current office font directive.'],
  ['state-memo','State · internal memo','date? to through? from subject tags? ref? body attachment? spacing',
   'Omit date for signature elsewhere or central interagency dispatch. For one paragraph of eight lines or fewer use Double. Supply approved TAGS for SAS indexing.'],
  ['fhwa-memo','FHWA · routing memo','purpose date? subject routing from to body attachment?',
   'Use ACTION for a requested response. Leave date blank for executive dating. Transfer to the authorized form before routing.']
 ].map(([id,name,keys,note])=>Object.freeze({id,name,note,locale,fields:Object.freeze(keys.split(' ').map(token=>{
  const key=token.replace('?','');
  return Object.freeze({key,label:labels[key],required:!token.endsWith('?'),choices:options[key],
   multiline:['address','body','name','attachment'].includes(key)});
 }))}));
 const dateText=value=>{
  if(!value)return '';
  const d=new Date(value+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value||value.startsWith('0000'))throw Error('Invalid calendar date');
  return d.toLocaleDateString(locale,{dateStyle:'long',timeZone:'UTC'});
 };
 function model(id,data,strict=true){
  const profile=profiles.find(p=>p.id===id);
  if(!profile||!data||typeof data!=='object'||Array.isArray(data)||
    Object.keys(data).some(k=>!profile.fields.some(f=>f.key===k)))throw Error('Unknown profile or field');
  const f={};
  for(const {key,label,required,choices,multiline} of profile.fields){
   const value=Object.hasOwn(data,key)?data[key]:'';
   if(typeof value!=='string'||value.length>(key==='body'?120000:2000)||/[\ud800-\udfff]/u.test(value)||
    /[\x00-\x09\x0b\x0c\x0e-\x1f\ufffe\uffff]/u.test(value)||(!multiline&&/[\r\n]/.test(value))||
    (choices&&!choices.includes(value))||(strict&&required&&!value.trim()))throw Error('Check '+label);
   f[key]=value.replace(/\r\n?/g,'\n');
  }
  const letter=id==='state-letter',memo=id==='state-memo',fhwa=id==='fhwa-memo';
  const date=dateText(f.date),calibri=f.font==='Calibri 15';
  const face=calibri?'Calibri':tnr,size=calibri?15:letter||memo?14:12;
  const page={w:12240,h:15840,l:1440,r:1440,t:fhwa?432:memo?2520:1440,b:1440,header:memo?1440:fhwa?100:720};
  const rows=[];
  const add=(text,props={})=>{if(text)rows.push({text,...props})};
  const pair=(label,value)=>{if(value)add(value,{label,keep:true})};
  if(memo){
   add('MEMORANDUM',{right:date,keep:true,after:2});
   pair('TO',f.to);pair('THROUGH',f.through);pair('FROM',f.from);
   pair('SUBJECT',f.subject);pair('TAGS',f.tags);pair('REF',f.ref);
  }else if(fhwa){
   add('Memorandum',{bold:true,keep:true});
   add(f.subject,{purpose:f.purpose,keep:true});
   pair('Date',date);pair('From',f.from);pair('In Reply Refer To',f.routing);pair('To',f.to);
  }else{
   add(date,{center:letter,keep:true,after:letter?2:1});
   add(f.address,{keep:true});
   add(f.greeting&&!/[:,]$/.test(f.greeting)?f.greeting+':':f.greeting,{keep:true});
  }
  const paragraphs=f.body.split('\n');
  paragraphs.forEach((s,i)=>rows.push({text:s,body:true,double:f.spacing==='Double',
    keep:!!f.close&&i===paragraphs.length-1,after:s&&paragraphs[i+1]!==''?1:0}));
  if(f.close){
   add(f.close,{sign:letter,keep:true,after:3});
   add(f.name,{sign:letter});
  }
  const list=f.attachment?.split('\n').filter(s=>s.trim())||[];
  if(list.length)add((list.length===1?'Attachment':'Attachments')+':\n'+list.map((s,i)=>list.length===1?s:(i+1)+'. '+s).join('\n'));
  return {id,locale,profile,page,face,size,rows};
 }
 const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const start='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 function parts({rows,page:g,face,size,id}){
  const run=(text,bold=false,underline=false)=>'<w:r><w:rPr><w:rFonts w:ascii="'+face+'" w:hAnsi="'+face+'" w:eastAsia="'+face+'" w:cs="'+face+'"/>'+
   (bold?'<w:b/>':'')+'<w:sz w:val="'+size*2+'"/>'+(underline?'<w:u w:val="single"/>':'')+
   '<w:lang w:val="en-US"/></w:rPr><w:t xml:space="preserve">'+esc(text).replaceAll('\n','</w:t><w:br/><w:t xml:space="preserve">')+'</w:t></w:r>';
  const tab='<w:r><w:tab/></w:r>';
  const indent=id==='fhwa-memo'?2160:1800;
  function paragraph(row){
   const {text,label,right,center,sign,purpose,keep,after=1}=row;
   const tabs=label?'<w:tabs><w:tab w:val="left" w:pos="'+indent+'"/></w:tabs>':
    right?'<w:tabs><w:tab w:val="right" w:pos="9360"/></w:tabs>':'';
   const left=label?'<w:ind w:left="'+indent+'" w:hanging="'+indent+'"/>':sign?'<w:ind w:left="4680"/>':'';
   return '<w:p><w:pPr>'+(keep?'<w:keepNext/>':'')+(!row.body?'<w:keepLines/>':'')+
    '<w:widowControl/>'+tabs+'<w:suppressAutoHyphens/><w:spacing w:before="0" w:after="'+(size*24*after)+'" w:line="'+(row.double?480:240)+'" w:lineRule="auto"/>'+
    left+'<w:jc w:val="'+(center?'center':'left')+'"/></w:pPr>'+
    (label?run(label+':')+tab:'')+(purpose?run('Subject: ')+run(purpose+':',true,true)+run(' '):'')+
    run(text,row.bold)+(right?tab+run(right):'')+'</w:p>';
  }
  const sect='<w:sectPr><w:headerReference w:type="default" r:id="rId1"/><w:pgSz w:w="'+g.w+'" w:h="'+g.h+'"/>'+
   '<w:pgMar w:top="'+g.t+'" w:right="'+g.r+'" w:bottom="'+g.b+'" w:left="'+g.l+'" w:header="'+g.header+'" w:footer="720" w:gutter="0"/><w:titlePg/></w:sectPr>';
  const doc='<w:document xmlns:w="'+ns+'" xmlns:r="'+rel+'"><w:body>'+rows.map(paragraph).join('')+sect+'</w:body></w:document>';
  const fontDefaults='<w:rPr><w:rFonts w:ascii="'+face+'" w:hAnsi="'+face+'"/><w:sz w:val="'+size*2+'"/><w:lang w:val="en-US"/></w:rPr>';
  const styles='<w:styles xmlns:w="'+ns+'"><w:docDefaults><w:rPrDefault>'+fontDefaults+'</w:rPrDefault></w:docDefaults>'+
   '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>'+fontDefaults+'</w:style></w:styles>';
  const dash=id==='state-memo'?'- ':'-';
  const header='<w:hdr xmlns:w="'+ns+'"><w:p><w:pPr><w:jc w:val="center"/></w:pPr>'+run(dash)+
    '<w:fldSimple w:instr=" PAGE ">'+run('2')+'</w:fldSimple>'+run(id==='state-memo'?' -':'-')+'</w:p></w:hdr>';
  const relation=(type,target)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>';
  const content='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
   ['document','header','styles'].map((s,i)=>'<Override PartName="/word/'+s+(i===1?'1':'')+'.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'+(i?s:'document.main')+'+xml"/>').join('')+'</Types>';
  return [['[Content_Types].xml',content],['_rels/.rels',relation('officeDocument','word/document.xml')],
   ['word/document.xml',doc],['word/styles.xml',styles],['word/_rels/document.xml.rels',relation('header','header1.xml').replace('</Relationships>','<Relationship Id="rId2" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>')],['word/header1.xml',header]].map(([k,x])=>[k,start+x]);
 }
 function docx(id,data,packParts){
  if(typeof packParts!=='function')throw Error('The shared DOCX packer is unavailable.');
  return packParts(parts(model(id,data)));
 }
 return Object.freeze({locale,profiles:Object.freeze(profiles),model,docx});
})();
if(typeof module!=='undefined')module.exports=letterUS;
