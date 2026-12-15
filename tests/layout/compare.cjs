'use strict';
require('../hosted-only.cjs');
const assert=require('node:assert/strict');
const {compare,clean}=require('../../src/layout-check.js');
const recipient='请核对现场照片。',next='请于二十日前反馈。',title='关于甲组情况的函';
const sig=['示例公司','项目部','2026年1月1日'],width=595.3,height=841.9;
const ref=(list,body=[])=>({width,height,body:list.join(''),text:list.join(''),first:list[0],last:list.at(-1),
 lines:list.map(text=>({text,role:body.includes(text)?'body':'other'}))});
const preview={pageStyle:'standard',sign:sig,font:{label:'仿宋_GB2312',names:['仿宋_GB2312','FangSong_GB2312']},trial:true,
 pages:[ref([title,recipient,next,...sig],[recipient,next])]};
const row=(text,y,x=200)=>({text,x,y,width:90,height:14,fonts:['ABCDEF+FangSong_GB2312']});
const report=(...lists)=>({format:'letter-layout/v1',engine:'WPS',source:'local-pdf',includesText:true,pageCount:lists.length,
 pages:lists.map((list,i)=>{
  const all=list.map((v,n)=>row(v,50+n*26));
  all.splice(Math.max(0,list.length-3),0,row('第 '+(i+1)+' 页 共 '+lists.length+' 页',800));
  return {number:i+1,width,height,text:all.map(l=>l.text).join('\n'),lines:all};
 })});
const original=()=>report([title,recipient,next,...sig]);
const check=r=>compare(preview,r);
const match=check(original());
assert.equal(match.pagesMatch,true);
assert.deepEqual(match.warnings,[]);
assert.equal(match.sign.page,1);
assert.equal(match.sign.drift,0);
assert.equal(match.fontLines,2);
assert.equal(match.results[0].breaks.different,false);
assert.equal(clean('2026 年　1 月 \r\n1 日\u0007'),'2026年1月1日');
for(const list of [[title.replace('甲','乙'),recipient,next,...sig],[title,next,recipient,...sig],
 [title,recipient,next,recipient,...sig],[title,recipient,next,sig[0],sig[1],'2026年1月2日']]){
 const bad=check(report(list));
 assert(!bad.sameText&&!bad.pagesMatch&&!bad.trial&&bad.firstPage===1);
}
const two={...preview,pages:[ref([title,recipient,next]),ref(sig)]};
const isolated=compare(two,report([title,recipient,next],sig));
assert(isolated.pagesMatch&&isolated.isolated&&!isolated.trial);
assert.equal(isolated.firstPage,2);
assert(isolated.results[1].notes.includes('仅检出落款'));
assert(isolated.warnings.some(s=>s.includes('第 2 页仅检出落款文字')));
const moved=compare(two,report([title,recipient],[next,...sig]));
assert(!moved.isolated);
assert(moved.countSame&&moved.sameText&&!moved.pagesMatch&&moved.firstPage===1);
assert.equal(moved.results[0].difference.expected,next);
const trial=check(report([title,recipient,next],sig));
assert(trial.trial&&!trial.countSame&&trial.sameText);
assert(!check(report([title,recipient],[next,...sig])).trial);
assert(!compare({...preview,trial:false},report([title,recipient,next],sig)).trial);
assert(check(report([title,recipient,next,sig[0]],sig.slice(1))).sign.split);
// A repeated quote must not mask a split date, even at matching boundaries.
const fragments=[[title,...sig],[...sig.slice(0,2),'2026年'],['1月1日']];
const repeated=compare({...preview,pages:fragments.map(list=>ref(list))},report(...fragments));
assert(repeated.pagesMatch&&repeated.sign.split&&!repeated.trial);
assert.deepEqual(repeated.sign.hits,[2,3]);
assert.deepEqual(repeated.sign.dates,[2,3]);
assert.equal(repeated.firstPage,2);
assert.match(repeated.warnings.join(''),/日期跨第 2 至 3 页/);
assert(repeated.results[2].notes.includes('日期跨页'));
const extra=check(report([title,recipient,next,...sig],[],[]));
assert.equal(extra.firstPage,2);
assert.match(extra.warnings.join(''),/第 2 至 3 页未提取到正文文字/);
assert(extra.results[1].notes.includes('疑似空白尾页'));
assert(!compare(two,original()).warnings.join('').includes('空白尾页'));
assert.match(trial.warnings.join(''),/预览第 1 页，成品第 2 页/);
const shifted=original();
shifted.pages[0].lines.at(-1).x+=6;
assert.equal(check(shifted).sign.drift,6);
const fonts=original();
fonts.pages[0].lines[1].fonts=['STSongti-SC-Regular'];
assert.equal(check(fonts).substituted,1);
const substitute=report([title,recipient,next],sig);
substitute.pages[0].lines.at(-1).fonts=['STSongti-SC-Regular'];
assert(!check(substitute).trial);
const wrongPage=original();
wrongPage.pages[0].width=620;
assert.equal(check(wrongPage).results[0].size,false);
const wrap=check(report([title,recipient.slice(0,3),recipient.slice(3)+next,...sig]));
assert(wrap.pagesMatch&&wrap.results[0].breaks.different);
const missing=original();
missing.pages[0].lines.find(l=>l.y===800).y=360;
assert.equal(check(missing).results[0].footer,'unknown');
const stale=original();
stale.pages[0].text=stale.pages[0].text.replace('共 1','共 2');
assert.equal(check(stale).results[0].footer,'unknown');
assert(!check(stale).pagesMatch);
const bodyFooter=ref([title,'第1页共1页',recipient,...sig]);
assert(compare({...preview,pages:[bodyFooter]},report([title,'第1页共1页',recipient,...sig])).pagesMatch);
for(const engine of ['Microsoft Word','WPS']){
 const imp={engine,source:engine==='WPS'?'WPS JS':'Office.js',scope:'body',includesText:true,format:'letter-layout/v1',
  pagination:'physical-pages',pages:[{number:1,text:preview.pages[0].body}],pageCount:1};
 const row=check(imp);assert(row.pagesMatch&&!row.physical&&!row.trial);
 for(const change of [{includesText:false},{pageCount:0},{source:'Other'},{pages:[{number:2,text:'a'}]},
  {pages:[{number:1,text:5}]},{pagination:'paragraphs-only'},{scope:'selection'},{pageCount:2}])
  assert.throws(()=>check({...imp,...change}));
}
const blank=check(report([]));
assert(!blank.pagesMatch&&blank.results[0].empty);
for(const change of [null,{}, {...original(),pages:[null]}, {...original(),engine:'__proto__'}, {...original(),pageCount:2},
 {...original(),pages:[{number:1,text:'x',width,height,lines:[{...row('1',0),y:NaN}]}]}])
 assert.throws(()=>check(change));
console.log('Physical pages, content, signature, footer placement, font substitution, same-count drift and evidence boundaries checked.');
