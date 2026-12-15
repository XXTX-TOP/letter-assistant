'use strict';
// Fault injection in memory only. Never send these variants to Word or the
// native proof scripts, and never report their page counts as real rendering.
const assert=require('node:assert/strict');

module.exports=async({scenario,key,xml,browser,open,install,selectSignature,collect})=>{
 assert.equal(key,scenario==='pages'?'four':'one');
 return open(browser,xml,async(page,command,initial,snapshot)=>{
  const report={};
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const start=async()=>{
   await command('letter_selection');
   await click('连接所选文字');
   await page.locator('#selected').waitFor({state:'visible'});
  };
  if(scenario==='cancel'){
   await start();
   await click('预览日期修改');
   await page.locator('#confirmDate').waitFor({state:'visible'});
   await page.evaluate(()=>{mock.pauseNext=true});
   await click('确认只改落款日期');
   await page.waitForFunction(()=>!!mock.releaseRead);
   await click('取消修改');
   await page.evaluate(()=>mock.releaseRead());
   await page.waitForTimeout(350);
   assert.match(await page.innerText('#reviewStatus'),/已取消/);
   assert.equal(await page.locator('#selected').inputValue(),'2026年12月15日');
   assert.deepEqual(await snapshot(),initial);
   report.cancelWhileChecking='no write';
  }else if(scenario==='pages'){
   await command('letter_layout');
   for(const [mode,state,pages] of [
    ['normal','together',[2]],['split','split',[2,3]],['isolated','isolated',[3]],['mismatch','unverified',[2]]
   ]){
    const {sign}=await collect(page,mode);
    assert.deepEqual([sign.state,sign.pages],[state,pages]);
    report[mode]=sign.state;
   }
   await page.evaluate(()=>{mock.apis.WordApiDesktop=0});
   const partial=await collect(page,'normal');
   assert.deepEqual([partial.pages,partial.sign.state],[null,'unverified']);
   assert.equal(await page.locator('#signatures>div').count(),0);
   assert.deepEqual(await snapshot(),initial);
   report.noPages='unverified';
  }else{
   const number='LAB-2026-11-007',date='2026年12月15日';
   const newline='</w:t><w:br/><w:t>';
   const paragraph='</w:t></w:r></w:p><w:p><w:r><w:t>';
   const separate=xml.replace('示例物业管理有限公司</w:t><w:br/><w:t xml:space="preserve">示例分公司</w:t><w:br/><w:t xml:space="preserve">'+date,
    '示例物业管理有限公司'+paragraph+'示例分公司'+paragraph+date);
   for(const [name,source,expected] of [
    ['numberSoftBreak',xml.replace(number,'LAB-2026-'+newline+'11-007'),'blocked'],
    ['numberTwoParagraphs',xml.replace(number,'LAB-2026-'+paragraph+'11-007'),'blocked'],
    ['wrongSuffix',xml.replace(number,number+'9'),'blocked'],
    ['dateSoftBreak',xml.replace(date,'2026年12月'+newline+'15日'),'blocked'],
    ['dateTwoParagraphs',xml.replace(date,'2026年12月'+paragraph+'15日'),'blocked'],
    ['duplicateDate',xml.replace('特此函达。',date+'特此函达。'),'blocked'],
    ['threeSignParagraphs',separate,'preview'],
    ['numberTextRuns',xml.replace(number,'LAB-2026-</w:t></w:r><w:r><w:t>11-007'),'preview']
   ]){
    assert.notEqual(source,xml,name);
    await page.evaluate(install,source);
    await page.evaluate(selectSignature);
    const before=await snapshot();
    await start();
    await page.waitForFunction(()=>document.querySelector('#reviewStatus').textContent||
     !document.querySelector('#reviewDate').disabled);
    let actual='blocked';
    if(await page.isEnabled('#reviewDate')){
     await click('预览日期修改');
     await page.waitForFunction(()=>!document.querySelector('#confirmDate').hidden||
      document.querySelector('#reviewStatus').textContent.includes('未能核对'));
     if(await page.isVisible('#confirmDate')){
      actual='preview';
      await click('取消修改');
     }
    }
    assert.equal(actual,expected,name);
    await click('停止同步');
    await page.locator('#selected').waitFor({state:'hidden'});
    assert.deepEqual(await snapshot(),before,name);
    report[name]=actual;
   }
  }
  report.totalWrites=0;
  return report;
 });
};
