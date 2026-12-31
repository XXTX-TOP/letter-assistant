// One offline UI. Use the real lazy loader and controls, no stored draft or OS window.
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
 const groups={letterWorkbenchLabels:'reading/i18n.js',letterTabs:'reading/tabs.js',letterFooterCopy:'reading/footer-copy.js'};
 const inert=Object.entries(groups).map(([k,p])=>'<template id="lazy-'+k+'"><script>'+read(p)+'</script></template>').join('');
 const launch=read('reading/launch.js').replace('/*LETTER_TOOL_GROUPS*/',Object.keys(groups).map(k=>"register('"+k+"','lazy-"+k+"');").join('\n'));
 const run=async()=>{
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.LA_CHROME||undefined,
   args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']});
  try{
   const page=await browser.newPage({offline:true,acceptDownloads:false,serviceWorkers:'block'});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
   page.on('download',()=>errors.push('download'));
   page.on('popup',()=>errors.push('unexpected window'));
   await page.setContent(shell.replace(mark,()=>read('smart-format/dialog.html')+'<style>'+read('reading/tabs.css')+'</style>'+inert+mark));
   await page.evaluate(()=>{
    const style={font:'宋体',size:14,line:520,rule:'exact',indent:560,chars:''};
    const original='分离当前稿件？';
    // Allow the real footer writer to inspect an existing header and stop before saving.
    Object.assign(window,{
     scale:0, // Start in the editor's default fit-to-width mode.
     prepareTemplateDialog(){},download(){throw Error('unexpected save')},
     northLayout:{units:{mm:t=>t*25.4/1440,px:t=>t/15,pt:t=>t/20}},
     wordSource:{open:async()=>({pkg:{headers:new Set(['header']),doc:document.implementation.createDocument(null,'doc')}})},
     letterFormatSource:{readonlyByline:()=>null},
     letterSmartFormat:{
      roles:{body:'正文'},choices:{office:'单位常用'},kinds:{letter:'联系函',notice:'通知'},
      profile:()=>({body:style}),initial:()=>'body',
      file:async()=>({profileId:'saved',prediction:{kind:'letter',alternatives:[{id:'notice'}],rows:[{id:'p'}]},
       blocks:[{id:'p',text:original,kind:'paragraph'}]}),
      plan:()=>({changes:[{id:'p',after:style}],skipped:[]}),
      output(doc,profile,rule){
       if(profile!=='saved'||!rule.applyFooter||doc.blocks[0].text!==original)throw Error('invalid model');
       return letterFooterCopy.apply(new Blob(['synthetic']),rule.footer);
      }
     }
    });
   });
   // This fixture deliberately omits the rest of the editor. Load its real
   // content-width calculation before word-view installs its ResizeObserver.
   const widths=read('preview.js').match(/^function previewDeskWidth\(desk\)\{[\s\S]*?^\}/gm);
   assert.equal(widths?.length,1);
   await page.addScriptTag({content:[widths[0],...['word-style.js','word-review.js','word-view.js','reading/styles.js','smart-format/dialog.js'].map(read),launch].join('\n;\n')});
   const result=await page.evaluate(async tags=>{
    // Exercise the pull-based path too. ResizeObserver may run after the UI
    // assertions on a fast machine, obscuring a missing dependency.
    wordView.zoom();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const app=letterAppLocale,refresh=letterWorkbenchRefresh,by=id=>document.getElementById(id);
    const ok=(v,why)=>{if(!v)throw Error(app.get().ui+' · '+why)};
    const cold=k=>typeof Object.getOwnPropertyDescriptor(window,k)?.get==='function';
    const doc=()=>JSON.stringify([app.get().document,app.get().region,app.get().paper]),initial=doc();
    const ui=lang=>ok(app.setUI(lang)&&app.get().ui===lang&&doc()===initial,'UI only');
    const guard=(targets,fn)=>{
     const deny=()=>{throw Error('read or wrote protected content')};
     for(const [el,key] of targets)Object.defineProperty(el,key,{configurable:true,get:deny,set:deny});
     try{fn()}finally{for(const [el,key] of targets)delete el[key]}
    };
    const option='副本按规则添加页码',label='分离当前稿件？';
    const spec={position:'outside',font:'仿宋_GB2312',size:12.5,style:'of'};
    letterStyles.open({profile:letterSmartFormat.profile(),name:option,footer:spec});
    const box=by('letterStylesPanel'),field=k=>box.querySelector('[name="'+k+'"]'),name=field('name');
    const preview=box.querySelector('.ls-footer-preview'),legs=()=>[...preview.querySelectorAll('.ls-footer-line')];
    const side=field('footerPosition'),face=field('footerFont'),format=field('footerStyle'),size=field('footerSize');
    const onchange=side.onchange;
    refresh(box);
    ok(cold('letterWorkbenchLabels')&&cold('letterTabs')&&cold('letterFooterCopy'),'lazy start');
    const expect={
     'zh-Hant-HK':['設定頁碼','奇數頁 · 靠右','按規則在副本加入頁碼','分拆','頁首'],
     'zh-Hant-TW':['設定頁碼','奇數頁 · 靠右','依規則在副本加入頁碼','分離','頁首'],
     'en-US':['Set up page numbers','Odd page · Right','Add page numbers to the copy using this rule','Detach','header'],
     'pt-MO':['Configurar números de página','Página ímpar · À direita','Adicionar números de página à cópia conforme a regra','Separar','cabeçalho']
    };
    const expected=lang=>expect[lang]||expect[lang==='zh-Hant-MO'?'zh-Hant-HK':'en-US'];
    name.focus();name.setSelectionRange(1,5,'backward');
    const protectedFields=[name,face,format,size,side].map(el=>[el,'value']);
    protectedFields.push([box.querySelector('.ls-sheet p').firstChild,'data'],...legs().map(row=>[row.lastElementChild.firstChild,'data']));
    for(const lang of tags){
     guard(protectedFields,()=>{ui(lang);refresh(box)});
     const [toggle,odd]=expected(lang);
     ok(field('footer').nextElementSibling.textContent===toggle&&field('footer').checked,'footer label');
     ok(legs()[0].firstElementChild.textContent===odd&&legs()[1].lastElementChild.textContent==='第 2 页 共 8 页','position vs output');
     ok(preview.firstElementChild.textContent.includes(lang==='pt-MO'?'12,5':'12.5'),'half point');
     ok(document.activeElement===name&&name.selectionStart===1&&name.selectionEnd===5&&name.selectionDirection==='backward','rule selection');
     ok(name.value===option&&side.value==='outside'&&face.value===spec.font&&size.value==='12.5'&&format.value==='of'&&side.onchange===onchange,'rule data');
    }
    const tr=letterWorkbenchLabels.text;
    ok(side.options[0].text==='Center'&&format.selectedOptions[0].text==='Page 1 of 8 (Chinese)'&&
     face.selectedOptions[0].text==='FangSong_GB2312'&&face.options[2].text==='Kaiti','English choices');
    ui('zh-Hans-CN');refresh(box);
    ok(format.selectedOptions[0].text==='第 1 页 共 8 页'&&side.selectedOptions[0].text==='外侧'&&
     face.selectedOptions[0].text===spec.font,'restore original labels');
    ui('en-US');refresh(box);
    side.value='inside';side.onchange();refresh(preview);
    ok(legs()[0].firstElementChild.textContent==='Odd page · Left'&&legs()[1].firstElementChild.textContent==='Even page · Right'&&
     legs()[1].lastElementChild.style.textAlign==='right','inside on facing pages');
    const feedback=box.querySelector('[role=status]');
    size.value='12.2';size.oninput();refresh(feedback);
    ok(preview.hidden&&feedback.textContent.includes('0.5 pt'),'invalid step');
    size.value='12.5';size.oninput();refresh(preview);
    field('select').click();
    const selected=letterStyles.current();
    ok(selected.name===option&&selected.footer.position==='inside'&&selected.footer.font===spec.font&&
     selected.footer.size===12.5&&selected.footer.style==='of','rule selected by ID');

    letterFormatDialog.open([{name:'设置页码.docx'}]);await Promise.resolve();
    const sf=by('formatDialog'),footer=by('sfFooter'),status=by('sfStatus'),handler=footer.onchange;
    ok(!footer.checked&&!footer.disabled&&cold('letterFooterCopy'),'separate opt-in');
    footer.click();
    ok(by('sfScope').textContent.includes('original paper')&&by('sfScope').textContent.endsWith('Notice'),'scope and alternatives · '+by('sfScope').textContent+' / '+status.textContent);
    ok(footer.checked&&status.textContent.includes('will be added')&&cold('letterFooterCopy'),'intent, not a receipt');
    await by('sfSave').onclick();refresh(status);
    ok(!cold('letterFooterCopy')&&status.dataset.error==='true'&&status.textContent.includes('original is unchanged'),'blocked copy');
    const conflict=status.textContent,custom=by('sfProfile').selectedOptions[0];
    const noRead=[[by('sfName').firstChild,'data'],[by('sfText'),'value'],[custom.firstChild,'data'],
     ...[...by('sfRows').querySelectorAll('p')].map(p=>[p.firstChild,'data'])];
    for(const lang of tags){
     guard(noRead,()=>{ui(lang);refresh(sf)});
     const [,,action,,reason]=expected(lang);
     ok(by('sfFooterLabel').textContent===action&&status.textContent.includes(reason),'footer option and conflict');
     ok(footer.checked&&footer.onchange===handler&&custom.selected&&custom.text==='已选 · '+option&&
      by('sfName').textContent==='设置页码.docx'&&by('sfRows').querySelector('p').textContent===label,'file, rule name and original');
    }
    by('sfUndo').click();ok(!footer.checked,'undo keeps its action');by('sfClose').click();

    // An inert second document in the same page, never a browser popup.
    const child=document.implementation.createHTMLDocument('');
    const fake=Object.assign(new EventTarget(),{document:child,closed:false,close(){this.closed=true}});
    window.open=()=>fake.closed?null:fake;
    ok(cold('letterTabs')&&letterTabs.open(),'workspace');
    const work=document.querySelector('dialog.lt-work'),find=s=>work.querySelector(s);
    const split=find('[data-lt-action=detach]'),onSplit=split.onclick,tab=find('.lt-tab');
    const title=find('.lt-subject'),body=find('.lt-body'),draft='第 1 页 共 8 页 · não alterar';
    title.value='分离';title.dispatchEvent(new Event('input'));
    body.focus();body.value=draft;body.dispatchEvent(new Event('input'));body.setSelectionRange(1,5,'backward');
    const range=el=>el.selectionStart===1&&el.selectionEnd===5&&el.selectionDirection==='backward';
    const tabName=tab.textContent;
    split.click();
    const prompt=find('.lt-question'),go=prompt.querySelector('button:last-child'),onGo=go.onclick;
    for(const lang of tags){
     guard([[title,'value'],[body,'value'],[tab.firstChild,'data']],()=>{ui(lang);refresh(prompt)});
     ok(prompt.getAttribute('aria-label')===prompt.querySelector('h2').textContent&&go.textContent===expected(lang)[3]&&
      go.onclick===onGo&&tab.textContent===tabName&&range(body),'prompt and untouched tab');
    }
    ok(prompt.querySelector('p').textContent.includes('Keep the main window open'),'detach explanation');
    go.click();
    const root=child.querySelector('main.lt-child'),childBody=root.querySelector('.lt-body'),join=root.querySelector('.lt-primary');
    const indicator=find('.lt-foot [role=status]'),joinHandler=join.onclick;
    refresh(root,work);
    ok(child.title===tr('工作联系函 · 独立编辑')&&child.title==='Business letter · Separate editor'&&
     join.textContent==='Return to main window'&&indicator.textContent.includes('separate window')&&
     split.textContent==='Reattach window'&&root.querySelector('.lt-kicker').textContent.includes('Title and body'),'separate editor');
    childBody.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
    guard([[childBody,'value'],[root.querySelector('.lt-subject'),'value']],()=>{ui('zh-Hans-CN');refresh(root,work)});
    ok(child.title==='工作联系函 · 独立编辑'&&join.textContent==='收回主窗口'&&join.disabled&&join.onclick===joinHandler&&
     !letterTabs.rejoin()&&childBody.value===draft&&range(childBody),'composition is still active');
    childBody.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
    ui('en-US');refresh(root);
    join.click();refresh(work);
    const returned=find('.lt-body');
    ok(fake.closed&&find('.lt-subject').value==='分离'&&returned.value===draft&&range(returned)&&
     document.activeElement===returned&&split.onclick===onSplit&&indicator.textContent.includes('not inserted'),'reattach and restore');
    split.click();find('.lt-options button:last-child').click();refresh(indicator);
    ok(indicator.textContent.includes('unavailable')&&returned.value===draft,'blocked popup');
    const observer=new MutationObserver(()=>{});
    observer.observe(work,{attributes:true,characterData:true,childList:true,subtree:true});
    refresh(work);refresh(work);
    ok(!observer.takeRecords().length,'repeat refresh');observer.disconnect();
    return {languages:[...tags,'zh-Hans-CN'],conflict,protected:protectedFields.length+noRead.length,
     selection:returned.selectionDirection,blocked:indicator.textContent};
   },tags).catch(e=>{if(errors.length)console.error(errors);throw e});
   assert.deepEqual(errors,[]);
   console.log('PASS',JSON.stringify(result));
  }finally{await browser.close()}
 };
 run().catch(error=>{console.error(error);process.exitCode=1});
})();
