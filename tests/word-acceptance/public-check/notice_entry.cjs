'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const capture=require('./capture.cjs');
async function check(html,output){
  const {record,input,pages}=await capture(html,output,path.join(__dirname,'notice.json'),'notice',
    '#sheets .docMainTitle',papers=>papers.map((paper,i)=>{
      const box=paper.getBoundingClientRect();
      const footer=paper.querySelector('.pagenum');
      const elements=Array.from(paper.querySelectorAll('.docP'),node=>{
        const pos=node.getBoundingClientRect();
        return {field:node.dataset.field,text:node.innerText,
          top:Math.round(pos.top-box.top),bottom:Math.round(pos.bottom-box.top)};
      });
      return {index:i+1,footer:footer.innerText,footerAlign:getComputedStyle(footer).textAlign,
        footerTop:Math.round(footer.getBoundingClientRect().top-box.top),elements};
    }));
  const {warnings,version:engine}=record;
  console.log(JSON.stringify({engine,warnings,
    pages:pages.map(p=>({index:p.index,footer:p.footer,align:p.footerAlign,
      first:p.elements[0]?.text.slice(0,16),last:p.elements.at(-1)?.text.slice(-26)}))}));
  assert.deepEqual(pages.map(p=>p.footer),['— 1 —','— 2 —']);
  assert.equal(pages[0].elements.find(e=>e.field==='number')?.text,input.number);
  assert.equal(pages[0].elements.find(e=>e.field==='to')?.text,input.to+'：');
  assert.deepEqual(pages[1].elements.slice(-2).map(r=>r.field),['closing','issuer']);
  assert.equal(pages[1].elements.at(-1).text,input.issuer+'\n2026年12月16日');
  assert(pages.every(p=>p.elements.every(e=>e.top>=0 && e.bottom<=p.footerTop)));
}
check(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
