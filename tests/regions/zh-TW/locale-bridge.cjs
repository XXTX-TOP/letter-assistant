// One joint check. Supply the shared --host bundle, not a second copy of its resources.
// node tests/regions/zh-TW/locale-bridge.cjs /path/to/locale.js
'use strict';
const {strict:assert}=require('node:assert');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=require('playwright-core');
const src=path.resolve(__dirname,'../../../src/regions/zh-TW');
async function main() {
  if (!process.argv[2]) throw Error('請指定由共同語言模組建置的 locale.js。');
  const shared=fs.readFileSync(process.argv[2],'utf8');
  const browser=await chromium.launch({headless:true,executablePath:process.env.TW_HEADLESS||undefined,
    args:['--disable-background-networking','--disable-component-update']});
  try {
    const page=await browser.newPage({offline:true,locale:'en-US'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<main style="height:700px"></main>');
    await page.addStyleTag({path:path.join(src,'style.css')});
    await page.addScriptTag({content:shared});
    for (const file of ['index.js','ui.js']) await page.addScriptTag({path:path.join(src,file)});
    const data=await page.evaluate(async()=>{
      const tw=letterZhTW, ui=letterZhTWUI, api=letterLocale;
      const main=document.querySelector('main'), get=sel=>main.querySelector(sel);
      const profile=api.profile('zh-TW','TW');
      const changes=[];
      const editor=ui.mount(main,{ui:'zh-TW',fields:tw.sample(),onChange:()=>changes.push(1)});
      const input=get('[name="subject"]');
      input.focus();
      input.value='請核對臺灣地區欄位，案號 001 保持原樣。';
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.setSelectionRange(3,7);
      const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
      await frame();
      const snapshot=()=>JSON.stringify([tw.serialize(editor.get()),get('.tw-pages').textContent,
        get('.tw-letter').lang,document.activeElement===input,input.selectionStart,input.selectionEnd,
        editor.isDirty(),changes.length]);
      const before=snapshot(),labels=[];
      const automatic=ui.entry('zh-TW').catalogued;
      if (get('h1').dataset.laTemplate!==(automatic?tw.id:undefined)) throw Error('地區標題綁定不符');
      letterLocaleUI.updateLabels(main,'en-SG');
      if (get('h1').textContent!==ui.entry(automatic?'en-SG':'zh-TW').label||before!==snapshot())
        throw Error('共用更新未正確保留編輯狀態');
      for (const tag of ['zh-CN','en-US','pt-MO','zh-HK','zh-TW']) {
        const row=ui.entry(tag);
        editor.setUI(tag);
        await frame();
        labels.push([tag,row.id,row.label,get('h1').textContent,row.region,row.document,row.paper,
          before===snapshot(),get('h1').lang===row.ui]);
      }
      let rejected=false;
      try {ui.entry('zh-TW',{profile:()=>({...profile,region:'HK'})});}
      catch(e) {rejected=e instanceof RangeError;}
      const newName=ui.entry('zh-CN',{profile:api.profile,resolve:api.resolve,
        templateName:()=>'已登記名稱'}).label;
      const output={labels,rejected,newName,typed:editor.get().subject,dirty:editor.isDirty(),
        focused:document.activeElement===input,selection:[input.selectionStart,input.selectionEnd],
        number:editor.get().number,date:get('[data-tw-field="date"]').textContent,
        changed:changes.length,geo:['w','h','l','r','t','b','width'].every(k=>profile.geo[k]===tw.page[k]),
        eastAsia:profile.word.eastAsia,
        fallback:ui.entry('zh-TW',null).label,rawName:api.templateName(tw.id,'zh-TW')};
      editor.dispose();
      const custom=ui.mount(main,{label:'自訂抬頭',ui:'zh-TW'});
      letterLocaleUI.updateLabels(main,'en-SG');
      if (get('h1').hasAttribute('data-la-template')||get('h1').textContent!=='自訂抬頭')
        throw Error('自訂抬頭不應連動');
      custom.dispose();
      return {...output,automatic};
    });
    assert.deepEqual(errors,[]);
    for (const [tag,id,label,actual,region,locale,paper,unchanged,lang] of data.labels) {
      assert.equal(id,'tw-letter');
      assert(label&&label!==id,tag);
      assert.equal(actual,label);
      assert.deepEqual([region,locale,paper,unchanged,lang],['TW','zh-Hant-TW','A4',true,true]);
    }
    assert(data.rejected&&data.geo&&data.focused&&data.dirty);
    assert.equal(data.eastAsia,'zh-TW');
    assert.deepEqual(data.selection,[3,7]);
    assert.equal(data.changed,1);
    assert.equal(data.typed,'請核對臺灣地區欄位，案號 001 保持原樣。');
    assert.equal(data.number,'晴設字第1150000027號');
    assert.equal(data.date,'發文日期：中華民國115年12月21日');
    assert.equal(data.newName,'已登記名稱');
    assert.equal(data.fallback,'公函（臺灣地區）');
    console.log(JSON.stringify({engine:browser.version(),host:createHash('sha256').update(shared).digest('hex'),
      ...data},null,2));
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
