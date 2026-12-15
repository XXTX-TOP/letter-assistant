// Offline synthetic editing on GitHub-hosted runners. Start long tests via soak.yml.
'use strict';
require('./hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const {setTimeout:wait}=require('node:timers/promises');
const assert=require('node:assert/strict');
(async()=>{
 const minutes=Number(process.argv[4]||0);assert(Number.isFinite(minutes)&&minutes>=0&&minutes<=1440);
 const browser=await chromium.launch({channel:process.argv[3]||'msedge',headless:true});
 try{
  const page=await browser.newPage({offline:true,viewport:{width:1300,height:910}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  const cdp=await page.context().newCDPSession(page);
  await page.goto(pathToFileURL(process.argv[2]).href);
  await page.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   const make=(name,fields)=>({...projectDocs.blank(name),...fields});
   const row=i=>'记录'+i+'：请核实现场进度和安排。';
   window.cases=[
    make('会议纪要',{title:'测试会议',body:'讨论事项',rows:Array.from({length:200},(_,i)=>[row(i),'甲组','另行确认'])}),
    make('整改通知书',{issuer:'示例服务中心',body:'检查记录',rect:{actions:'按记录逐项复查。',due:'按约定时间。',receipt:'both',log:true}}),
    make('工程维改工作报告',{title:'示例工程维改工作报告',body:'本期督办',job:{project:'示例',areas:Array.from({length:3},(_,i)=>({
     name:'分区'+(i+1),total:'200',closed:'108',progress:Array.from({length:70},(_,k)=>row(k)).join('\n')}))}}),
    make('温馨提示',{title:'现场通行温馨提示',issuer:'示例客户服务中心',body:'请核对资料。',showDate:false}),
    make('对外通知',{title:'关于现场检查的通知',issuer:'示例服务中心',body:'时间：待确认。'}),
    make('公告',{title:'协作公告',issuer:'测试项目',body:Array.from({length:400},(_,i)=>row(i)).join('\n')}),
    make('项目请示',{title:'关于示例园区采购固定资产的请示',body:'请核对拟购品类和既有库存。',
     request:{project:'示例园区',category:'固定资产采购',serial:'7',terms:'请核对报价及交付要求。',decision:'请审定本次采购方案。'}}),
    make('户内整改日报',{daily:{...dailyReport.blank(),project:'样本',total:'30',closed:'10',open:'20',soldTotal:'18',soldClosed:'6',unsoldTotal:'12',unsoldClosed:'4',urgentTotal:'6',urgentClosed:'2',urgentHomes:'3',urgentFull:'1',workRates:[{company:'示例甲',trade:'强电',total:'18',closed:'6'},{company:'示例甲',trade:'门窗',total:'12',closed:'4'}],firms:[dailyReport.firm(),dailyReport.firm()]}})
   ];
   const ranges=[[0,2,3,'FF0000']];
   for(const type of projectContract.variants){
    const contract=projectContract.blank(type);
    contract.a.name='示例';
    window.cases.push(make(projectContract.kind,{contract,marks:{'contract.a.name':ranges}}));
   }
   for(const [kind,def] of workForms.records){
    const d=projectDocs.blank(kind),k=def.assessment?'detail':def.resident?'issuer':!def.id?'subject':def.id===12?'summary':def.schedule?'issuer':def.elevator?def.id===21?'risks':'venue':'project';
    d.sheet[k]='示例';
    if(def.photo)d.sheet.photos=[{url:requestLogo,w:247,h:71}];
    if(def.columns){
     const key=def.interview?'issue':def.schedule?'area':def.id===45?'content':'name';
     if(!Object.hasOwnProperty.call(def.columns,key))throw Error('missing test column '+kind+' '+key);
     d.sheet.entries=Array.from({length:27},(_,j)=>({...workForms.entry(def),[key]:row(j)}));
    }
    d.marks={['sheet.'+k]:ranges};
    window.cases.push(d);
   }
  });
  async function heap(){
   await cdp.send('HeapProfiler.collectGarbage');
   return cdp.send('Runtime.getHeapUsage');
  }
  // Run a full six iterations per requested minute even if the host goes to sleep.
  const before=await heap(),time=Date.now(),cycles=minutes?Math.ceil(minutes*6):3;
  let maxBacking=0,maxP95=0;
  let pass=0,high=0,base=0,edits=0,docs=0,peak=0,presetChecks=0;
  do{
   const start=Date.now();
   const sample=await page.evaluate(async round=>{
    const frame=()=>new Promise(requestAnimationFrame);
    const times=[],counts=[];let wordBytes=0;
    for(const [i,d] of window.cases.entries()){
     if(d.request)d.request.paper=round%2?'a4':'original';
     if(!projectUI.openDraft(d,true))throw Error('template load '+d.kind);
     if(i===round%window.cases.length){
      const file=templatePreset.create(projectUI.get(),'复用示例',{rows:true,organization:true});
      const fresh=templatePreset.start(JSON.parse(JSON.stringify(file)));
      if(fresh.kind!==d.kind||fresh.sheet?.photos?.length||fresh.sheet?.employee||fresh.daily?.total||fresh.number||fresh.attendees)
       throw Error('previous instance leaked into template '+d.kind);
     }
     const special=d.contract||d.sheet;
     const field=d.daily?document.querySelector('[data-daily="closed"]'):
      special?document.querySelector('[data-rich-path="'+Object.keys(d.marks)[0]+'"]'):$('docBody');
     for(let k=0;k<6;k++){
      const at=performance.now();
      field.value=d.daily?String(k+5):(special?'示例':d.body)+'第'+round+'轮校核'+String(k);
      field.dispatchEvent(new Event('input',{bubbles:true}));
      await frame();times.push(performance.now()-at);
     }
     const m=projectUI.check();
     if(!m||!$('sheets').textContent.includes(d.daily?'销项率33.33%':'第'+round+'轮校核5'))throw Error(d.kind+' '+$('report').textContent);
     if(special&&![...$('sheets').querySelectorAll('.textMark')].some(s=>s.textContent.startsWith('示例')&&s.style.color==='rgb(255, 0, 0)'&&s.style.textDecorationLine==='underline'))throw Error('missing formatting '+d.kind);
     if(d.kind===workForms.interview.kind){
      if($('sheets').querySelectorAll('[data-origin^="sheet.entries."][data-origin$=".issue"]').length!==27||
       !$('sheets').lastElementChild.textContent.includes('被约谈方（签字或盖章）'))throw Error('interview fields or signature');
     }
     if(d.sheet?.photos&&(!$('sheets').querySelector('img')||!photoURLs.size))throw Error('missing photos');
     counts.push($('sheets').childElementCount);
     if(i===0&&$('sheets').querySelectorAll('.grid tr:not(:first-child)').length!==200)throw Error('missing grid rows');
     if(i===2&&$('sheets').querySelectorAll('[data-seq]').length!==211)throw Error('missing list items');
     if(d.daily&&($('dailyRate').textContent!=='33.33%'||!m.items.some(r=>r.text?.includes('尚未销项20条'))||!m.items.some(r=>r.rateGrid&&r.rows[3][6]==='33.33%')||m.items.filter(r=>r.role==='heading').length!==6))throw Error('daily report');
     if(d.request){
      if(m.geo.width!==8620||document.body.classList.contains('requestPaper')!==(d.request.paper==='original'))throw Error('request paper');
      const stamp=$('sheets').querySelector('.docP[data-field=issuer]');
      if(!stamp||stamp.style.textAlign!=='center'||stamp.textContent.split('\n').length!==4||
       !$('sheets').querySelector('.requestHead')?.textContent.endsWith('007号'))throw Error('request signature or number');
     }
     if(i===round%window.cases.length){
      const file=await docx(m),pkg=await wordArchive.open(new File([file],'synthetic.docx'));
      if(!pkg.source.includes('<w:body>')||pkg.paths.some(p=>p.startsWith('word/fonts/')))throw Error('incorrect body or font payload');
      wordBytes=file.size;
     }
    }
    if(!wordBytes)throw Error('missing document');
    projectUI.choose('工作联系函');await frame();
    if($('sheets').childElementCount!==1||photoURLs.size||document.body.classList.contains('requestPaper')||$('sheets').querySelector('.requestHead'))throw Error('unexpected residue');
    times.sort((a,b)=>a-b);
    return {edits:times.length,p95:+times[Math.ceil(times.length*.95)-1].toFixed(2),pages:counts,wordBytes};
   },pass);
   edits+=sample.edits;docs+=sample.pages.length;pass++;presetChecks++;
   const {usedSize,backingStorageSize}=await heap();
   // The JS heap alone misses ArrayBuffers. Allow the compressed ZIP members
   // plus small fixtures, but not another full copy of both uncompressed faces.
   if(Number.isFinite(before.backingStorageSize)&&Number.isFinite(backingStorageSize)){
    sample.extraBacking=backingStorageSize-before.backingStorageSize;
    maxBacking=Math.max(maxBacking,sample.extraBacking);
    assert(sample.extraBacking<=sample.wordBytes+4*1024*1024,'unexpected extra backing storage after Word export');
   }
   maxP95=Math.max(maxP95,sample.p95);
   if(pass===1)base=usedSize;
   peak=Math.max(peak,usedSize);high=usedSize>base+8*1024*1024?high+1:0;
   assert(high<5,'repeated large heap increase');assert.deepEqual(errors,[]);
   if(pass<=3||!(pass%10)||minutes===0)console.log(JSON.stringify({pass,elapsed:Date.now()-time,docs,usedSize,...sample,editsTotal:edits}));
   if(minutes)await wait(Math.max(0,start+Math.min(10000,minutes*60000-(pass-1)*10000)-Date.now()));
  }while(pass<cycles);
  console.log(JSON.stringify({complete:true,elapsed:Date.now()-time,pass,edits,docs,presetChecks,base,peak,maxBacking,maxP95}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
