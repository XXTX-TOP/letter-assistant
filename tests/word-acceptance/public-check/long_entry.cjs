'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {createHash} = require('node:crypto');
const capture = require('./capture.cjs');
async function check(html, output, draft) {
  assert.equal(createHash('sha256').update(await fs.readFile(draft)).digest('hex'),
    'b751b8c4ce86325b8df656ea32f7098d5fc1787cf9f0066aa9b33167f7ab8dbb');
  const {record,input,pages}=await capture(html,output,draft,'long','#sheets .subject',papers=>papers.map((paper,i)=>{
    const box=paper.getBoundingClientRect(),footer=paper.querySelector('.pagenum');
    const pos = node=>{
      const r=node.getBoundingClientRect();
      return [Math.round(r.top-box.top),Math.round(r.bottom-box.top)];
    };
    const charts=Array.from(paper.querySelectorAll('.picblock'),block=>{
      const caption=block.querySelector('.caption'),img=block.querySelector('.pics img');
      return {label:caption.textContent,caption:pos(caption),image:pos(img),
        width:img.naturalWidth,height:img.naturalHeight};
    });
    const body=Array.from(paper.querySelectorAll('[data-offset]'),n=>n.textContent);
    const element=selector=>paper.querySelector(selector)?.textContent || '';
    return {index:i+1,footer:footer.textContent,footerTop:pos(footer)[0],charts,body,
      number:element('.code .n'),subject:element('.subject'),
      org:element('.offices'),closing:element('[data-source=closing]'),
      attachment:element('[data-source=attachment]'),
      signature:Array.from(paper.querySelectorAll('.sigline'),n=>n.textContent)};
  }));
  console.log(JSON.stringify({version:record.version,sha:record.docxSHA256,pages:pages.map(p=>({
    index:p.index,bodyCharacters:p.body.join('').length,footer:p.footer,charts:p.charts.map(c=>c.label),signature:p.signature}))}));
  assert.ok(pages.length>=2);
  assert.equal(pages[0].number,'LAB-2026-12-018');
  assert.ok(pages[0].org.includes(input.to));
  assert.ok(pages[0].subject.includes(input.subject));
  assert.equal(pages.flatMap(p=>p.body).join(''),input.body.replaceAll('\n',''));
  assert.deepEqual(pages.flatMap(p=>p.charts.map(c=>c.label)),input.blocks.map(b=>b.caption));
  assert.ok(pages.every(p=>p.charts.every(c=>c.width===480 && c.height===180 && c.image[0]>0 &&
    c.image[1]<=c.caption[0]+1 && c.caption[1]<=p.footerTop)));
  assert.ok(pages.every((p,i)=>p.footer.replace(/\s/g,'')==='第'+(i+1)+'页共'+pages.length+'页'));
  assert.ok(pages.slice(0,-1).every(p=>!p.signature.length));
  assert.deepEqual(pages.at(-1).signature,[input.org,input.branch,'2026年12月16日']);
  assert.equal(pages.at(-1).closing,input.closing);
  assert.equal(pages.at(-1).attachment,'附件：'+input.attachment);
}
check(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
