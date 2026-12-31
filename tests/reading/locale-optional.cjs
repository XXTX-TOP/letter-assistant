// One offline UI switch, synthetic rows only. No Office host, storage or downloads.
;(() => {
 'use strict';
 const assert=require('node:assert/strict');
 const {execFileSync}=require('node:child_process');
 const {readFileSync}=require('node:fs');
 const path=require('node:path');
 const {chromium}=require('playwright-core');
 const cwd=path.resolve(__dirname,'../..');
 const read=name=>readFileSync(path.join(cwd,'src',name),'utf8');
 const shell=execFileSync('python3',['-IB','tests/app-locale/fixture.py'],{cwd,encoding:'utf8',maxBuffer:2**20});
 const mark='<script id="laAppLocale">';
 assert.ok(shell.includes(mark));
 const hosted=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted';
 const tags=hosted?['zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','en-GB','en-SG','pt-MO','en-US']:['en-US'];
 const run=async()=>{
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.LA_CHROME||undefined,
   args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']});
  try{
   const page=await browser.newPage({offline:true,acceptDownloads:false,serviceWorkers:'block'});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('external request')});
   page.on('download',()=>errors.push('unexpected download'));
   await page.setContent(shell.replace(mark,()=>read('smart-format/dialog.html')+read('batch/dialog.html')+mark));
   await page.evaluate(()=>{
    const paragraph='"清空选择"',p={kind:'p',editable:true,node:{},style:{},text:()=>paragraph},table={kind:'table'};
    const sheet={headers:['方案对应','取消'],rows:[],name:'复用列对应关系'};
    Object.assign(window,{
     letterBatchCatalog:{list:()=>[{id:'catalog/工作联系函',title:'工作联系函',fields:[{key:'x',label:'确认删除'}]}]},
     letterBatchLedger:{},letterBatchRender:{},letterBatchMapping:{restore:()=>({x:1})},
     letterBatchFlow:{configure:t=>t,fields:()=>[],read:async()=>({sheet,warnings:[],mapping:{x:0}}),readable:e=>e.message},
     wordSource:{},wordReview:{compatible:()=>true,applicable:a=>a},wordStyle:{description:()=>'已收到保存回执'},
     download(){throw Error('unexpected download')},
     letterSmartFormat:{
      choices:{office:'单位常用'},roles:{body:'正文'},initial:()=>'body',
      file:async()=>({original:{box:{sections:1},spans:()=>new Set([p.node]),content:[p,table],tables:[table]},
       prediction:{rows:[{id:'w:0',uncertain:false},{id:'w:1'}]},
       blocks:[{id:'w:0',text:paragraph,kind:'paragraph'},{id:'w:1',text:'',kind:'table'}]}),
      plan:()=>({changes:[{id:'w:0',after:{size:12}}]})
     },
     letterTableCopy:{inspect:()=>[{index:0,eligible:true,summary:'表 1 · 2 行 × 3 列'}]},
     letterQuoteCopy:{inspect:()=>[{slot:0,start:0,end:paragraph.length,before:paragraph,after:'“清空选择”'}]}
    });
   });
   const scripts=['batch/labels.js','batch/dialog.js','reading/word-batch.js','reading/i18n.js','reading/launch.js'];
   await page.addScriptTag({content:scripts.map(read).join('\n;\n')});
   const result=await page.evaluate(async tags=>{
    const by=id=>document.getElementById(id),q=(root,s)=>root.querySelector(s);
    const {apply,text}=letterWorkbenchLabels,app=letterAppLocale;
    const ok=(value,message)=>{if(!value)throw Error(app.get().ui+' · '+message)};
    const settings=()=>JSON.stringify([app.get().document,app.get().region,app.get().paper]),initial=settings();
    const attach=(input,name,content='')=>{
     const transfer=new DataTransfer();
     transfer.items.add(new File([content],name));input.files=transfer.files;return input.onchange();
    };
    letterBatchUI.open();
    const mapping=by('batchDialog');
    await attach(by('bxBook'),'取消.xlsx');
    await attach(by('bxMapFile'),'清空选择.json','{}');
    const cells=by('bxMapDiff').querySelectorAll('td'),headers=by('bxMapDiff').querySelectorAll('th');
    ok(cells.length===3&&headers.length===3,'real mapping controls');
    const cellValues=Array.from(cells,n=>n.textContent).join('/');
    const use=by('bxMapUse').onclick;
    by('bxTag').value='清空选择';by('bxTag').setSelectionRange(1,3,'backward');
    const format=by('formatDialog'),status=by('sfStatus'),grid=by('sfGridLabel');
    grid.textContent='副本写入每页 26 行的目标网格';
    by('sfGrid').checked=true;
    status.dataset.error='false';status.textContent='已核对 3 段并请求另存，请在目标位置确认副本。';
    by('sfName').textContent='已收到保存回执';
    const rule=new Option('清空选择','saved');by('sfProfile').add(rule);rule.selected=true;
    const styles=document.createElement('dialog');styles.id='letterStylesPanel';
    styles.innerHTML='<div class="ls-grid"><div class="ls-edit"><details><summary>页面、版心与网格</summary>'+
     '<label class="ls-check"><input name="grid" type="checkbox" checked><span>启用目标网格</span></label>'+
     '<div class="ls-fields"><label><span>每行字数</span><input name="columns" placeholder="留空仅设行数" value="30"></label></div>'+
     '</details></div><div class="ls-show"><div class="ls-pitch">目标每页 26 行 · 格高 25.0 磅 · 每行 30 字 · 格宽 14.6 磅</div></div></div>';
    const workspace=document.createElement('dialog');workspace.className='lt-work';
    workspace.innerHTML='<dialog class="lt-question" aria-label="本机恢复"><h2>本机恢复</h2>'+
     '<p>找到 2 个标签和 1 份最近关闭。恢复后将继续在本浏览器明文保存稿件、附件及撤销内容，直到关闭并清除。</p>'+
     '<div class="lt-options"><button>取消</button><button>恢复并继续自动保存</button><button>删除恢复点</button></div></dialog>';
    const recovery=q(workspace,'.lt-question');
    const preview=document.createElement('dialog');preview.id='laTextReview';
    preview.innerHTML='<div class="lt-findings"><article><label><input type="checkbox" disabled><span class="lt-tip">提示</span>'+
     '<strong>中文段内直引号，建议成对替换</strong></label><div class="lt-sample">确认删除</div>'+
     '<div class="lt-actions"><small>中文标点建议 · 成对核对后单独修改</small></div></article></div>';
    letterWordBatch.open();
    const box=by('letterWordBatch'),rowBoxes=()=>[...box.querySelectorAll('.wb-row input')];
    await attach(q(box,'input[type=file]'),'清空选择.docx');
    // File.arrayBuffer() resolves asynchronously, but this dialog has no persistence.
    if(!rowBoxes().length)await new Promise((resolve,reject)=>{
     const watcher=new MutationObserver(()=>{
      if(!rowBoxes().length)return;
      watcher.disconnect();clearTimeout(timer);resolve();
     });
     const timer=setTimeout(()=>{watcher.disconnect();reject(Error('missing synthetic rows'))},1500);
     watcher.observe(q(box,'.wb-split > section'),{childList:true});
    });
    ok(rowBoxes().length===3,'body, table and quote pair');
    const bar=()=>[...box.querySelectorAll('.wb-bar > button')];
    const selection=()=>rowBoxes().map(el=>Number(el.checked)).join('');
    bar().at(-2).click();ok(selection()==='100','select all excludes opt-ins');
    rowBoxes()[1].click();rowBoxes()[2].click();
    const [bodyBox,tableBox,quoteBox]=rowBoxes();
    const clear=bar().at(-1),handler=clear.onclick;clear.focus();
    const receipt=q(box,'.wb-status');
    receipt.textContent='另存请求结束 · 1 份，失败 0 份。已收到保存回执';
    const expected={
     'en-US':['Clear selection','Restore and resume autosaving','Save confirmed','Apply mapping'],
     'pt-MO':['Limpar seleção','Recuperar e retomar a gravação automática','Gravação confirmada','Aplicar correspondências'],
     'zh-Hant-TW':['清除選取','復原並繼續自動儲存','已收到儲存回覆','套用欄位對應'],
     'zh-Hant-HK':['清除選取','復原並繼續自動儲存','已收到儲存回條','套用欄位對應'],
     'zh-Hans-CN':['清空选择','恢复并继续自动保存','已收到保存回执','应用列对应关系']
    };
    const protectedText=[...cells,by('sfName'),rule,q(box,'nav button'),q(box,'nav button > small:last-of-type'),
     q(box,'section > h3'),q(box,'section > p'),q(preview,'.lt-sample'),
     q(bodyBox.closest('.wb-row'),'.wb-text'),q(quoteBox.closest('.wb-row'),'.wb-text'),
     ...quoteBox.closest('.wb-row').querySelectorAll('small')];
    const blocked=protectedText.map(el=>[el.firstChild,'data']);
    blocked.push([by('bxTag'),'value'],[by('sfText'),'value'],[by('bxMask'),'value']);
    const panels=[mapping,format,styles,workspace,preview,box];
    const applyAll=()=>panels.forEach(apply);
    const log={};
    for(const lang of [...tags,'zh-Hans-CN']){
     const deny=()=>{throw Error('read or wrote private field')};
     for(const [el,key] of blocked)Object.defineProperty(el,key,{get:deny,set:deny,configurable:true});
     ok(app.setUI(lang)&&app.get().ui===lang,'set locale');
     applyAll();
     const changes=new MutationObserver(()=>{});
     for(const panel of panels)changes.observe(panel,{attributes:true,characterData:true,childList:true,subtree:true});
     applyAll();
     ok(!changes.takeRecords().length,'repeated apply mutated the UI');changes.disconnect();
     for(const [el,key] of blocked)delete el[key];
     const [action,restore,saved,map]=expected[lang]||expected[lang==='zh-Hant-MO'?'zh-Hant-HK':'en-US'];
     ok(settings()===initial&&document.activeElement===clear&&clear.onclick===handler,'document, focus and handler');
     ok(clear.textContent===action&&selection()==='111','translated clear button and kept selection');
     ok(by('bxMapUse').textContent===map&&by('bxMapUse').onclick===use&&
      headers[2].textContent===letterBatchLabel('方案对应')&&by('bxMapTitle').textContent===q(mapping,'#bxMapDiff table').getAttribute('aria-label'),'mapped labels');
     ok(Array.from(cells,n=>n.textContent).join('/')===cellValues&&by('bxTag').value==='清空选择'&&
      by('bxTag').selectionStart===1&&by('bxTag').selectionEnd===3&&by('bxTag').selectionDirection==='backward'&&
      by('bxMask').value==='{序号}-{标题}'&&rule.selected&&rule.text==='清空选择','headers, file naming and template');
     ok(by('sfGrid').checked&&grid.textContent===text('副本写入每页 {0} 行的目标网格',26)&&
      q(styles,'[name=columns]').value==='30'&&q(styles,'.ls-pitch').textContent.includes(lang==='pt-MO'?'25,0':'25.0'),'line grid');
     ok(q(recovery,'h2').textContent===recovery.getAttribute('aria-label')&&
      q(recovery,'button:nth-child(2)').textContent===restore&&q(recovery,'p').textContent.includes('2'),'recovery actions');
     ok(q(preview,'strong').textContent===text('中文段内直引号，建议成对替换')&&q(preview,'input').disabled,'manual quote');
     ok(quoteBox.getAttribute('aria-label')===text('第 {0} 段 · 第 {1} 位 · 成对引号',1,1)&&
      q(quoteBox.closest('.wb-row'),'strong').textContent==='3 · '+quoteBox.getAttribute('aria-label'),'quote position');
     ok(tableBox.getAttribute('aria-label')===text('表 {0} 转为三线表',1)&&
      q(tableBox.closest('.wb-row'),'.wb-text').textContent===text('表 {0} · {1} 行 × {2} 列',1,2,3),'table size');
     ok(receipt.textContent.endsWith(saved)&&status.textContent===text('已核对 {0} 段并请求另存，请在目标位置确认副本。',3),'save request vs confirmation');
     if(lang==='en-US'){
      ok(q(recovery,'p').textContent.includes('plain text')&&status.textContent.includes('Save requested.')&&
       grid.textContent.includes('26 lines per page')&&quoteBox.getAttribute('aria-label').includes('Quote pair'),'English details');
      ok(!/[一-龥]/.test(q(box,':scope > p').textContent)&&text('未收到完整保存回执，请核对目标位置。').includes('incomplete'),'intro and incomplete receipt');
      log.en={clear:action,grid:grid.textContent,requested:status.textContent,receipt:receipt.textContent};
     }
    }
    ok(receipt.textContent==='另存请求结束 · 1 份，失败 0 份。已收到保存回执'&&
     q(box,'section > h3').textContent==='1 · 清空选择.docx'&&q(quoteBox.closest('.wb-row'),'.wb-text').textContent==='"清空选择"','restored original and names');
    app.setUI('en-US');
    // Drive actual handlers. If the clear action ever reads the translated caption, this fails.
    ok(clear.textContent==='Clear selection','real refresh hook');
    clear.textContent='Select all eligible paragraphs';clear.click();
    ok(selection()==='000','clear all by identity');
    rowBoxes()[1].click();rowBoxes()[2].click();bar().at(-3).click();
    ok(selection()==='111','body selection preserves optional items');
    bar().at(-1).click();ok(selection()==='000','localized clear action after re-render');
    ok(q(box,'footer .wb-primary').disabled,'no empty generation');
    await by('bxMapUse').onclick();
    ok(q(by('bxScroll'),'select').value==='1'&&q(by('bxScroll'),'select').selectedOptions[0].text==='2 · 取消','mapping action uses column ID');
    return {...log,languages:[...tags,'zh-Hans-CN'],protected:blocked.length,selection:'100 -> 111 -> 000 -> 111 -> 000'};
   },tags);
   assert.deepEqual(errors,[]);
   console.log('PASS',JSON.stringify(result));
  }finally{await browser.close()}
 };
 run().catch(error=>{console.error(error);process.exitCode=1});
})();
