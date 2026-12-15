'use strict';
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
const ct=require('../src/contract.js');
const q=Object.assign(ct.blank('service'),{
 sumpScope:'no',instalments:'3',payment:'每期支付0.01元；末期支付0.01元',
 extra:'违约金为100元。\n合同含税总价为人民币０．０３元。'
});
Object.assign(q.quotes[0],{count:'1',times:'1',price:'0.02'});
const pending=ct.calculate(q);
assert.equal(pending.totals.gross,'');
assert.equal(pending.totals.upper,'');
assert(pending.notes.some(s=>s.includes('报价第 2 行未填含税包干价')));
assert(pending.notes.some(s=>s.includes('暂无法核对')));
q.quotes[1].price='0';
const original=JSON.stringify(q);
const {totals,notes,errors}=ct.calculate(q);
assert.equal(JSON.stringify(q),original);
assert.deepEqual(errors,[]);
assert.deepEqual([totals.gross,totals.upper,totals.each,totals.last,totals.tax],['0.02','零元贰分','0.00','0.02','']);
assert(notes.some(s=>s.includes('前 2 期每期为 0.00 元')));
assert(notes.some(s=>s.includes('每期支付')&&s.includes('末期 0.02 元')));
assert(notes.some(s=>s.includes('末期支付')&&s.includes('相差 0.01 元')));
assert(notes.some(s=>s.includes('补充约定第 2 行')&&s.includes('相差 0.01 元')));
assert(!notes.some(s=>s.includes('违约金')));

{
 q.extra='含税总价：人民币 1,000.02 元。\n合同含税总价为1,00.99元。';
 const quoted=ct.calculate(q).notes.filter(s=>s.includes('补充约定'));
 assert.equal(quoted.length,1);
 assert(quoted[0].includes('相差 1000.00 元'));
 const pump=Object.assign(ct.blank('pump'),{gross:'100.05',firstRate:'30',paidTo:'90',
  firstWhen:'首款为30.02元',payment:'验收补付60.04元',release:'质保金10.01元'});
 const result=ct.calculate(pump);
 assert.deepEqual([result.totals.first,result.totals.balance,result.totals.hold],['30.02','60.03','10.00']);
 assert(result.notes.some(s=>s.includes('尾差 0.01 元')));
 assert(result.notes.some(s=>s.includes('验收补付')&&s.includes('相差 0.01 元')));
 assert(result.notes.some(s=>s.includes('质保金支付条件')&&s.includes('相差 0.01 元')));
 assert(!result.notes.some(s=>s.includes('首款支付条件')));
 Object.assign(q.quotes[0],{count:'2',price:'999999999999.99'});
 assert(ct.calculate(q).errors.some(s=>s.includes('报价第 1 行金额超出')));
 q.quotes[0].count='1';
 q.quotes[1].price='0.01';
 assert(ct.calculate(q).errors.some(s=>s.includes('报价合计金额超出')));
 const sump=Object.assign(ct.blank('sump'),{unit:'1.01',qty:'2',basis:'net',payment:'含税总价2.02元'});
 assert.equal(ct.calculate(sump).totals.gross,'');
 assert(ct.calculate(sump).notes.some(s=>s.includes('暂无法核对')));
}
console.log('Contract quotes, payment wording, rounding and incomplete inputs passed.');
