'use strict';
require('./hosted-only.cjs');
const assert=require('node:assert/strict'),R=require('../src/register.js');
const {performance}=require('node:perf_hooks'),fs=require('node:fs');
const now='2026-08-01';
const rows=Array.from({length:20000},(_,n)=>Object.freeze({
 id:String(n),family:'f'+Math.floor(n/2),version:2-n%2,mode:'manual',kind:['工作联系函','工作联系函','整改通知书','整改通知书','公告','公告'][n%6],
 project:['紫樾府','紫境雅苑','示例花园'][n%3],room:(n%26+1)+'栋'+(n%700+501)+'室',
 number:'B-'+(Math.floor(n/2)%400),title:'示例公共区域复查通知 '+n,recipient:'示例收件单位',issuer:'示例中心',
 channel:n%4?'现场':'',sender:'甲',name:'示例'+n+'.docx',created:'2026-07-16T12:00',sent:n%4?'2026-07-20T11:00':'',
 due:n%5?'2026-07-29':'',closed:n%7?'':'2026-07-22T10:00'
}));
const begin=performance.now(),catalog=R.catalog(rows),built=performance.now()-begin;
const times=[];
const filters=[{q:'复查'}, {q:'示例中心'},{q:'B－２１３'}, {project:'紫樾府',scope:'pending'}, {scope:'notice'},
 {room:'5-7',project:'紫境雅苑'}, {q:'示例',by:'dispatch',state:'逾期'},{kind:'公告'}, {scope:'late',from:'2026-08-01'},
 {scope:'rect',q:'公共区域'},{q:'收件',scope:'letters'}, {project:'花园',room:'1栋'}];
const expected=filters.map(f=>R.list(rows,f,now));
for(let i=0;i<filters.length*4;i++){
 const f=filters[i%filters.length],reference=expected[i%filters.length],start=performance.now();
 const hit=catalog.list(f,now),stats=catalog.stats(hit,now);
 times.push(performance.now()-start);
 assert.equal(hit.length,reference.length);assert(hit.every((r,j)=>r===reference[j]));
 assert.deepEqual(stats,R.stats(reference,now));
}
assert.equal(catalog.duplicate(rows[0]),true);
assert.deepEqual(catalog.versions(rows[1]),rows.slice(0,2));
const revised=R.reduce(rows[0],{action:'correct',project:'更新项目',number:'单独号码',when:'2026-08-02T09:11'});
const next=R.catalog([revised,rows[1]]);
assert.equal(next.duplicate(revised),false);
assert.deepEqual(next.list({project:'更新项目'},now),[revised]);assert.equal(catalog.list({project:'更新项目'},now).length,0);
const cold=times.shift();times.sort((a,b)=>a-b);
const p=n=>times[Math.ceil(times.length*n/100)-1].toFixed(2);
const result='合成台账 '+rows.length+' 份，建索引 '+built.toFixed(2)+' ms，首次筛选与汇总 '+cold.toFixed(2)+' ms，后续筛选 P50 '+p(50)+' ms，P95 '+p(95)+' ms。含数据计算，不计打开磁盘和屏幕绘制。';
console.log(result);
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,result+'\n');
