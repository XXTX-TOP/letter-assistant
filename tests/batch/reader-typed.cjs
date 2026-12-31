'use strict';
// node tests/batch/reader-typed.cjs on GitHub-hosted Linux. Same ZIP fixture and real reader as sheet-reader.cjs.
const assert=require('node:assert/strict');
const {sample,scripts}=require('./sheet-reader.cjs');
function fixture(epoch){
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const custom=['00000','yyyy-mm-dd hh:mm:ss','0.00;[Red](0.00%);0','0.00E+00','0"%"'];
 const styles='<styleSheet xmlns="'+ns+'"><numFmts>'+custom.map((s,i)=>
  '<numFmt numFmtId="'+(164+i)+'" formatCode="'+s.replace(/"/g,'&quot;')+'"/>').join('')+
  '</numFmts><cellXfs>'+[0,164,165,166,167,168,9,11,20,48,49].map(id=>'<xf numFmtId="'+id+'"/>').join('')+
  '</cellXfs></styleSheet>';
 const text=s=>'<c t="inlineStr"><is><t>'+s+'</t></is></c>';
 const n=(v,s=0)=>'<c s="'+s+'"><v>'+v+'</v></c>';
 const header=['文本编号','数字编号','补零','金额','文本金额','比例','指数','长数','日期','时间','布尔','稀疏','公式','缓存'].map(text).join('');
 const rows='<row r="2">'+[
  text('00012345678901234567'),n('123',10),n(7,1),n('12.300'),text('￥0012.30'),
  n('0.25',6),n('1.200E+16'),n('1234567890123456'),n('61.5',2),n('0.375',8),
  '<c t="b"><v>0</v></c>','<c r="M2"><f t="array" ref="M2:N2">1+2</f><v>3</v></c>',n(3)
 ].join('')+'</row><row r="3">'+[
  '<c t="s"><v>0</v></c>',n('123456789012345'),n('00002',1),n('-0.001234567890123456'),
  text('1.23E+16'),n('-0.12',3),n('1200',4),n('15',5),n(60,2),n(59,2),
  '<c t="d"><v>2024-02-29T00:00:01Z</v></c>',n('25',7),n('2',9)
 ].join('')+'</row>';
 return sample({epoch,header,rows,extra:{'xl/styles.xml':styles}});
}
function verify(result,epoch){
 const [a,b]=result.sheets[0].rows;
 assert.deepEqual(a.cells,['00012345678901234567','123','00007','12.300','￥0012.30','0.25','1.200E+16','1234567890123456',
  epoch?'1904-03-02 12:00:00':'1900-03-01 12:00:00','09:00:00','FALSE','','','']);
 assert.deepEqual(a.kinds,['text','number','padded','number','text','percent','scientific','number','date','time','boolean','empty','formula','formula']);
 assert.deepEqual(b.cells,['0012','123456789012345','00002','-0.001234567890123456','1.23E+16','-0.12','1200','15',
  epoch?'1904-03-01':'60',epoch?'1904-02-29':'1900-02-28','2024-02-29T00:00:01Z','25','2','']);
 assert.deepEqual(b.kinds,['text','number','padded','number','text','percent','scientific','number','date','date','date','scientific','scientific','empty']);
 const has=(row,col,s)=>row.issues.some(m=>m.startsWith('第'+col+'列：')&&m.includes(s));
 assert.ok(has(a,6,'百分比')&&has(a,7,'科学计数')&&has(a,7,'精度')&&has(a,8,'精度')&&has(a,9,'时间'),a.issues.join());
 assert.ok(has(b,4,'精度')&&has(b,6,'百分比')&&has(b,7,'科学计数')&&has(b,11,'时间')&&
  has(b,12,'科学计数')&&has(b,13,'科学计数'),b.issues.join());
 assert.equal(has(b,9,'日期'),!epoch);
 assert.ok(!has(a,1,'')&&!has(a,4,'')&&!has(a,10,'')&&!has(b,2,'')&&!has(b,5,'')&&!has(b,8,''));
 assert.match(a.issues.join(),/公式范围/);
 assert.match(result.warnings.join(),/百分比/);
}
async function hosted(){
 require('../hosted-only.cjs');
 if(process.platform!=='linux'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Use hosted Linux');
 const {chromium}=require('playwright-core');
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 try{
  const page=await browser.newPage({offline:true});
  await page.addScriptTag({content:scripts()});
  for(const epoch of [0,1]){
   const result=await page.evaluate(b64=>letterBatchReader.read(new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],'typed.xlsx')),
    fixture(epoch).toString('base64'));
   verify(result,epoch);
  }
  console.log('PASS typed XLSX cells, numeric precision, formula ranges and both Excel epochs');
 }finally{await browser.close()}
}
module.exports={fixture,verify};
if(require.main===module)hosted().catch(error=>{console.error(error);process.exitCode=1});
