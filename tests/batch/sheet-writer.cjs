'use strict';
// Run with node tests/batch/sheet-writer.cjs [new-example.xlsx]. One small,
// fictional workbook. Python's standard library reads both ZIP layers.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const browser=vm.createContext({Blob,TextEncoder,Uint8Array});
for(const name of ['docx.js','batch/sheet-writer.js']){
 const source=fs.readFileSync(path.resolve(__dirname,'../../src',name),'utf8');
 vm.runInContext(source,browser,{filename:name});
}
const {create,zip}=browser.letterBatchWorkbook;
async function run(){
 const fields=[
  {key:'recordId',label:'记录ID',required:true,help:'保留开头的 0',example:'000017'},
  {key:'unit',label:'房号',format:'text',example:'01-0203'},
  {key:'date',label:'登记日期',format:'date',required:true,example:'2026-12-31'},
  {key:'cost',label:'金额',format:'decimal',example:'120.50'},
  {key:'count',label:'数量',format:'number',example:0},
  {key:'action',label:'处置类别',choices:['核对,登记','复核 & 反馈','等待'.repeat(130)],example:'核对,登记'},
  {key:'note',label:'备注',help:'使用 <原文> & "引号"',example:'=1+2'}
 ];
 const book=await create({id:'synthetic',title:'演示项目核对表',version:'v1',fields});
 assert.ok(book instanceof Blob);
 assert.equal(book.type,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 const bytes=Uint8Array.of(10,20,30,40);
 const pending=zip([{name:'示例/样表.xlsx',data:book},{name:'说明.txt',data:'纯测试'},
  {name:'bytes',data:bytes.subarray(1,3)},{name:'empty',data:new Blob()}]);
 bytes.fill(0);
 const packed=await pending;
 assert.equal(packed.type,'application/zip');
 const result=spawnSync(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),
  ['-I','-S',path.join(__dirname,'sheet-writer.py')],{input:Buffer.from(await packed.arrayBuffer())});
 if(result.error)throw result.error;
 assert.equal(result.status,0,result.stderr.toString());
 for(const group of [['../a'],['a/../b'],['/a'],['C:/a'],['a\\b'],['a//b'],['x\0y'],['con.txt'],
                     ['%2e%2e/x'],['A','a'],['a','a/b'],['a/b','a'],['é','e\u0301']]){
  await assert.rejects(zip(group.map(name=>({name,data:''}))),/文件名/);
 }
 class Oversize extends Blob{get size(){return 2**32}}
 await assert.rejects(zip([{name:'big',data:new Oversize()}]),/过大/);
 await assert.rejects(zip([{name:'bad',data:{}}]),/不支持/);
 await assert.rejects(create({fields:[]}),/字段/);
 if(process.argv[2])fs.writeFileSync(process.argv[2],Buffer.from(await book.arrayBuffer()),{flag:'wx'});
 console.log('PASS: blank data, examples, notes, styles, validation, literal text, ZIP contents/CRC and rejection guards');
}
run().catch(e=>{console.error(e);process.exitCode=1});
