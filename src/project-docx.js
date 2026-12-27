// A project document shares the archive, fonts and OOXML primitives with the original letter.
function writeProject(m,kit){
 const {fmt,p,textP,run,font,table,imageRun,art,rels,files,links,xml,ns}=kit;
 const parts=[],width=m.geo.width;
 let bookmarkId=10000;
 function interviewField(name,value){
  const id=++bookmarkId;
  return '<w:bookmarkStart w:id="'+id+'" w:name="LA_talk_'+name+'"/>'+value+'<w:bookmarkEnd w:id="'+id+'"/>';
 }
 // Only properties from the current document live here. Repeated form cells
 // and table rows usually share two or three complete Word run styles.
 const faces=new Map();
 const face=(name,size,bold=false,color,tracking=0)=>{
  const key=name+'|'+size+'|'+(bold?1:0)+'|'+(color||'')+'|'+tracking;
  let props=faces.get(key);if(props)return props;
  props=font(name,Math.round(size*2),bold?'b':'');
  if(color)props=props.replace('000000',color);
  if(tracking)props=props.replace('<w:sz ','<w:spacing w:val="'+tracking+'"/><w:sz ');
  if(faces.size<64)faces.set(key,props);
  return props;
 };
 const song=(size,bold=false)=>face('宋体',size,bold);
 const titleFont=f=>fmt.faces.props(f,m.typography?.title),bodyFont=f=>fmt.faces.props(f,m.typography?.body);
 const empty=(keep=false)=>p('',{line:20,keep,f:song(1)});
 const body=(s,f,opts={})=>textP(s,{f,align:'center',line:340,...opts});
 const fit=w=>{
  const sum=w.reduce((a,b)=>a+b,0),out=w.map(n=>Math.round(n*width/sum));
  out[out.length-1]+=width-out.reduce((a,b)=>a+b,0);return out;
 };
 if(m.listCount){
  const left=Math.round(60*m.size),hanging=Math.round(30*m.size);
  const defs=Array.from({length:m.listCount},(_,i)=>'<w:num w:numId="'+(i+1)+'"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>');
  const level='<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0">'+
   '<w:start w:val="1"/><w:numFmt w:val="decimal"/><w:suff w:val="tab"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/>'+
   '<w:pPr><w:tabs><w:tab w:val="num" w:pos="'+left+'"/></w:tabs><w:ind w:left="'+left+'" w:hanging="'+hanging+'"/></w:pPr>'+
   bodyFont(face(m.family,m.size))+'</w:lvl></w:abstractNum>';
  files.push(['word/numbering.xml',xml+'<w:numbering '+ns+'>'+level+defs.join('')+'</w:numbering>']);
  links.push([links.length+1,'numbering','numbering.xml']);
 }
 if(m.header?.groupReport){
  const f=face(m.family,9,false,'647786');
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+textP(m.header.code,{align:'right',line:240,f})+'</w:hdr>']);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.liftPaper){
  const rs=[];
  const backdrop=imageRun(art.backdrop,m.geo.w/20,m.geo.h/20,rs,'维保通知底图')
   .replace(/<wp:inline [^>]*>/,'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>')
   .replace('<wp:docPr','<wp:wrapNone/><wp:docPr').replace('</wp:inline>','</wp:anchor>');
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+p(backdrop,{line:20,f:song(1)})+'</w:hdr>'],['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.assessment){
  const {branding,effective,code}=m.header,rs=[],small=song(10.5,true);
  const mark=branding?imageRun(art.request,92,20,rs,'北方物业'):'';
  const tab='<w:r><w:tab/></w:r>',tabs='<w:tabs><w:tab w:val="right" w:pos="'+(width-18)+'"/></w:tabs>';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="000000"/></w:pBdr>';
  const date=p(run('生效时间：'+effective,small),{align:'right',line:400,f:small});
  const number=p(mark+tab+run('文件编号：'+code,small),{line:465,border,tabs,f:small});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+date+number+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.interview){
  const {branding,effective,title,custom,pt}=m.header,rs=[],small=song(10.5,true),large=titleFont(song(pt,true));
  const mark=branding?imageRun(art.request,92,20,rs,'北方物业'):'';
  const tabs='<w:tabs><w:tab w:val="right" w:pos="'+(width-18)+'"/></w:tabs>';
  const date=effective?'<w:r><w:tab/></w:r>'+interviewField('date',run('生效时间：'+effective,small)):'';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="000000"/></w:pBdr>';
  const first=p(mark+date,{line:466,tabs,f:small});
  const second=p(interviewField(custom?'name':'auto',run(title,large)),{line:465,align:'center',border,f:large});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+first+second+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.formCode){
  const {branding,title,pt,code}=m.header,rs=[];
  const logo=branding?imageRun(art.request,99,22.5,rs,'北方物业'):'';
  const small=song(10,true),tab='<w:r><w:tab/></w:r>';
  const tabs='<w:tabs><w:tab w:val="center" w:pos="'+Math.round(width/2)+'"/><w:tab w:val="right" w:pos="'+(width-14)+'"/></w:tabs>';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="000000"/></w:pBdr>';
  const block=p(logo+tab+run(title,titleFont(song(pt,true)))+tab+run('文件编号：'+code,small),{before:360,line:520,border,tabs,f:small});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+block+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.contract){
  const {branding,watermark,code}=m.header,rs=[],annual=m.contract==='service';
  const mark=branding?imageRun(annual?art.service:art.job,annual?81:86,annual?25.5:26.25,rs,'北方物业'):'';
  // Use one floating drawing behind text in the repeating header. A normal inline picture
  // would displace the body, and adding it once per page would duplicate the image bytes.
  const background=watermark?imageRun(art.watermark,5274310/12700,7325995/12700,rs,'北方物业底纹')
   .replace(/<wp:inline [^>]*>/,'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH><wp:positionV relativeFrom="margin"><wp:align>center</wp:align></wp:positionV>')
   .replace('<wp:docPr','<wp:wrapNone/><wp:docPr').replace('</wp:inline>','</wp:anchor>')
   .replace(/(<a:blip r:embed="[^"]+")\/>/,'$1><a:lum bright="69998" contrast="-70001"/></a:blip>'):'';
  const f=face('宋体',annual?9:10.5,false,annual?'333333':'0000CC');
  const tabs='<w:tabs><w:tab w:val="right" w:pos="'+(width-12)+'"/></w:tabs>';
  const label=run(code,annual?f:font('宋体',21,'u').replace('000000','0000CC'));
  const block=p(background+mark+'<w:r><w:tab/></w:r>'+label,{line:600,tabs,f});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+block+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.request){
  const {branding,code,pt}=m.header,rs=[];
  const mark=branding?imageRun(art.request,97.5,24.5,rs,'北方物业'):'';
  const f=face(m.family,pt,false,'808070',-12);
  const tabs='<w:tabs><w:tab w:val="right" w:pos="'+(width-12)+'"/></w:tabs>';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="1" w:color="111111"/></w:pBdr>';
  const block=p(mark+'<w:r><w:tab/></w:r>'+run(code,f),{indent:branding?300:0,line:560,f,border,tabs});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+block+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.header?.notice){
  // Floating header marks stay in the margin, never in the body text flow.
  const rs=[],images=m.header.marks.map(({side,source,w,h,y,url},i)=>{
   const north=source==='north',key=source==='key';
   const draw=imageRun(north?art.record:key?art.key:url,w,h,rs,north?'北方物业':key?'金钥匙标识':'自定义页眉标识');
   return draw.replace(/<wp:inline [^>]*>/,'<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="'+i+'" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>'+
    '<wp:positionH relativeFrom="margin"><wp:align>'+side+'</wp:align></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>'+Math.round(y*12700)+'</wp:posOffset></wp:positionV>')
    .replace('<wp:docPr','<wp:wrapNone/><wp:docPr').replace('</wp:inline>','</wp:anchor>');
  }).join('');
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+p(images,{line:20,f:song(1)})+'</w:hdr>'],['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }else if(m.record){
  const {branding,code,effective}=m.header,rs=[];
  const small=song(10.5,true),label=titleFont(song(18,true));
  const mark=branding?imageRun(art.record,70.2,15.8,rs,'北方物业'):'';
  const seal=branding?imageRun(art.key,15.7,15.7,rs,'金钥匙标识'):'';
  const info=effective?body('生效时间：'+effective,small,{align:'right',line:300}):'';
  const tab='<w:r><w:tab/></w:r>';
  const name=run('会议内容记录',label);
  const no=code?run('文件编号：'+code+(seal?'  ':''),small):'';
  const tabs='<w:tabs><w:tab w:val="center" w:pos="'+Math.round(width*.435)+'"/><w:tab w:val="right" w:pos="'+(width-12)+'"/></w:tabs>';
  const border='<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="000000"/></w:pBdr>';
  const block=p(mark+tab+name+tab+no+seal,{line:465,auto:true,border,tabs,f:small,after:90});
  files.push(['word/header1.xml',xml+'<w:hdr '+ns+'>'+info+block+'</w:hdr>']);
  if(rs.length)files.push(['word/_rels/header1.xml.rels',rels(rs)]);
  links.push([links.length+1,'header','header1.xml']);
 }
 // A dispatch title can span several grid lines. Word treats those as
 // one title paragraph, so the editable number remains directly below it.
 const titleLines=[];
 for(const [index,item] of m.items.entries()){
  if(item.type==='photoLine'){
   const f=song(10),value=item.pics.map(({photo,w,h})=>imageRun(photo.url,w/20,h/20,undefined,item.label||'现场照片')).join(run(' ',f));
   parts.push(p(value,{f,align:'center',line:item.line,keep:item.keep,together:true,pageBefore:item.pageBefore}));
  }else if(item.type==='sheetPage'){
   if(item.pageBefore)parts.push(p('',{line:20,pageBefore:true,f:song(1),keep:true}));
   const rows=item.rows.map((row,i)=>{
    const cells=row.cells.map(c=>{
     const blocks=c.paras.map(b=>{
      const f=bodyFont(face('宋体',b.size,b.bold,b.color)),value=b.pics?b.pics.map(({photo,w,h})=>imageRun(photo.url,w/20,h/20,undefined,'现场照片')).join(run(' ',song(10))):run(b.text,f,b.marks);
      const tag=b.tag&&b.tag.replace(/^entries\.(\d+)\./,'r$1');
      const content=tag?interviewField('n'+bookmarkId+(b.more?'C':'F')+tag,value):value;
      return p(content,{f,align:b.align,line:b.line,before:b.before,after:b.after,left:b.left||0});
     });
     return [blocks.join(''),c.span,c.top,c.merge,c.fill];
    });
    // Word adds 1.5 pt cell padding above and below its minimum row height.
    cells.height=row.height-60;cells.repeat=i===0;return cells;
   });
   if(item.rows[0].plain)parts.push(table(item.widths,[rows.shift()],0,item.margin,true),empty(true));
   parts.push(table(item.widths,rows,0,item.margin));
   if(item.note)parts.push(body(item.note,bodyFont(song(10.5)),{align:'left',line:285,before:50}));
   else if(item===m.items[m.items.length-1])parts.push(empty());
  }else if(item.type==='form'||item.type==='grid'){
   const form=item.type==='form';
   const rows=item.rows.map((cells,i)=>{
    const row=cells.map((s,j)=>{
     if(item.groupGrid){
      const f=bodyFont(face(m.family,11.5,!i||!j,i?'253746':'FFFFFF'));
      const cell=body(s,f,{marks:item.marks?.[i]?.[j],align:'left',multiple:259,before:50,after:50,keep:!i});
      return [cell,1,false,null,!i?'38566E':i%2?'F0F4F7':'FFFFFF'];
     }
     const label=form&&j%2===0;
     const f=bodyFont(item.rateGrid?i&&i<item.subtotal?face('仿宋_GB2312',11):song(11,true):item.contract?song(12,!i):form?song(12):i?face('仿宋_GB2312',12):song(12,true));
     const span=form&&i===1&&j===1?3:1;
     const align=label?'distribute':form&&i===1||!item.rateGrid&&!form&&i&&j===1?'left':'center';
     return [body(s,f,{marks:item.marks?.[i]?.[j],align,line:form?440:340,keep:form||!i}),span];
    });
    row.height=item.heights[i];row.repeat=!form&&i===0;
    return row;
   });
   parts.push(table(item.groupGrid?item.widths:fit(item.widths),rows,0,form?88:80,!!item.groupGrid));
   if(!form)parts.push(empty());
  }else if(item.type==='contractSign'){
   const cells=item.signature.map(labels=>[labels.map((s,i)=>body(s,bodyFont(song(12,!i)),{align:'left',line:420,after:i?220:560})).join('')]);
   parts.push(table(fit([1,1]),[cells],0,24,true),empty());
  }else if(item.type==='signBox'){
   parts.push(body(item.label,bodyFont(song(12)),{line:340,align:'left',keep:true,before:60}));
   parts.push(table([width],[[[empty()]]],item.height),empty());
  }else{
   const family=item.role==='title'?titleFont:bodyFont;
   let f=family(item.underline?font(item.font,Math.round(item.size*2),'u'):face(item.font,item.size,item.bold,item.color,item.tracking));
   if(item.gov)f=f.replace(/w:(ascii|hAnsi)="[^"]+"/g,'w:$1="Times New Roman"');
   const label=item.strong&&/^[^：；。\n]{1,48}[：；]/.exec(item.text);
   const rest=item.issue?item.issue.number:label?item.text.slice(label[0].length):item.text;
   let from=label?label[0].length:0;
   const segment=(s,face)=>{
    const marks=fmt.clip(item.marks,from,from+s.length);
    from+=s.length;return run(s,face,marks);
   };
   const value=item.handLines?rest.split(/(_{4,})/).map((s,i)=>s?segment(s,i%2?song(item.size):f):'').join(''):segment(rest,f);
   const content=label?run(label[0],family(face(item.font,item.size,true,item.labelColor)),fmt.clip(item.marks,0,label[0].length))+value:value;
   const border=item.titleRule?'<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="4F81BD"/></w:pBdr>':
    item.shade?'<w:shd w:val="clear" w:fill="'+item.shade+'"/>':
    item.role==='receipt'?'<w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="444444"/></w:pBdr>':
    item.rule?'<w:pBdr><w:bottom w:val="single" w:sz="10" w:space="'+(item.gov?Math.round(item.ruleGap/20):5)+'" w:color="'+(item.gov?'FF0000':'B02024')+'"/></w:pBdr>':'';
   const style=({title:'Title',heading:'Heading1',subheading:'Heading2',heading1:'Heading1',heading2:'Heading2',heading3:'Heading3',heading4:'Heading4'})[item.role];
   const seq=parts.length+1;
   let block=content,paragraph=item;
   if(m.kind==='印发通知'&&item.gov&&item.role==='title'){
    titleLines.push(content);
    if(m.items[index+1]?.role==='title')continue;
    paragraph={...item,before:m.items[index+1-titleLines.length].before};
    block=titleLines.join('<w:r><w:br/></w:r>');
    titleLines.length=0;
   }
   if(item.gov&&Object.hasOwnProperty.call(m.gov.names,item.field)){
    // Only use internal application tags. The package properties carry the
    // complete values, including a title that spans several visual lines.
    block='<w:sdt><w:sdtPr><w:alias w:val="'+m.gov.names[item.field]+'"/><w:tag w:val="LA.gov.'+item.field+'"/>'+
     '<w:id w:val="'+(30000+seq)+'"/></w:sdtPr><w:sdtContent>'+block+'</w:sdtContent></w:sdt>';
   }
   if(item.noticeKey)block='<w:bookmarkStart w:id="'+seq+'" w:name="'+item.noticeKey+'"/>'+block+'<w:bookmarkEnd w:id="'+seq+'"/>';
   let tabs='';
   if(item.issue){
    // One paragraph with a right tab. Keep both control tags individually
    // addressable. Indent the text only, never shorten the red border.
    const {inset,label,signer,font}=item.issue;
    tabs='<w:tabs><w:tab w:val="right" w:pos="'+(width-inset)+'"/></w:tabs>';
    block+='<w:r><w:tab/></w:r>'+segment(label,f)+'<w:sdt><w:sdtPr><w:alias w:val="签发人"/><w:tag w:val="LA.gov.signer"/>'+
     '<w:id w:val="'+(60000+seq)+'"/></w:sdtPr><w:sdtContent>'+
     segment(signer,face(font,16,false,undefined,item.tracking))+'</w:sdtContent></w:sdt>';
   }
   parts.push(p(block,{...paragraph,style,f,border,tabs,indent:item.issue?.inset||Math.round(item.size*20*item.indent),hanging:item.list?Math.round(item.size*30):item.indent<0?Math.round(-item.indent*item.size*20):0}));
  }
 }
 return parts;
}
if(typeof module!=='undefined')module.exports=writeProject;
