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
  if(typeof letterDocumentCore!=='undefined'&&entries.some(e=>e.size>=65536))await letterDocumentCore.prepare();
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
   xf(0,0,49)+xf(1,2,0)+xf(1,3,0)+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'+
   '<dxfs count="1"><dxf><fill><patternFill><bgColor rgb="FFFFE7B3"/></patternFill></fill></dxf></dxfs></styleSheet>';
 }

 // Existing sqref metadata stays compatible. Only a bounded input window is
 // scanned for duplicates or painted for missing fields. Import checks all rows.
 const last=2001;
 const filled=r=>'LEN(TRIM(CLEAN(SUBSTITUTE(SUBSTITUTE('+r+',"　"," "),CHAR(160)," "))))>0';
 function missing(specs,end){
  const cells=[];
  specs.forEach((f,i)=>{if(f.required)cells.push(col(i)+'2:'+col(i)+last)});
  if(!cells.length)return '';
  // One relative rule for all required cells, including untouched dropdowns.
  // A blank row must never acquire a warning simply by opening the workbook.
  const first=cells[0].split(':')[0];
  const formula='AND(COUNTA($A2:$'+end+'2)>0,NOT('+filled(first)+'))';
  return '<conditionalFormatting sqref="'+cells.join(' ')+'"><cfRule type="expression" dxfId="0" priority="1">'+
   '<formula>'+escape(formula)+'</formula></cfRule></conditionalFormatting>';
 }

 // No user-supplied string is interpolated in formulas. An input has exactly
 // one validation: identity, named choice, typed value, then ordinary text.
 function rule(field,c,list,end,id,fields){
  const r=c+'2',key=field.key,format=field.format;
  const custom=(formula,tip,error)=>['custom',formula,tip,error];
  const empty='COUNTA($A2:$'+end+'2)=0';
  const check=expr=>'OR('+(field.required?empty:'ISBLANK('+r+')')+','+expr+')';
  if(key==='recordId'){
   // COUNTIF would treat "001" and "1" as equal and interpret * and ?.
   const range='$'+c+'$2:$'+c+'$'+last;
   const unique='SUMPRODUCT(--EXACT('+r+','+range+'),--(ROW('+range+')<>ROW()))=0';
   return custom(check('AND(ISTEXT('+r+'),'+filled(r)+','+unique+')'),
    '文本，保留前导零。前 '+(last-1)+' 行查重，导入时全表复核','记录 ID 需为非空文本，同一张表内不能重复。');
  }
  if(list)return ['list',list,'请从下拉列表选择','请选择列表中的值。'];
  if(['docNo','contractNo','sheet_employeeId'].includes(key)){
   return custom(check('AND(ISTEXT('+r+'),'+filled(r)+')'),'按文本填写，保留前导零','请按原件输入文本，保留前导零。');
  }
  if(format==='date'){
   const d='DATE(LEFT('+r+',4),MID('+r+',6,2),RIGHT('+r+',2))';
   return custom(check('IFERROR(AND(LEN('+r+')=10,TEXT('+d+',"yyyy-mm-dd")='+r+','+r+'<>"1900-02-29"),FALSE)'),
    formats.date,'请填写实际存在的日期，格式为 YYYY-MM-DD。');
  }
  // Free-form meeting times and service windows remain plain text.
  if(format==='text'&&['when','sheet_start','sheet_end','sheet_time'].includes(key)&&/HH:MM/.test(field.help)){
   return custom(check('IFERROR(AND(LEN('+r+')=5,TEXT(TIME(LEFT('+r+',2),RIGHT('+r+',2),0),"hh:mm")='+r+'),FALSE)'),
    '24 小时制','请填写 00:00 至 23:59 的时间。');
  }
  if(id==='catalog/户内整改日报'&&format==='number'&&(key==='month'||key==='day')){
   // Match dailyReport's yearless calendar. Check both edit orders, allow
   // leading zeroes and defer the pair check until the other cell is filled.
   const month=col(fields.findIndex(f=>f.key==='month')),day=col(fields.findIndex(f=>f.key==='day'));
   if(month&&day){
    const m='$'+month+'2',d='$'+day+'2';
    const pair='IF(OR('+m+'="",'+d+'=""),TRUE,--'+d+'<=CHOOSE(--'+m+',31,29,31,30,31,30,31,31,30,31,30,31))';
    const digits='OR(EXACT('+r+',TEXT(--'+r+',"0")),EXACT('+r+',TEXT(--'+r+',"00")))';
    const limit=key==='month'?12:31;
    const valid='IFERROR(AND(--'+r+'>=1,--'+r+'<='+limit+','+digits+','+pair+'),FALSE)';
    return custom(check(valid),'1 至 '+limit+' 的整数','请核对汇报月、日，2 月最多 29 日，小月最多 30 日。');
   }
  }
  if(format==='number'||format==='decimal'){
   // Only these models require nonnegative values. Never round the value or
   // apply currency precision to an unrelated decimal field.
   const contract=id==='catalog/项目合同';
   const money=format==='decimal'&&(contract||key==='sheet_paid'||key==='sheet_due');
   if(money){
    const rate=contract&&['tax','firstRate','paidTo'].includes(key);
    // With no separator the appended dot follows the last integer digit.
    const point='FIND(".",'+r+'&".")';
    const digits='MID(SUBSTITUTE('+r+',".","",1),ROW($A$1:$A$15),1)';
    const valid='AND('+r+'<>"",SUMPRODUCT(--ISNUMBER(FIND('+digits+',"0123456789")))=15,'+
     point+'<=13,LEFT('+r+')<>".",RIGHT('+r+')<>".",LEN('+r+')-'+point+'<=2'+(rate?',--'+r+'<=100':'')+')';
    const hint=(rate?'0 至 100':'非负数')+'，整数部分最多 12 位，小数部分最多 2 位';
    return custom(check(valid),hint,'请用半角数字填写'+hint+'。');
   }
   const unsigned=format==='number'&&(contract||/^catalog\/(户内整改日报|承接查验及整改进度汇报|工程整改进度汇报（集团版）)$/.test(id));
   let rest=unsigned?r:'MID('+r+',1+(LEFT('+r+')="-"),32767)';
   for(let n=0;n<10;n++)rest='SUBSTITUTE('+rest+','+n+',"")';
   if(format==='decimal')rest='SUBSTITUTE('+rest+',".","",1)';
   const name=unsigned?(contract?'正整数':'非负整数'):formats[format];
   const test=unsigned&&contract?'IFERROR(--'+r+'>0,FALSE)':'ISNUMBER(--'+r+')';
   const valid='AND('+test+','+rest+'="")';
   return custom(unsigned?check('AND('+r+'<>"",'+valid+')'):valid,name,'请按填写说明输入'+name+'。');
  }
  if(field.required)return custom(check(filled(r)),formats.text,'本行已有内容，请补填必填项，不能只填空格。');
  return ['textLength','32767',formats.text,'文本过长，请拆分内容。'];
 }
 function validation(fields,i,list,end,id){
  const field=fields[i];
  const c=col(i),[type,formula,description,error]=rule(field,c,list,end,id,fields);
  if(formula.length>255)throw Error('表内校验规则过长。');
  const tip=[field.required?'必填':'选填',description,field.help].filter(Boolean).join(' · ');
  const short=(s,n)=>s.slice(0,n).replace(/[\ud800-\udbff]$/,'');
  // Keep the dropdown even when required. Highlight a missing selection
  // on a started row without rejecting a completely empty row.
  const allowBlank=!field.required||type==='list';
  return '<dataValidation type="'+type+'"'+(type==='textLength'?' operator="lessThanOrEqual"':'')+
   ' allowBlank="'+(allowBlank?'1':'0')+'" showInputMessage="1" showErrorMessage="1" errorStyle="stop"'+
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
   row(2,['填写方法','只填「数据」表，从第 2 行开始。','绿色表头为必填，浅黄提示缺项','一行一条记录','前 '+(last-1)+' 行提示缺项并核对记录 ID。仅粘贴值，导入时复核全部记录。'],1,50),
   row(3,['数据列','字段名称','是否必填','输入格式','填写提示'],2)
  ];
  const lists=[],names=[],validations=[],end=col(specs.length-1);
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
   validations.push(validation(specs,i,list,end,id));
  });
  if(lists.length)notes.push(row(specs.length+4,['数据列','可选值'],2));
  const checks='<dataValidations count="'+specs.length+'">'+validations.join('')+'</dataValidations>';
  const sheets=[
   sheet(widths,header,1,missing(specs,end)+checks),
   sheet([16,36,20,26,56],notes.join('')+lists.join(''),3),
   sheet(widths,header+row(2,specs.map(f=>f.example??''),1,54),1)
  ];
  return archive(packageFiles(sheets,names),mime);
 }
 globalThis.letterBatchWorkbook=Object.freeze({create,zip:files=>archive(files,'application/zip')});
})();
