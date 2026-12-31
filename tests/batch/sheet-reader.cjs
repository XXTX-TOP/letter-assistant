'use strict';
// Hosted: node tests/batch/sheet-reader.cjs chrome
// A tiny, entirely synthetic ZIP. Independent CRC and DEFLATE via Node 22+.
const assert=require('node:assert/strict'),z=require('node:zlib');
const fs=require('node:fs'),path=require('node:path');
function zip(files,opts){
 const chunks=[],index=[];
 let offset=0;
 for(const [key,value] of Object.entries(files)){
  const name=Buffer.from(key),data=Buffer.from(value),method=opts.stored?0:8;
  const packed=method?z.deflateRawSync(data):data;
  const local=Buffer.alloc(30),entry=Buffer.alloc(46);
  local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);
  local.writeUInt16LE((opts.encrypted?1:0)|(opts.descriptor?8:0),6);
  local.writeUInt16LE(method,8);
  local.writeUInt32LE((z.crc32(data)+(opts.crc===key?1:0))>>>0,14);
  local.writeUInt32LE(packed.length,18);
  local.writeUInt32LE(opts.claim??data.length,22);
  local.writeUInt16LE(name.length,26);
  entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);
  local.copy(entry,6,4,30);entry.writeUInt32LE(offset,42);
  const descriptor=opts.descriptor?Buffer.concat([Buffer.from([80,75,7,8]),local.subarray(14,26)]):Buffer.alloc(0);
  if(opts.descriptor)local.fill(0,14,26);
  chunks.push(local,name,packed,descriptor);
  index.push(entry,name);
  offset+=local.length+name.length+packed.length+descriptor.length;
 }
 const footer=Buffer.alloc(22),dir=Buffer.concat(index);
 footer.writeUInt32LE(0x06054b50);
 footer.writeUInt16LE(index.length/2,8);footer.writeUInt16LE(index.length/2,10);
 footer.writeUInt32LE(dir.length,12);footer.writeUInt32LE(offset,16);
 return Buffer.concat([...chunks,dir,footer]);
}
function sample(o={}){
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const pkg='http://schemas.openxmlformats.org/package/2006/';
 const links=rows=>'<Relationships xmlns="'+pkg+'relationships">'+rows.map(([id,type,target,extra=''])=>
  '<Relationship Id="'+id+'" Type="'+rel+'/'+type+'" Target="'+target+'" '+extra+'/>').join('')+'</Relationships>';
 const inline=s=>'<c t="inlineStr"><is><t xml:space="preserve">'+s+'</t></is></c>';
 const titles=['编号','房号','空列','日期','金额','已核','公式','缓存','异常'];
 const row2='<row r="2"><c t="s"><v>0</v></c><c s="1"><v>7</v></c>'+
  '<c r="D2" s="2"><v>'+(o.serial??1)+'</v></c><c s="3"><v>1234567890.00300</v></c>'+
  '<c t="b"><v>1</v></c><c><f t="array" ref="G2:H2">1+2</f><v>3</v></c>'+
  '<c><v>3</v></c><c t="e"><v>#REF!</v></c></row>';
 const rows=o.rows??(row2+'<row r="4">'+inline('  0004  ')+inline('=1+2')+'</row>');
 const data='<worksheet xmlns="'+ns+'"><sheetData><row r="1">'+(o.header??titles.map(inline).join(''))+
  '</row>'+rows+'</sheetData>'+(o.rows?'':'<mergeCells><mergeCell ref="B4:C4"/></mergeCells>')+'</worksheet>';
 return zip({
  '[Content_Types].xml':'<Types xmlns="'+pkg+'content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
  '_rels/.rels':links([['r','officeDocument','xl/workbook.xml']]),
  'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><workbookPr date1904="'+(o.epoch??1)+'"/>'+
   '<sheets><sheet name="使用说明" sheetId="1" r:id="intro"/><sheet name="'+(o.name??'数据')+
   '" sheetId="2" r:id="biz"/><sheet name="示例" sheetId="3" r:id="demo"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':links([['intro','worksheet','worksheets/sheet1.xml'],['demo','worksheet','worksheets/sheet2.xml'],
   ['biz','worksheet',o.target??'/xl/worksheets/sheet3.xml',o.mode],['ss','sharedStrings','sharedStrings.xml'],['st','styles','styles.xml'],
   ['ext','externalLink','https://example.invalid/never','TargetMode="External"']]),
  'xl/sharedStrings.xml':'<sst xmlns="'+ns+'"><si><r><t>00</t></r><rPh sb="0" eb="1"><t>忽略</t></rPh><r><t>12</t></r></si></sst>',
  'xl/styles.xml':'<styleSheet xmlns="'+ns+'"><numFmts><numFmt numFmtId="164" formatCode="00000"/>'+
   '<numFmt numFmtId="165" formatCode="yyyy-mm-dd"/></numFmts><cellXfs><xf/><xf numFmtId="164"/>'+
   '<xf numFmtId="165"/><xf numFmtId="4"/></cellXfs></styleSheet>',
  'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><sheetData><row>'+inline('说明')+'</row></sheetData></worksheet>',
  'xl/worksheets/sheet2.xml':'<worksheet xmlns="'+ns+'"><sheetData><row>'+inline('示例')+'</row></sheetData></worksheet>',
  'xl/worksheets/sheet3.xml':o.xml??data,...o.extra
 },o);
}
function scripts(){
 const read=file=>fs.readFileSync(path.resolve(__dirname,'../../src',file),'utf8');
 const doc=read('docx.js'),crc=doc.slice(doc.indexOf('let documentCrcTable;'),doc.indexOf('let documentCompression;'));
 assert(crc.includes('function documentCRC('));
 return [read('vendor/inflate.js'),crc,read('batch/sheet-reader.js')].join('\n;\n');
}
function verify(result){
 assert.equal(result.sheets.length,1);
 const [{name,headers,rows}]=result.sheets;
 assert.equal(name,'数据');
 assert.equal(headers[0],'编号');
 assert.equal(headers.length,9);
 assert.deepEqual(rows.map(r=>r.line),[2,4]);
 assert.deepEqual(rows[0].cells,['0012','00007','','1904-01-02','1234567890.00300','TRUE','','','']);
 assert.match(rows[0].issues.join(','),/公式/);
 assert.match(rows[0].issues.join(','),/错误/);
 assert.deepEqual(rows[1].cells,['  0004  ','=1+2',...Array(7).fill('')]);
 assert.match(rows[1].issues.join(','),/合并/);
 assert.match(result.warnings.join(','),/外部/);
}
module.exports={sample,scripts,verify};
async function hosted(){
 require('../hosted-only.cjs');
 const {chromium}=require('playwright-core');
 const browser=await chromium.launch({headless:true,channel:process.argv[2]||'chrome'});
 try{
  const page=await browser.newPage(),network=[];
  await page.route('**/*',r=>{network.push(r.request().url());return r.abort()});
  await page.addScriptTag({content:scripts()});
  const read=(o={},options={},name='合成.xlsx')=>page.evaluate(async ({b64,options,name})=>{
   const file=new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],name);
   return globalThis.letterBatchReader.read(file,options);
  },{b64:sample(o).toString('base64'),options,name});
  verify(await read());
  verify(await read({stored:true}));
  verify(await read({descriptor:true}));
  const first=async o=>(await read(o)).sheets[0].rows[0];
  assert.equal((await first({epoch:1,serial:0})).cells[3],'1904-01-01');
  assert.equal((await first({epoch:0,serial:59})).cells[3],'1900-02-28');
  assert.equal((await first({epoch:0,serial:61.5})).cells[3],'1900-03-01 12:00:00');
  assert.match((await first({epoch:0,serial:60})).issues.join(','),/日期/);
  assert.equal((await read({name:'业务'})).sheets[0].name,'业务');
  const spill=await read({rows:'<row r="2"><c><f t="array" ref="A2:A3">1</f><v>1</v></c></row>'+
   '<row r="3"><c><v>2</v></c><c><v>9.00</v></c></row>'});
  assert.deepEqual(spill.sheets[0].rows[1].cells.slice(0,2),['','9.00']);
  assert.match(spill.sheets[0].rows[1].issues.join(','),/公式/);
  const rows=Array.from({length:1201},(_,i)=>'<row r="'+(i+2)+'"><c><v>'+i+'</v></c></row>').join('');
  const big=(await read({rows})).sheets[0];
  assert.equal(big.rows.length,1201);
  assert.equal(big.rows.at(-1).cells[0],'1200');
  await assert.rejects(read({rows},{maxRows:1000}),/行数/);
  for(const [opts,reason] of [
   [{name:'说明'},/数据表/],[{target:'../outside.xml'},/结构/],
   [{mode:'TargetMode="External"',target:'https://example.invalid/a'},/数据表/],
   [{extra:{'xl/vbaProject.bin':'dummy'}},/宏/],[{extra:{'../escape':'x'}},/路径/],
   [{encrypted:true},/加密/],[{crc:'xl/worksheets/sheet2.xml'},/CRC/],
   [{claim:12*1024*1024},/过大/],[{xml:'<!DOCTYPE worksheet><worksheet/>'},/声明/],
   [{xml:'<broken>'},/结构/],[{header:'<c><f>1</f><v>1</v></c>'},/表头/],
   [{rows:'<row r="2"><c r="A2"/><c r="A2"/></row>'},/重复/]
  ])await assert.rejects(read(opts),reason);
  await assert.rejects(read({}, {},'合成.xlsm'),/xlsx/);
  assert.deepEqual(network,[]);
  console.log('PASS browser XLSX reader, 1201 rows, safety boundaries and no network');
 }finally{await browser.close()}
}
if(require.main===module)hosted().catch(e=>{console.error(e);process.exitCode=1});
