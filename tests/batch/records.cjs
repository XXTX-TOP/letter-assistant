'use strict';
// node tests/batch/records.cjs — synthetic data, no browser, network or persistence.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const script=fs.readFileSync(path.join(__dirname,'../../src/batch/records.js'),'utf8');
function load(host){
 const forbidden=()=>assert.fail('Unexpected side effect');
 const ctx=vm.createContext({TextEncoder,crypto:webcrypto,fetch:forbidden,console:{log:forbidden,warn:forbidden,error:forbidden}});
 if(host)Object.assign(ctx,{letterTools:require('../../src/letter.js'),dispatchRules:require('../../src/register.js')});
 vm.runInContext(script,ctx);
 return ctx.letterBatchRecords;
}
const {plan,suggestNumber}=load(false);
const fields=[{key:'recordId'},{key:'docNo'},{key:'topic',label:'事项',required:true},
 {key:'day',format:'date'},{key:'fee',format:'amount'},{key:'choice',choices:['甲','乙']}];
const series={scope:'sample',prefix:'T-',width:3,start:1};
const template={id:'note',version:1,title:'合成模板',fields,series};
const row=(line,recordId,values={})=>({line,values:{recordId,topic:'核验',...values},issues:[]});
const actions=result=>Array.from(result.items,i=>i.action);
const numbers=result=>Array.from(result.items,i=>i.docNo);
const saved=i=>({templateId:template.id,id:i.id,hash:i.hash,docNo:i.docNo,state:'draft',manual:false,filename:i.id+'.docx'});
const snapshot=rows=>Array.from(rows,i=>[i.id,i.hash,i.docNo]).sort();
async function test(){
 const used=['Ｔ-００１','T-003'];
 assert.equal(suggestNumber({series,used}),'T-002');
 assert.equal(suggestNumber({series,used}),'T-002');
 assert.deepEqual(used,['Ｔ-００１','T-003']);
 assert.equal(suggestNumber({series:null,used}),'');
 const rows=[row(2,'010',{day:'2024-02-29',fee:'１２．５',choice:'甲',topic:'段一\r\n段二'}),
  row(3,'001',{fee:0}),row(4,'002',{docNo:'T-003'})];
 const occupied=[{scope:'sample',docNo:'t-001',id:'001',templateId:'other'},
  {scope:'other',docNo:'T-002',id:'other',templateId:'note'}];
 const input={template,rows,occupied},before=JSON.stringify(input);
 const first=await plan(input);
 assert.deepEqual(numbers(first),['T-004','T-002','T-003']);
 assert.equal(first.items[1].id,'001');assert.equal(first.items[1].values.fee,'0.00');
 assert.equal(first.items[0].values.fee,'12.50');
 assert.ok(first.items.every(i=>i.action==='create'&&/^[a-f0-9]{64}$/.test(i.hash)&&i.values.docNo===i.docNo));
 assert.equal(JSON.stringify(input),before);
 const shifted=[row(50,'002',{docNo:'T-003'}),row(51,'001',{fee:'0.00'}),
  {line:68,values:{choice:'甲',fee:'12.50',topic:'段一\n段二',day:'2024-02-29',recordId:'010'}}];
 const host=load(true);
 const again=await host.plan({...input,template:{...template,fields:[...fields].reverse()},rows:shifted});
 assert.deepEqual(snapshot(again.items),snapshot(first.items));
 const previous=Array.from(first.items,saved);
 previous.push({...previous[0],templateId:'elsewhere',id:'ghost'});
 const sync={template,previous,occupied:[...occupied,{scope:'sample',...previous[0]}],
  rows:[row(5,'001',{topic:'更新'}),shifted[2]],complete:true};
 const changed=await plan(sync);
 assert.deepEqual(actions(changed),['update','keep']);
 assert.deepEqual(numbers(changed),['T-002','T-004']);
 assert.equal(changed.items[0].previous.filename,'001.docx');
 assert.deepEqual(Array.from(changed.missing,r=>r.id),['002']);
 assert.equal((await plan({...sync,complete:false})).missing.length,0);
 assert.deepEqual(actions(await plan({...sync,template:{...template,version:2}})),['update','update']);
 const protectedRows=previous.slice(0,3).map((p,i)=>({...p,state:['signed','archived','draft'][i],manual:i===2}));
 assert.deepEqual(actions(await plan({template,previous:protectedRows,rows:rows.map((r,i)=>row(i,r.values.recordId,{topic:'变更'}))})),
  ['blocked','blocked','blocked']);
 const guard=await plan({template,previous,rows:[row(1,'001',{docNo:'T-999'}),row(2,'X',{docNo:'T-004'})]});
 assert.deepEqual(actions(guard),['blocked','blocked']);assert.equal(guard.items[0].docNo,'T-002');
 const invalid=await plan({template,rows:[
  {line:1,values:{topic:' '},issues:[]},row(2,'EXAMPLE-001',{docNo:'T-001'}),
  row(3,'01'),row(4,' 01 '),row(5,''),row(6,'bad',{topic:' ',day:'2023-02-29',fee:'1.001',choice:'丙'}),
  row(7,'AA',{docNo:'N-1'}),row(8,'BB',{docNo:'ｎ-１'}),{...row(9,'C'),issues:['原表待核']},row(10,3),row(11,'1')
 ]});
 assert.deepEqual(actions(invalid),['skip','skip',...Array(8).fill('blocked'),'create']);
 assert.equal(invalid.items[5].issues.length,4);assert.equal(invalid.items[8].issues[0],'原表待核');
 assert.equal(invalid.items.at(-1).docNo,'T-001');
 const manual={...template,series:null};
 const unnumbered=await plan({template:manual,rows:[row(2,'a'),row(3,'b'),row(4,'c',{docNo:'手-009'})]});
 assert.deepEqual(numbers(unnumbered),['','','手-009']);assert.deepEqual(actions(unnumbered),['create','create','create']);
 const noColumn={...manual,fields:fields.filter(f=>f.key!=='docNo')};
 const plain=await plan({template:noColumn,rows:[row(1,'plain')]});
 assert.equal(plain.items[0].docNo,'');
 const nowNumbered=await plan({template:{...noColumn,series},previous:[saved(plain.items[0])],rows:[row(1,'plain')]});
 assert.deepEqual(actions(nowNumbered),['update'],'a new number changes effective output even without a spreadsheet number column');
 assert.equal(nowNumbered.items[0].docNo,'T-001');
 const againNumbered=await plan({template:noColumn,previous:[saved(nowNumbered.items[0])],rows:[row(1,'plain')]});
 assert.deepEqual(actions(againNumbered),['keep']);assert.equal(againNumbered.items[0].values.docNo,'T-001');
 const explicit=await plan({template:noColumn,rows:[row(1,'manual',{docNo:'备-019'})]});
 assert.equal(explicit.items[0].docNo,'备-019');
 const dup=[saved(first.items[0]),saved(first.items[0])];
 assert.deepEqual(actions(await plan({template,previous:dup,rows:[row(1,'010')]})),['blocked']);
 assert.equal((await plan({template,previous:dup,rows:[],complete:true})).missing.length,2);
 const held=await plan({template,rows:[row(1,'a',{topic:'',docNo:'T-001'}),row(2,'b')]});
 assert.deepEqual(actions(held),['blocked','create']);assert.equal(held.items[1].docNo,'T-002');
 const last={...series,width:1,start:9};
 assert.equal(suggestNumber({series:last,used:['T-9']}),'');
 const exhausted=await plan({template:{...template,series:last},rows:[row(1,'2'),row(2,'1')]});
 assert.deepEqual(actions(exhausted),['blocked','create']);assert.deepEqual(numbers(exhausted),['','T-9']);
 const taken={scope:'note',templateId:'other',id:'c',docNo:' 手-００９ '};
 assert.deepEqual(actions(await plan({template:manual,occupied:[taken],rows:[row(1,'c',{docNo:'手-009'})]})),['blocked']);
 await assert.rejects(plan({template,rows:[],previous:[{...dup[0],docNo:1}]}),/已有文号/);
 assert.throws(()=>suggestNumber({series,used:'T-001'}),/列表/);
 assert.deepEqual(actions(await plan({template:{...manual,fields:[fields[0],{key:'docNo',required:true}]},rows:[row(1,'x')]})),['blocked']);
}
test().then(()=>console.log('PASS batch record plan: stable ID, numbering, normalized hash, protected history, validation and no deletion.'))
 .catch(e=>{console.error(e);process.exitCode=1});
