'use strict';
// Run on a fresh, already initialized ordinary-letter page in the hosted suite.
const assert=require('node:assert/strict');
module.exports=async function continuation(page){
 const result=await page.evaluate(async()=>{
  await document.fonts.ready;
  const text=Array.from({length:140},(_,i)=>'演示段落第'+(i+1)+'项核对资料。').join('');
  const body='一、合成标题\n'+text;
  const d={...defaults(),body,blocks:[],date:'2026-03-02',sync:true,org:'示例单位',branch:'',to:'演示组',
   subject:'合成核对样本',closing:'特此说明。',attachment:'合成附件'};
  const m=letterModel(d);
  $('body').value=body;
  render(null,m);
  const shot=proofSnapshot(m);
  const marked=shot.pages.flatMap(p=>p.lines.filter(l=>l.role==='body').map(l=>l.text)).join('');
  const paper=document.querySelectorAll('#sheets .paper')[1];
  if(!paper?.querySelector('.para.head[data-offset]'))throw Error('样例需要跨页续段');
  // Simulate a physical report with identical characters but one shifted wrap
  // and a different face. Isolate the continuation page to avoid footer effects.
  const expected=shot.pages[1];
  const lines=expected.lines.map(l=>({...l,fonts:['SyntheticFallback']}));
  if(lines.length<2||lines[1].text.length<6)throw Error('续页需要至少两行');
  lines[0].text+=lines[1].text[0];
  lines[1].text=lines[1].text.slice(1);
  const snapshot={...shot,sign:[],pageStyle:'none',pages:[expected]};
  const report={format:'letter-layout/v1',engine:'PDF',source:'PDFKit',includesText:true,pageCount:1,
   pages:[{number:1,width:expected.width,height:expected.height,text:expected.text,lines}]};
  const comparison=layoutCheck.compare(snapshot,report);
  return {onlyBody:layoutCheck.clean(marked)===layoutCheck.clean(text),same:comparison.pagesMatch,
   changed:comparison.results[0].breaks?.different,substituted:comparison.substituted};
 });
 assert.equal(result.onlyBody,true,'各页正文合并须完整，且不应混入标题、结语或附件');
 assert.equal(result.same,true);
 assert.equal(result.changed,true,'续页行尾变化应报告');
 assert.ok(result.substituted>0,'续页正文字体变化应报告');
};
