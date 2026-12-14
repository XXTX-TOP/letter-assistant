// This is the membership digest of the sorted, pre-index 1.6.1 character
// repertoire, independent of how the current table was generated.
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const makeDocx=require('../src/docx.js'),letter=require('../src/letter.js');
const extra=require('../src/extra.json'),has=makeDocx.coverage(extra);
// Assert transfer content without timing the runner. Reusing a worker must
// preserve earlier art even after switching between two contract types.
const known=new Set(),read=m=>Object.keys(makeDocx.artwork({project:true,...m},s=>s,known));
assert.deepEqual(read({}),[]);
assert.deepEqual(read({project:false}),['logo','color']);
assert.deepEqual(read({project:false}),[]);
assert.deepEqual(read({contract:'pump',header:{watermark:true}}),['watermark']);
assert.deepEqual(read({contract:'service',header:{branding:true,watermark:true}}),['service']);
assert.deepEqual(read({contract:'sump',header:{branding:true}}),['job']);
assert.deepEqual(read({record:true,header:{branding:true}}),['record','key','gold','seal']);
assert.deepEqual(read({request:true,header:{branding:true}}),['request']);
assert.deepEqual(read({liftPaper:true}),['backdrop','paper']);
assert.equal(known.size,12);
const found=[];
for(let n=0;n<=0x10ffff;n++)if(has(n))found.push(String.fromCodePoint(n));
assert.equal(found.length,22480);
assert.equal(createHash('sha256').update(found.join('')).digest('hex'),'9b70fc5f261899d2442b8783c52c545608491de926e1cab45a15bdd36b4eb388');
assert.equal(found.filter(s=>s.length===2).length,442);
assert.ok(Buffer.from(extra.masks,'base64').length<=8192);
const mix='甲〇爨乙爨🌲<&甲';
const d={subject:'联合核对',to:'测试组',body:mix,embed:false,marks:{body:[[1,4,3,'C00000']]}};
const {m}=letter.prepare(d);
const write=makeDocx(letter,{
 extra,art:{logo:'data:image/jpeg;base64,/9j/2Q=='},footerXml:'%%FIELDS%%',
 packageWriter:files=>files.find(([p])=>p==='word/document.xml')[1]
});
write(m).then(xml=>{
 const runs=Array.from(xml.matchAll(/<w:r>(.*?)<w:t xml:space="preserve">([^<]*)<\/w:t><\/w:r>/gs),v=>v.slice(1));
 const start=runs.findIndex(([,t])=>t==='甲');
 assert.ok(start>=0);
 const actual=runs.slice(start,start+5);
 assert.deepEqual(actual.map(([,t])=>t),['甲','〇爨','乙','爨','🌲&lt;&amp;甲']);
 assert.deepEqual(actual.map(([f])=>f.match(/w:eastAsia="([^"]+)"/)[1]),['仿宋_GB2312','宋体','仿宋_GB2312','宋体','仿宋_GB2312']);
 for(const flag of ['<w:b/>','<w:u w:val="single"/>','C00000'])assert.ok(actual[1][0].includes(flag));
 assert.ok(!actual[3][0].includes('C00000'));
 console.log('Glyphs checked across all planes, property runs preserved. Index',Buffer.from(extra.masks,'base64').length,'bytes.');
}).catch(e=>{console.error(e);process.exitCode=1});
