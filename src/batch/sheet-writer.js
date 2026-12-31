// Browser script. Load after docx.js for its incremental documentCRC.
;(()=>{
 'use strict';
 const utf8=new TextEncoder(),MiB=1024*1024,maxBytes=512*MiB;
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
 const tooLarge=()=>new Error('压缩包过大，请分批导出。');

 // No absolute paths, aliasing on Windows/macOS, or file/directory collisions.
 function memberName(name,files,dirs){
  const unsafe=()=>{throw Error('压缩包文件名无效、重复或与目录冲突。')};
  if(typeof name!=='string'||!name||name.length>4096||
     /[\\:*?"<>|\x00-\x1f\x7f]|%(?:00|25|2e|2f|3a|5c)|[\ud800-\udfff]/iu.test(name))unsafe();
  const key=name.normalize('NFC').toLowerCase(),parts=key.split('/');
  let path='';
  for(const part of parts){
   if(!part||/[. ]$/.test(part)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/.test(part)||
      utf8.encode(part).length>255)unsafe();
   if(path)dirs.add(path);
   path=path?path+'/'+part:part;
   if(files.has(path))unsafe();
  }
  if(dirs.has(key))unsafe();
  files.add(key);
  return utf8.encode(name);
 }

 // Store-only ZIP. Build the directory as in makeDocx, retain Blob parts and
 // bound temporary reads. Snapshot mutable views before the first await.
 async function archive(files,type){
  if(!Array.isArray(files)||files.length>=65535)throw Error('请传入少于 65535 项的文件列表。');
  const names=new Set(),dirs=new Set(),entries=[];
  let total=22,dirSize=0;
  for(const {name,data} of files){
   const key=memberName(name,names,dirs);
   const blob=data instanceof Blob;
   if(!blob&&typeof data!=='string'&&!(data instanceof Uint8Array))throw TypeError('不支持的文件内容。');
   dirSize+=46+key.length;
   total+=76+key.length*2;
   if(total+(blob?data.size:data.length)>maxBytes)throw tooLarge();
   const bytes=blob?data:typeof data==='string'?utf8.encode(data):new Uint8Array(data);
   const size=blob?bytes.size:bytes.length;
   total+=size;
   if(total>maxBytes)throw tooLarge();
   entries.push({key,bytes,size});
  }
  const directory=new Uint8Array(dirSize+22),dv=new DataView(directory.buffer),parts=[];
  let pos=0,offset=0;
  for(const {key,bytes,size} of entries){
   let crc=-1;
   if(bytes instanceof Blob){
    for(let i=0;i<size;i+=MiB){
     const chunk=await bytes.slice(i,i+MiB).arrayBuffer();
     if(chunk.byteLength!==Math.min(MiB,size-i))throw Error('文件读取不完整。');
     crc=documentCRC(new Uint8Array(chunk),crc);
    }
   }else crc=documentCRC(bytes);
   const local=new Uint8Array(30+key.length),v=new DataView(local.buffer);
   v.setUint32(0,0x04034b50,true);
   v.setUint16(4,20,true);v.setUint16(6,0x800,true); // UTF-8
   v.setUint16(12,0x21,true); // deterministic DOS date 1980-01-01
   v.setUint32(14,~crc,true);v.setUint32(18,size,true);v.setUint32(22,size,true);
   v.setUint16(26,key.length,true);local.set(key,30);
   dv.setUint32(pos,0x02014b50,true);dv.setUint16(pos+4,20,true);
   directory.set(local.subarray(4,30),pos+6);
   dv.setUint32(pos+42,offset,true);directory.set(key,pos+46);
   parts.push(local,bytes);offset+=local.length+size;pos+=46+key.length;
  }
  dv.setUint32(pos,0x06054b50,true);
  dv.setUint16(pos+8,entries.length,true);dv.setUint16(pos+10,entries.length,true);
  dv.setUint32(pos+12,dirSize,true);dv.setUint32(pos+16,offset,true);
  parts.push(directory);
  return new Blob(parts,{type});
 }

 const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const pkg='http://schemas.openxmlformats.org/package/2006';
 const titles=['数据','填写说明','示范表'];
 const formats={text:'文本',date:'日期（YYYY-MM-DD）',decimal:'小数（如 12.30）',number:'整数'};
 function escape(value){
  const s=String(value??'');
  if(s.length>32767||/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\ud800-\udfff]/u.test(s))
   throw Error('样表文字过长或包含不支持的字符。');
  return s.replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1))
   .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
   .replace(/\r/g,'&#13;').replace(/\n/g,'&#10;').replace(/\t/g,'&#9;');
 }
 function col(i){
  let out='';
  for(let n=i+1;n;n=Math.floor((n-1)/26))out=String.fromCharCode(65+(n-1)%26)+out;
  return out;
 }
 // Inline strings, even for examples beginning with "=". Never place supplied
 // text in a formula. Style 1 (built-in format 49) preserves typed ID/date/amount.
 function row(n,values,style=1,height=34){
  const cells=values.map((value,i)=>{
   const s=typeof style==='function'?style(i):style;
   return '<c r="'+col(i)+n+'" s="'+s+'" t="inlineStr"><is><t xml:space="preserve">'+escape(value)+'</t></is></c>';
  });
  return '<row r="'+n+'" ht="'+height+'" customHeight="1">'+cells.join('')+'</row>';
 }
 function sheet(widths,rows,freeze,checks=''){
  const pane='<pane ySplit="'+freeze+'" topLeftCell="A'+(freeze+1)+'" activePane="bottomLeft" state="frozen"/>';
  const cols=widths.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1" style="1"/>');
  return xml+'<worksheet xmlns="'+main+'"><sheetViews><sheetView workbookViewId="0">'+pane+
   '</sheetView></sheetViews><cols>'+cols.join('')+'</cols><sheetData>'+rows+'</sheetData>'+checks+'</worksheet>';
 }
 function styles(){
  const font=bold=>'<font>'+(bold?'<b/>':'')+'<sz val="11"/><color rgb="'+(bold?'FFFFFFFF':'FF203344')+'"/><name val="Calibri"/></font>';
  const fill=color=>'<fill><patternFill patternType="solid"><fgColor rgb="'+color+'"/><bgColor indexed="64"/></patternFill></fill>';
  const xf=(font,fill,fmt)=>'<xf numFmtId="'+fmt+'" fontId="'+font+'" fillId="'+fill+
   '" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1">'+
   '<alignment vertical="center" wrapText="1" horizontal="'+(font?'center':'left')+'"/></xf>';
  return xml+'<styleSheet xmlns="'+main+'"><fonts count="2">'+font(false)+font(true)+'</fonts>'+
   '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+
   fill('FF264761')+fill('FF096962')+'</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
   '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
   '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+
   xf(0,0,49)+xf(1,2,0)+xf(1,3,0)+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
 }

 // Validate the lexical value instead of coercing a text column to a serial
 // date or a floating-point amount. References are relative to the first input.
 function rule(format,ref,list){
  if(list)return ['list',list];
  if(format==='date'){
   const d='DATE(LEFT('+ref+',4),MID('+ref+',6,2),RIGHT('+ref+',2))';
   return ['custom','IFERROR(AND(LEN('+ref+')=10,TEXT('+d+',"yyyy-mm-dd")='+ref+','+ref+'<>"1900-02-29"),FALSE)'];
  }
  if(format==='number'||format==='decimal'){
   // Strip digits and only the allowed separators. Numeric coercion alone
   // would also accept e.g. "1/2" or "5%". Keep the formula under 255 chars.
   let rest='MID('+ref+',1+(LEFT('+ref+')="-"),32767)';
   for(let d=0;d<10;d++)rest='SUBSTITUTE('+rest+','+d+',"")';
   if(format==='decimal')rest='SUBSTITUTE('+rest+',".","",1)';
   return ['custom','AND(ISNUMBER(--'+ref+'),'+rest+'="")'];
  }
  return ['textLength','32767'];
 }
 function validation(field,i,list){
  const c=col(i),[type,formula]=rule(field.format,c+'2',list);
  const tip=[field.required?'必填':'选填',list?'请从下拉列表选择':formats[field.format],field.help].filter(Boolean).join(' · ');
  const short=(s,n)=>s.slice(0,n).replace(/[\ud800-\udbff]$/,'');
  const error=list?'请选择列表中的值。':'请按填写说明输入'+formats[field.format]+'。';
  return '<dataValidation type="'+type+'"'+(type==='textLength'?' operator="lessThanOrEqual"':'')+
   ' allowBlank="'+(field.required?'0':'1')+'" showInputMessage="1" showErrorMessage="1" errorStyle="stop"'+
   ' promptTitle="'+escape(short(field.label,32))+'" prompt="'+escape(short(tip,255))+'" error="'+escape(error)+
   '" sqref="'+c+'2:'+c+'1048576"><formula1>'+escape(formula)+'</formula1></dataValidation>';
 }

 function relationships(targets){
  return xml+'<Relationships xmlns="'+pkg+'/relationships">'+targets.map(([kind,path],i)=>
   '<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+kind+'" Target="'+path+'"/>').join('')+'</Relationships>';
 }
 function packageFiles(sheets,names){
  const targets=titles.map((_,i)=>['worksheet','worksheets/sheet'+(i+1)+'.xml']);
  targets.push(['styles','styles.xml']);
  const types=xml+'<Types xmlns="'+pkg+'/content-types">'+
   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
   '<Default Extension="xml" ContentType="application/xml"/>'+
   [['sheet.main','workbook.xml'],...targets].map(([kind,path])=>'<Override PartName="/xl/'+path+
    '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+kind+'+xml"/>').join('')+'</Types>';
  const book=xml+'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><bookViews><workbookView activeTab="0"/></bookViews><sheets>'+
   titles.map((name,i)=>'<sheet name="'+name+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets>'+
   (names.length?'<definedNames>'+names.join('')+'</definedNames>':'')+'</workbook>';
  return [
   {name:'[Content_Types].xml',data:types},
   {name:'_rels/.rels',data:relationships([['officeDocument','xl/workbook.xml']])},
   {name:'xl/workbook.xml',data:book},
   {name:'xl/_rels/workbook.xml.rels',data:relationships(targets)},
   {name:'xl/styles.xml',data:styles()},
   ...sheets.map((data,i)=>({name:'xl/'+targets[i][1],data}))
  ];
 }
 async function create({id='',title='',version='',fields}){
  if(!Array.isArray(fields)||!fields.length||fields.length>16384)throw Error('样表需要 1 至 16384 个字段。');
  const specs=fields.map(f=>{
   if(typeof f?.label!=='string'||!f.label.trim())throw Error('缺少字段标题。');
   if(f.choices!=null&&!Array.isArray(f.choices))throw Error('字段选项应为列表。');
   const format=f.format||'text';
   if(!Object.prototype.hasOwnProperty.call(formats,format))throw Error('不支持的字段格式。');
   return {...f,format};
  });
  const labels=specs.map(f=>f.label);
  const widths=labels.map(label=>Math.max(18,Math.min(46,Array.from(label).length*2+6)));
  const header=row(1,labels,i=>specs[i].required?3:2,36);
  const notes=[
   row(1,['文书模板',title,'模板标识',id,'版本 '+version],2,38),
   row(2,['填写方法','只填「数据」表，从第 2 行开始。','绿色表头为必填','一行一条记录','保留原列名和顺序。粘贴时只粘贴值，编号、日期和金额按原文填写。'],1,50),
   row(3,['数据列','字段名称','是否必填','输入格式','填写提示'],2)
  ];
  const lists=[],names=[],validations=[];
  let next=specs.length+5;
  specs.forEach((f,i)=>{
   const options=f.choices||[];
   notes.push(row(i+4,[col(i),f.label,f.required?'必填':'选填',options.length?'下拉选择':formats[f.format],f.help??''],1,45));
   let list='';
   if(options.length){
    if(options.length>32767||next+options.length-1>1048576)throw Error('样表选项过多。');
    // Workbook names work across sheets and avoid the 255-character
    // inline-list limit. Commas, quotes and formula-like text remain literal.
    list='_LAChoices'+(i+1);
    const first=next;
    for(const option of options)lists.push(row(next++,[col(i),option]));
    names.push('<definedName name="'+list+'">\'填写说明\'!$B$'+first+':$B$'+(next-1)+'</definedName>');
   }
   validations.push(validation(f,i,list));
  });
  if(lists.length)notes.push(row(specs.length+4,['数据列','可选值'],2));
  const checks='<dataValidations count="'+specs.length+'">'+validations.join('')+'</dataValidations>';
  const sheets=[
   sheet(widths,header,1,checks),
   sheet([16,36,20,26,56],notes.join('')+lists.join(''),3),
   sheet(widths,header+row(2,specs.map(f=>f.example??''),1,54),1)
  ];
  return archive(packageFiles(sheets,names),mime);
 }
 globalThis.letterBatchWorkbook=Object.freeze({create,zip:files=>archive(files,'application/zip')});
})();
