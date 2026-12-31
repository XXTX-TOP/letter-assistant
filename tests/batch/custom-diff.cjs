// One synthetic local record. No workbook, Word file, UI, network or real ledger.
;(()=>{
 'use strict';
 const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
 const env={};
 for(const key of ['document','localStorage','indexedDB','fetch','File','FileReader']){
  Object.defineProperty(env,key,{get(){assert.fail('Unexpected access to '+key)}});
 }
 vm.runInNewContext(fs.readFileSync(require.resolve('../../src/batch/custom-diff.js'),'utf8'),env);
 const D=env.letterBatchCustomDiff,copy=x=>JSON.parse(JSON.stringify(x));
 assert.ok(Object.isFrozen(D));
 const old={id:'word/测试',version:'v1',keys:[['slot1','发方'],['docNo','文号'],['slot2','收方']],
  get original(){assert.fail('Read original')},get fields(){assert.fail('Read examples')}};
 const now={id:old.id,version:'v2',keys:[['slot1','收方'],['slot2','发方'],['docNo','发文字号']]};
 const values=Object.freeze({recordId:'001',slot1:'甲',slot2:'乙',docNo:'X-01'});
 const next=Object.freeze({...values,slot1:'乙',slot2:'甲'});
 const saved=D.capture(old);
 assert.deepEqual(copy(saved),{templateVersion:'v1',keys:old.keys});
 assert.notEqual(saved.keys[0],old.keys[0]);
 const entry=Object.freeze({templateId:old.id,templateVersion:'v1',id:'001',docNo:'X-01',values,
  fieldMap:copy(saved),get docx(){assert.fail('Read document')},get draft(){assert.fail('Read draft')}});
 const delta=D.compare(now,entry,next);
 assert.deepEqual(copy(delta),[{label:'模板版本',old:'v1',value:'v2',status:'version'}]);
 assert.deepEqual(copy(D.history(now,entry)).map(x=>[x.label,x.value]),
  [['记录ID','001'],['发方','甲'],['文号','X-01'],['收方','乙']]);
 assert.equal(D.compare(old,entry,values).length,0);
 assert.equal(D.compare(now,null,next).find(x=>x.key==='slot1').label,'收方');
 const changed=D.compare(now,entry,{...next,slot1:' 乙\n02 '});
 assert.deepEqual(copy(changed[1]),{label:'收方',key:'slot1',oldKey:'slot2',old:'乙',value:' 乙\n02 ',status:'changed'});
 assert.equal(changed.length,2);
 // Even identical slot payloads can mean two real changes. Never compare by position.
 assert.deepEqual(copy(D.compare(now,entry,values)).slice(1).map(x=>[x.label,x.old,x.value]),
  [['收方','乙','甲'],['发方','甲','乙']]);
 const renamed={...now,keys:[['slot1','收方'],['slot2','主办'],['docNo','文号']]};
 assert.deepEqual(copy(D.compare(renamed,entry,next)).slice(1).map(x=>[x.label,x.old,x.value]),
  [['主办（新增）','','甲'],['发方（旧版）','甲','']]);
 const noBox={...now,keys:now.keys.slice(0,2)};
 const numberRow=D.compare(noBox,entry,next)[1];
 assert.ok(numberRow.needsReview&&numberRow.label.includes('仅台账保号'));
 assert.equal(numberRow.old,'X-01');
 assert.equal(numberRow.value,numberRow.old);
 const restored=D.compare(old,{templateVersion:'v2',fieldMap:D.capture(noBox),values:next},values)[1];
 assert.ok(restored.needsReview&&restored.status==='added'&&restored.value===restored.old);
 const legacy={templateVersion:'v1',values};
 const history=copy(D.history(now,legacy));
 assert.deepEqual(history.filter(x=>x.needsReview).map(x=>[x.label,x.value]),
  [['slot1（旧版，需核对）','甲'],['slot2（旧版，需核对）','乙']]);
 assert.equal(history.find(x=>x.key==='docNo').value,'X-01');
 const uncertain=copy(D.compare(old,legacy,values));
 assert.equal(uncertain.length,4);
 assert.ok(uncertain.every(x=>x.needsReview&&x.label.includes('需核对')&&(!x.old||!x.value)));
 assert.ok(!uncertain.some(x=>x.old&&x.label.startsWith('发方')));
 // Raw names are Map keys, never properties, role identifiers or normalized text.
 const a={version:'v1',keys:[['slot1','__proto__'],['slot2','记录ID'],['slot3','Café·Δ'],['slot4','constructor']]};
 const b={version:'v2',keys:[['slot1','constructor'],['slot2','Cafe\u0301·Δ'],['slot3','记录ID'],['slot4','__proto__']]};
 const v=Object.assign(Object.create(null),{recordId:'001',slot1:'一',slot2:'二',slot3:'三',slot4:'四'});
 const item={templateVersion:'v1',fieldMap:copy(D.capture(a)),values:v};
 assert.deepEqual(copy(D.compare(b,item,{recordId:'001',slot1:'四',slot2:'三',slot3:'二',slot4:'一'})).slice(1)
  .map(x=>x.status),['added','previous']);
 assert.equal(D.history(b,item).find(x=>x.key==='slot2').label,'模板记录ID');
 assert.equal(Object.getPrototypeOf(v),null);
 assert.throws(()=>D.compare(now,entry,{...next,docNo:'X-02'}),/原文号/);
 assert.throws(()=>D.compare(now,entry,{...next,recordId:'002'}),/记录 ID/);
 assert.throws(()=>D.history({...now,id:'word/其他'},entry),/其他模板/);
 assert.throws(()=>D.history(now,{...legacy,fieldMap:D.capture(now)}),/历史版本/);
 assert.throws(()=>D.history({...now,version:'v1'},entry),/映射不一致/);
 assert.throws(()=>D.capture({...now,keys:[['slot1','发方'],['slot2','发方']]}),/重复/);
 assert.throws(()=>D.capture({...now,keys:[['slot1','记录ID'],['slot2','模板记录ID']]}),/重复/);
 assert.throws(()=>D.capture({...now,keys:[['slot1','甲'],['slot1','乙']]}),/无效/);
 assert.throws(()=>D.capture({...now,keys:[['docNo','发方']]}),/无效/);
 assert.throws(()=>D.capture({...now,keys:[['slot01','收方']]}),/无效/);
 assert.throws(()=>D.capture({...now,keys:Array(101)}),/无效/);
 assert.throws(()=>D.history(now,{...legacy,fieldMap:{templateVersion:'v1',keys:[['__proto__','发方']]}}),/无效/);
 assert.throws(()=>D.history(now,{...legacy,values:JSON.parse('{"__proto__":"x"}')}),/无效/);
 assert.throws(()=>D.history(now,{...legacy,values:Object.create({slot1:'甲'})}),/无效/);
 assert.throws(()=>D.history(now,{...legacy,values:{get slot1(){assert.fail('Invoked getter')}}}),/无效/);
 assert.throws(()=>D.history(now,{...legacy,values:{...values,slot1:{}},fieldMap:saved}),/无效/);
 assert.throws(()=>D.history(now,{...legacy,values:{...values,slot3:'x'},fieldMap:saved}),/未登记/);
 console.log('PASS custom-diff: reorder content changes=0, version changes=1, same slots with swapped meanings=2, renamed fields=added+previous, number retained and missing Word number field flagged, legacy unpaired, identity and malformed inputs guarded');
})();
