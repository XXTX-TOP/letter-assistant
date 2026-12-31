'use strict';
// One deterministic width/bounds collision. --hosted also checks the actual Linux faces.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const mo=require('../../regions/mo/macau');
const preview=require.resolve('../../src/region-host/preview.js');
const han='澳門閱覽區圖則',tc='Noto Serif CJK TC',latin='Liberation Serif';
assert.deepEqual(mo.faces.linux,[tc,latin]);

// The tallest character hides a different ascent on 閱. All Han advances are
// one em. A Latin-only face can change the mixed width but never the Han metrics.
function probe(coverage,hasLatin=true){
  const canvas={
    measureText(text){
      const target=this.font.includes('"'+tc+'"');
      const roman=(target&&coverage!=='none')||(hasLatin&&this.font.includes('"'+latin+'"'));
      let width=0,ascent=0;
      for(const ch of text){
        const cjk=han.includes(ch);
        width+=cjk?42:roman?(ch==='W'?40:12):24;
        const height=ch==='澳'?40:ch==='閱'&&target&&coverage==='both'?38:36;
        ascent=Math.max(ascent,height);
      }
      return {width,actualBoundingBoxAscent:ascent,actualBoundingBoxDescent:4};
    }
  };
  const context={document:{createElement:()=>({getContext:()=>canvas})}};
  vm.runInNewContext(fs.readFileSync(preview,'utf8'),context);
  return context.regionalFontProbe();
}
const collision=probe('both');
assert.equal(collision(tc,han),false);
assert.equal(collision(tc,'閱'),true);
assert.equal(collision(tc,han+' Wi8.'),true);
const onlyLatin=probe('latin');
assert.equal(onlyLatin(tc,han+' Wi8.'),true);
assert.deepEqual(mo.missing('linux',onlyLatin),[tc]);
assert.deepEqual(mo.missing('linux',probe('none',false)),[tc,latin]);
assert.deepEqual(mo.missing('linux',probe('none')),[tc]);
assert.deepEqual(mo.missing('linux',()=>false),[tc,latin]);
assert.throws(()=>mo.missing('other',()=>true),/字型設定/);
assert.throws(()=>mo.layout(mo.sample('oficio'),'linux','zh-CN'),/語言/);
assert.deepEqual(mo.missing('linux',collision),[],'individual Han difference lost in whole-string metrics');
assert.deepEqual(mo.missing('linux',probe('both',false)),[latin]);
console.log('PASS synthetic MO metrics: collision, Latin-only, absent faces, invalid platform and language');

// The browser must actually render each script with the original family.
// No alias, installation, remote font, font count or FontFaceSet.check shortcut.
async function hosted(){
  assert.equal(process.platform,'linux');
  require('../hosted-only.cjs');
  const {chromium}=require('playwright-core');
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,
    executablePath:process.env.CHROMIUM_FOR_TEST,channel:process.env.CHROMIUM_FOR_TEST?undefined:'chrome'});
  try{
    const page=await browser.newPage({offline:true,acceptDownloads:false});
    await page.addScriptTag({path:preview});
    await page.addScriptTag({path:require.resolve('../../regions/mo/macau')});
    const result=await page.evaluate(async({tc,latin,han})=>{
      for(const [id,font,text] of [['zh',tc,han],['pt',latin,'Informação Nº çã']]){
        const node=document.createElement('span');
        node.id=id;
        node.lang=id==='zh'?'zh-Hant-MO':'pt-MO';
        node.style.font='42px "'+font+'",serif';
        node.textContent=text;
        document.body.append(node);
      }
      await document.fonts.ready;
      const available=regionalFontProbe();
      return {original:available(tc,han),mixed:available(tc,han+' Wi8.'),
        individual:Array.from(han,c=>available(tc,c)),missing:LetterMacau.missing('linux',available),
        unknown:available('FictitiousMissingMOFace-019',han+' Wi8.')};
    },{tc,latin,han});
    const session=await page.context().newCDPSession(page);
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const {root}=await session.send('DOM.getDocument');
    console.log('MO browser probes',result);
    for(const [selector,family] of [['#zh',tc],['#pt',latin]]){
      const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector});
      const {fonts}=await session.send('CSS.getPlatformFontsForNode',{nodeId});
      const used=fonts.filter(f=>f.glyphCount>0);
      console.log(selector,used.map(f=>[f.familyName,f.glyphCount]));
      assert.ok(used.length&&used.every(f=>!f.isCustomFont&&f.familyName===family),'Unconfirmed original '+family);
    }
    assert.equal(result.unknown,false);
    assert.deepEqual(result.missing,[]);
  }finally{await browser.close()}
}
if(process.argv.includes('--hosted'))hosted().catch(e=>{console.error(e);process.exitCode=1});
