'use strict';
const assert=require('node:assert/strict');
const {fromText,fromWord}=require('../../src/smart-format/source.js');
const {detect}=require('../../src/smart-format/detect.js');

// A single mixed report. The same digits may introduce a section or a measurement.
const lines=['施工计量复核报告','第一章 安装工程','1.2 米制螺纹检查','1.2.1 接口复核',
 '0.35 MPa下保压十分钟','1.2米高的护栏尚待复核','２．５ ％的质保金需单列','1.3 人工费核对'];
const expected=['title','heading1','heading2','heading3','body','body','body','heading2'];
const raw=lines.join('\r\n');

// A Word paragraph model without outline, style name or generated list prefix.
function unstyledWord(){
 const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const element=(localName,children=[])=>({namespaceURI:ns,localName,children,
  getElementsByTagName:()=>[],getElementsByTagNameNS:()=>[]});
 const content=lines.map(value=>({kind:'p',node:element('p'),editable:true,style:{},
  parts:[{kind:'text',editable:true,value}],text:()=>value}));
 const body=element('body',content.map(p=>p.node));
 return fromWord({pkg:{doc:{documentElement:element('document',[body])}},content,box:{sections:1},unsupported:0});
}
function inspect({blocks}){
 blocks.forEach(Object.freeze);
 Object.freeze(blocks);
 assert.ok(blocks.every(b=>!b.locked&&b.level==null&&!b.numbering));
 const {kind,rows}=detect(blocks);
 assert.deepEqual(rows.map(r=>r.id),blocks.map(b=>b.id));
 assert.deepEqual(blocks.map(b=>b.text),lines);
 return {kind,roles:rows.map(r=>r.role+(r.level||'')+(r.uncertain?'?':''))};
}
const text=fromText(raw),plain=inspect(text),word=inspect(unstyledWord());
assert.equal(text.blocks.map(b=>b.text+b.eol).join(''),raw);
// Explicit outline/list evidence remains reviewable. Choosing a type cannot unlock a signed copy.
const conflicts=detect([{...text.blocks[4],level:3},{...text.blocks[5],numbering:'一、'}],'report');
const signed=fromText(lines[4]+'\n签发状态：已签发');
const locked=detect(signed.blocks,'report').rows.map(r=>r.role);
if(process.argv.includes('--evidence'))console.log(JSON.stringify({lines,expected,plain,word,conflicts,locked},null,2));
assert.deepEqual(conflicts.rows.map(r=>[r.role,r.level,r.uncertain]),[['heading',3,true],['heading',1,true]]);
assert.ok(signed.blocks.every(b=>b.locked));
assert.deepEqual(locked,['protected','protected']);
assert.deepEqual(word,plain);
assert.equal(plain.kind,'report');
assert.deepEqual(plain.roles,expected);
if(!process.argv.includes('--evidence'))console.log('PASS mixed measurements and sections');
