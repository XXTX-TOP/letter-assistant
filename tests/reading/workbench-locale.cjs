// One offline shell. Exercise the real controls, with synthetic findings and no documents.
;(() => {
 'use strict';
 const assert=require('node:assert/strict');
 const fs=require('node:fs'),path=require('node:path');
 const {execFileSync}=require('node:child_process');
 const {chromium}=require('playwright-core');
 const cwd=path.resolve(__dirname,'../..');
 const read=name=>fs.readFileSync(path.join(cwd,'src',name),'utf8');
 const hosted=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted';
 const tags=hosted?['zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','en-GB','en-SG','pt-MO','en-US']:['en-US'];
 tags.push('zh-Hans-CN');
 const shell=execFileSync('python3',['-IB','tests/app-locale/fixture.py'],{cwd,encoding:'utf8',maxBuffer:2**20});
 const mark='<script id="laAppLocale">';
 assert.ok(shell.includes(mark));
 const scripts=['reading/i18n.js','reading/spread.js','reading/tabs.js','smart-format/engine.js',
  'smart-format/dialog.js','reading/word-batch.js','reading/tools.js','reading/buttons.js'].map(read).join('\n;\n');
 const code=read('reading/i18n.js');
 assert.doesNotMatch(code,/\b(?:MutationObserver|TreeWalker|localStorage|fetch)\b|\.(?:innerHTML|innerText|textContent|value|files)\b/);
 async function run(){
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.LA_CHROME||undefined,
   args:['--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run']});
  try{
   const page=await browser.newPage({offline:true,acceptDownloads:false,serviceWorkers:'block'});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('external request')});
   page.on('download',()=>errors.push('download'));
   await page.setContent(shell.replace(mark,()=>read('smart-format/dialog.html')+mark));
   await page.evaluate(()=>{
    const scan=()=>[{start:4,end:5,level:'warning',reason:'应用',original:',',suggestion:'，',
     safe:true,source:'撤销',scope:'文书工具',rule:'example'}];
    Object.assign(window,{
     zoom(){},prepareTemplateDialog(){},projectUI:{active:false},revision:1,letterIdentity:'sample',
     formatUI:{bodyStyled:()=>false},letterModel:()=>({}),getDraft:()=>({}),
     letterFormatSource:{fromText:()=>({blocks:[]})},letterChecks:{scan},letterClean:{scan},
     wordSource:{},wordStyle:{},download(){throw Error('unexpected download')}
    });
   });
   await page.addScriptTag({content:scripts});
   const data=await page.evaluate(tags=>{
    const app=letterAppLocale,{apply,text}=letterWorkbenchLabels;
    const find=sel=>document.querySelector(sel),by=id=>document.getElementById(id);
    function ok(value,name){if(!value)throw Error(app.get().ui+' '+name)}
    const original=app.get(),doc=()=>JSON.stringify([app.get().document,app.get().region,app.get().paper]);
    const state=doc();
    const expected={
     'zh-Hans-CN':['忽略','纸张颜色','多文档工作台'],
     'zh-Hant-HK':['略過','紙張顏色','多份文件工作區'],
     'zh-Hant-MO':['略過','紙張顏色','多份文件工作區'],
     'zh-Hant-TW':['略過','紙張色彩','多文件工作區'],
     'en-GB':['Ignore','Paper colour','Document workspace'],
     'en-SG':['Ignore','Paper colour','Document workspace'],
     'en-US':['Ignore','Paper color','Document workspace'],
     'pt-MO':['Ignorar','Cor do papel','Área de documentos']
    };
    const check=(root,expect,privateNodes=[])=>{
     for(const lang of tags){
      ok(app.setUI(lang)&&app.get().ui===lang,'locale');
      // An unexpected read is a failure even if the user text happens to be unchanged.
      const deny=()=>{throw Error('read private value')};
      for(const [node,key] of privateNodes)Object.defineProperty(node,key,{get:deny,configurable:true});
      apply(root);
      const m=new MutationObserver(()=>{});
      m.observe(root,{subtree:true,childList:true,attributes:true,characterData:true});
      apply(root);
      ok(!m.takeRecords().length,'second apply mutated '+(root.id||root.className));m.disconnect();
      for(const [node,key] of privateNodes)delete node[key];
      ok(state===doc(),'document settings changed');
      expect(lang);
     }
    };
    const logs={};
    ok(original.ui==='zh-Hans-CN','fresh shell');
    ok(text('规则名 {0}',1)==='规则名 {0}'&&text('__proto__')==='__proto__','unknown key');
    const body=by('body');
    body.value='文书工具,撤销';
    const raw=body.value;
    const sheets=by('sheets');
    const sample=document.createElement('div');sample.textContent='单页';
    sheets.replaceChildren(sample,document.createElement('div'));
    letterSpread.mount();
    const view=find('.view > .tool'),options=by('laReadOptions'),trigger=by('laReadView');
    const fit=by('fit'),svg=fit.querySelector('svg'),percentage=by('zoom');
    percentage.textContent='72%';
    options.querySelector('[data-choice=double]').click();
    letterSpread.layout(sheets,1200,580,1);
    options.querySelector('[data-choice=warm]').click();
    const pageText='原稿 · '+letterSpread.range(0,2)+' / 2 页';
    by('pages').textContent=pageText;

    check(view,lang=>{
     ok(options.querySelectorAll('[role=group]')[1].getAttribute('aria-label')===expected[lang][1],'paper label');
     ok(trigger.title===trigger.getAttribute('aria-label')&&trigger.title.includes(text('双页'))&&
      trigger.title.includes(text('暖米')),'spread name');
     ok(options.querySelector('[data-choice=warm]').getAttribute('aria-pressed')==='true','pressed');
     ok(by('plus').title===by('plus').getAttribute('aria-label')&&fit.firstElementChild===svg,'zoom glyph');
     ok(percentage.textContent==='72%'&&sample.textContent==='单页','zoom and page contents');
     ok(by('pages').textContent.includes('1–2 / 2'),'page pair');
     if(lang==='en-US'){
      ok(options.querySelectorAll('[role=group]')[1].getAttribute('aria-label')===expected[lang][1],'paper label');
     ok(trigger.title==='Reading view · Two pages · Cream','reading view');
      ok(by('pages').textContent==='Original · 1–2 / 2'&&by('plus').title==='Zoom in','pages and zoom');
      logs.previousMeter=app.meter('pages',pageText);
      logs.pair=by('pages').textContent;
     }
    },[[sample.firstChild,'data']]);
    ok(by('pages').textContent===pageText&&trigger.title==='阅读视图 · 双页 · 暖米','reading restore');
    body.focus();body.setSelectionRange(1,3,'backward');
    check(by('laWriting'),()=>{
     ok(by('laWriting').textContent===app.text('menu.documentTools'),'tools button');
     ok(document.activeElement===body&&body.selectionStart===1&&body.selectionEnd===3&&body.selectionDirection==='backward','caret');
    },[[body,'value']]);
    by('laWriting').click();
    const box=by('laToolbox'),proof=box.querySelector('button[data-tool=proof]');
    check(box,lang=>{
     ok(box.getAttribute('aria-labelledby')==='laToolboxLabel'&&by('laToolboxLabel').textContent===app.text('menu.documentTools'),'toolbox title');
     ok(proof.dataset.tool==='proof'&&proof.querySelector('b').textContent===app.text('menu.textCleanup'),'tool id');
     ok(box.querySelector('.lt-close').getAttribute('aria-label')===app.text('menu.close'),'close label');
     if(lang==='en-US')ok(box.querySelectorAll('.lt-cards small').length===7&&!/[\u3400-\u9fff]/.test(box.textContent),'card hints');
    });
    app.setUI('en-US');apply(box);proof.click();
    const review=by('laTextReview'),pick=review.querySelector('select');
    apply(review); // The heading was already translated by tools.js at creation.
    pick.value='clean';pick.dispatchEvent(new Event('change'));
    const quote=review.querySelector('.lt-sample'),reason=review.querySelector('strong');
    review.querySelector('input').click();
    check(review,lang=>{
     ok(by('laTextReviewLabel').textContent===app.text('menu.textCleanup'),'pre-localised title');
     ok([...review.querySelectorAll('.lt-actions button')].some(b=>b.textContent===expected[lang][0]),'ignore label');
     ok(pick.value==='clean'&&review.querySelector('input').checked,'review state');
     ok(quote.textContent.includes('文书工具')&&reason.textContent==='应用','finding');
     if(lang==='en-US'){
      ok(pick.getAttribute('aria-label')==='Check scope'&&pick.selectedOptions[0].text==='Clean up text','review selector');
      logs.review=review.querySelector('button.primary').textContent;
      ok(logs.review==='Apply fixes (1)'&&review.querySelector('[data-action=fix]').textContent==='Fix','review actions');
     }
    },[[quote.firstChild,'data'],[reason.firstChild,'data']]);
    app.setUI('en-US');apply(review);
    [...review.querySelectorAll('.lt-actions button')].find(b=>b.textContent==='Ignore').click();
    apply(review);
    ok(review.querySelector('.lt-status').textContent.includes('Ignored this time')&&body.value===raw,'ignore and repaint');
    review.close();

    const format=by('formatDialog'),input=by('sfText'),style=by('sfProfile');
    const saved=style.querySelector('[value=saved]'),font=by('sfFace');
    by('sfName').textContent='上一页';by('sfName').title='上一页';
    by('sfRows').textContent='全不选';by('sfStatus').textContent='撤销';
    input.value='通知\n收起';font.selectedIndex=1;saved.text='应用';style.value='saved';
    by('sfCount').textContent='5 个字符';by('sfRange').textContent='第 1–24 段，共 30 段';
    check(format,lang=>{
     ok(style.value==='saved'&&saved.text==='应用'&&font.value==='黑体','font and rule');
     ok(input.value==='通知\n收起'&&by('sfName').title==='上一页'&&by('sfRows').textContent==='全不选'&&by('sfStatus').textContent==='撤销','document and messages');
     ok(by('sfProfile').getAttribute('aria-label')===app.text('panel.sfProfile'),'style aria');
     if(lang==='en-US'){
      ok(style.querySelector('[value=office]').text==='Organization preset','preset');
      ok(by('sfSave').textContent===app.text('panel.sfSave')&&by('sfRange').textContent==='Paragraphs 1–24 of 30','formatting labels');
     }
    },[[input,'value'],[saved.firstChild,'data'],[by('sfRows').firstChild,'data'],[by('sfName').firstChild,'data'],[by('sfStatus').firstChild,'data']]);
    ok(by('sfCount').textContent==='5 个字符','character count restored');
    letterWordBatch.open();
    const batch=by('letterWordBatch'),file=document.createElement('button');
    file.textContent='关闭';batch.querySelector('nav').append(file);
    check(batch,lang=>{
     ok(file.textContent==='关闭','filename');
     if(lang==='en-US')ok(batch.querySelector('nav').getAttribute('aria-label')==='Originals and copies','batch navigation');
    },[[file.firstChild,'data']]);
    batch.close();
    ok(letterTabs.open(),'multi-document workspace');
    const workspace=find('dialog.lt-work'),draft=workspace.querySelector('textarea.lt-body');
    const subject=workspace.querySelector('input.lt-subject'),tab=workspace.querySelector('button.lt-tab');
    subject.value='撤销';subject.dispatchEvent(new Event('input'));
    draft.value='应用 · 报告 À';draft.dispatchEvent(new Event('input'));
    draft.focus();draft.setSelectionRange(1,5,'backward');
    const name=tab.textContent,handler=workspace.querySelector('.lt-tools button').onclick;
    check(workspace,lang=>{
     ok(document.activeElement===draft&&draft.selectionStart===1&&draft.selectionEnd===5&&draft.selectionDirection==='backward','draft focus and selection');
     ok(workspace.getAttribute('aria-label')===expected[lang][2],'workspace translation');
     ok(tab.textContent===name&&tab.title===name&&draft.value==='应用 · 报告 À'&&subject.value==='撤销','tab data');
     ok(workspace.getAttribute('aria-label')===workspace.querySelector('strong').textContent,'workspace accessible name');
     ok(workspace.querySelector('.lt-tools button').onclick===handler,'undo handler');
     if(lang==='en-US'){
      logs.tabs=workspace.getAttribute('aria-label');
      ok(logs.tabs==='Document workspace'&&workspace.querySelector('.lt-bar button').textContent==='‹ Document center','US workspace');
      ok(workspace.querySelector('[data-lt-action=word]').textContent==='Open Word'&&
       workspace.querySelector('[data-lt-action=reopen]').textContent===text('最近关闭 ({0})',0),'translated commands');
      ok(draft.placeholder==='Start writing here…'&&draft.getAttribute('aria-label')==='Letter body','editor labels');
     }
    },[[draft,'value'],[subject,'value'],[tab.firstChild,'data']]);
    const group=workspace.querySelector('.lt-tools [data-lt-action=group]');
    group.click();
    const prompt=workspace.querySelector('dialog.lt-question'),field=prompt.querySelector('.lt-name');
    field.value='应用';const groupName=document.createElement('button');
    groupName.textContent='撤销';prompt.querySelector('.lt-options:last-child').append(groupName);
    check(prompt,lang=>{
     ok(groupName.textContent==='撤销'&&field.value==='应用','private group name');
     if(lang==='en-US')ok(prompt.querySelector('.lt-options > button:nth-child(2)').textContent==='Apply','group apply');
    },[[groupName.firstChild,'data'],[field,'value']]);
    prompt.querySelector('.lt-options button').click();
    workspace.querySelector('.lt-close').click();
    const close=workspace.querySelector('dialog.lt-question');
    check(close,()=>{},[[close.querySelector('p').firstChild,'data']]);
    close.querySelector('.lt-options button:nth-child(2)').click();
    const reopen=workspace.querySelector('.lt-bar > [data-lt-action=reopen]');
    const openFile=workspace.querySelector('.lt-bar > [data-lt-action=word]');
    ok(reopen&&openFile&&reopen!==openFile&&!reopen.disabled,'separate Word and recent actions');
    ok(openFile.textContent===text('打开 Word')&&reopen.textContent===text('最近关闭 ({0})',1),'recent count and Word command');
    apply(reopen);reopen.click();
    const recent=workspace.querySelector('dialog.lt-question[open]');
    ok(recent,'reopen must display the recently closed list');
    const entry=recent.querySelector('button:nth-child(2)');
    const heading=recent.querySelector('h2');
    entry.firstChild.data='取消'; // Same text as the real Cancel button, but here a draft name.
    check(recent,lang=>{
     ok(heading.textContent===recent.getAttribute('aria-label')&&heading.textContent===text('最近关闭'),'recent header');
     ok(entry.textContent==='取消'&&recent.querySelector('button').textContent===app.text('menu.cancel'),'recent name');
     if(lang==='en-US')logs.recent=[recent.querySelector('button').textContent,entry.textContent];
    },[[entry.firstChild,'data']]);
    const unrelated=document.createElement('div');
    unrelated.innerHTML='<button>文书工具</button><span>缩小</span>';
    app.setUI('en-US');apply(unrelated);apply(document);apply(document.body);
    ok(unrelated.textContent==='文书工具缩小'&&body.value===raw,'unowned content');
    return logs;
   },tags);
   assert.deepEqual(errors,[]);
   console.log('PASS offline workbench',tags.join(' → '),JSON.stringify(data));
   console.log('PASS repeated apply, edit focus, selection, untouched inputs, names, findings, accessibility, action IDs and page scale');
  }finally{await browser.close()}
 }
 run().catch(e=>{console.error(e);process.exitCode=1});
})();
