'use strict';
const assert=require('node:assert/strict');
require('../../src/batch/records.js');

// A copied Excel text ID contains an invisible WORD JOINER before the digits.
// It must not bypass an existing manual hold by requesting a new number.
async function main(){
 const template={id:'synthetic/notice',version:'1',fields:[{key:'recordId'},{key:'docNo',required:true}],
  series:{scope:'synthetic/notice',prefix:'TEST-',width:3,start:1}};
 const previous=Object.freeze({templateId:template.id,id:'A-0001',docNo:'TEST-001',state:'manual',manual:true});
 const recordId='A-\u20600001';
 let proposed=0;
 const {items:[item]}=await letterBatchRecords.plan({template,previous:[previous],
  rows:[{line:2,values:{recordId}}],checkAllocation(){proposed++}});
 console.log(JSON.stringify({action:item.action,docNo:item.docNo,proposed,issues:item.issues}));
 assert.equal(item.action,'blocked');
 assert.equal(proposed,0);
 assert.equal(item.docNo,'');
 assert.equal(item.id,recordId);
 assert.equal(item.previous,undefined);
 assert.ok(item.issues.some(message=>message.includes('不可见')));
}
main().catch(error=>{console.error(error);process.exitCode=1});
