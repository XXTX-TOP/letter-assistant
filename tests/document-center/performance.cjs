// One synthetic letter, one browser context, one real offline page. No product patches.
// Times end in a requestAnimationFrame callback, before physical display or compositing.
'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const cycles = 100;
const sampleEvery = 10;
const fixture = {
  key:'bfwy.letter.draft.1', subject:'关于示范园区设备复查的函', to:'示范园区设备服务组',
  body:'请复查配电室 A-01 柜。\n\n请保留标记 <甲> & 🧰，更新设备台账'
};
const sequence = '。请逐项核实检查结果，补充现场记录和复查安排';

function stats(values) {
  assert.ok(values.length && values.every(v => Number.isFinite(v) && v >= 0));
  const sorted = [...values].sort((a,b) => a-b);
  const at = p => sorted[Math.ceil(p * sorted.length)-1];
  return {n:values.length,p50:at(.5),p95:at(.95),p99:at(.99),max:at(1)};
}

// A rising sequence is a lead for investigation, not proof of a leak.
// Compare like-for-like samples from the resumed editor, excluding cold start.
function trend(samples) {
  const sizes = samples.map(s => s.usedBytes);
  assert.ok(sizes.length >= 2 && sizes.every(n => Number.isSafeInteger(n) && n > 0));
  let consecutive = 0, longest = 0;
  for (let i=1; i<sizes.length; i++) {
    consecutive = sizes[i] > sizes[i-1] ? consecutive+1 : 0;
    longest = Math.max(consecutive,longest);
  }
  const deltaBytes = sizes.at(-1)-sizes[0];
  const monotonic = deltaBytes>0 && sizes.every((n,i) => !i || n >= sizes[i-1]);
  return {deltaBytes,monotonic,longestRisingIntervals:longest,warning:monotonic || longest>=4};
}

// This observer does not drive the product. Playwright transport and click
// preparation stay outside the measured intervals. Reports omit document text.
function observe(panelWindow) {
  if (window !== top || location.protocol !== 'file:') return;
  const get = selector => document.querySelector(selector);
  let phase, frame, expected = '', original, retired;
  let inputStart, domMs;
  function updatedText() {
    const lines = document.querySelectorAll('#sheets .paper .para[data-offset]');
    return lines.length && Array.from(lines,n => n.textContent).join('').endsWith(expected);
  }
  // Capture text readiness separately from the existing prepaint rAF
  // sample. Do not force layout or drive the application's render queue.
  const mutations = new MutationObserver(() => {
    if (phase!=='edit' || !updatedText()) return;
    domMs=performance.now()-inputStart;
    mutations.disconnect();
  });
  // Track just weak handles. One recently clicked panel retained by the
  // browser is distinguishable from accumulating old mounted generations.
  // Every panel since the last GC sample needs a slot, including the oldest.
  const retiredRing = new Array(panelWindow);
  let returns = 0;
  // A fixed buffer avoids turning the instrumentation itself into a rising heap.
  const tasks = {count:0,totalMs:0,maxMs:0};
  const firstTasks = new Float64Array(128);
  function collect(entries) {
    for (const item of entries) {
      if (tasks.count<64) {
        firstTasks[tasks.count*2]=item.startTime;
        firstTasks[tasks.count*2+1]=item.duration;
      }
      tasks.count++;
      tasks.totalMs += item.duration;
      tasks.maxMs = Math.max(tasks.maxMs,item.duration);
    }
  }
  const observer = new PerformanceObserver(list => collect(list.getEntries()));
  observer.observe({type:'longtask',buffered:true});
  function ready(name) {
    const state = window.letterDocumentCenter?.state();
    if (!state) return false;
    const panel = get('#documentRoot .la-center');
    if (name==='cold' || name==='home') {
      return state.home && panel?.getAttribute('aria-busy')==='false' && panel.getClientRects().length;
    }
    const body = get('#body');
    if (state.home || !state.loaded || !state.active || panel || !body ||
        body.disabled || body.readOnly || body.closest('[hidden],[inert]') || !body.getClientRects().length) return false;
    if (name!=='edit') return true;
    return updatedText();
  }
  function begin(name, start=performance.now()) {
    if (phase || frame) throw Error('Overlapping document center actions');
    phase=name;
    function tick() {
      if (!ready(name)) { requestAnimationFrame(tick); return; }
      frame={name,ms:performance.now()-start};
      phase=null;
    }
    requestAnimationFrame(tick);
  }
  addEventListener('click', event => {
    const button=event.target.closest?.('button');
    if (!button || !event.isTrusted) return;
    if (button.id==='laGoHome') begin('home');
    else if (button.dataset.lcTemplate==='') begin('open');
    else if (button.dataset.lcAction==='resume') {
      retired=new WeakRef(get('#documentRoot .la-center'));
      retiredRing[returns++ % retiredRing.length]=retired;
      begin('resume');
    }
  },true);
  addEventListener('input', event => {
    if (!expected || !event.isTrusted || event.target.id!=='body') return;
    inputStart=performance.now();
    domMs=null;
    begin('edit',inputStart);
    mutations.observe(get('#sheets'),{childList:true,subtree:true,characterData:true});
  },true);
  window.__letterCycleProbe={
    measured:name => frame?.name===name,
    arm:line => { expected=line; },
    take(name) {
      if (frame?.name!==name || !ready(name)) throw Error('Not ready: '+name);
      const value=name==='edit'?{ms:frame.ms,domMs}:frame.ms;
      frame=null; expected='';
      if (name==='open') original=new WeakRef(get('#body'));
      if (original && original.deref()!==get('#body')) throw Error('Editor replaced');
      if (name==='resume' && retired?.deref()?.isConnected) throw Error('Center still mounted');
      return value;
    },
    retained:() => !!retired?.deref(),
    panelAges:() => {
      const ages=[];
      for(let i=0;i<Math.min(returns,retiredRing.length);i++) {
        const old=retiredRing[(returns-1-i)%retiredRing.length]?.deref();
        if(old?.isConnected)throw Error('Retired panel was remounted');
        if(old)ages.push(i);
      }
      return ages;
    },
    finish() {
      collect(observer.takeRecords()); observer.disconnect();
      return {...tasks,firstStartAndDurationMs:Array.from({length:Math.min(64,tasks.count)},
        (_,i) => [firstTasks[2*i],firstTasks[2*i+1]])};
    }
  };
  begin('cold',0);
}

async function elapsed(page,name) {
  const done = await page.waitForFunction(key => window.__letterCycleProbe?.measured(key),name);
  await done.dispose();
  const result = await page.evaluate(key => window.__letterCycleProbe.take(key),name);
  const ms=name==='edit'?result.ms:result;
  assert.ok(Number.isFinite(ms) && ms>=0,name);
  if (name==='edit') assert.ok(Number.isFinite(result.domMs) && result.domMs>=0,'Missing preview mutation');
  return result;
}

// Group post-GC V8 self sizes, not the contents of the synthetic document.
// Never write a heap snapshot, its string table, or arbitrary class names.
// Only these fixed Blink class names can cross the snapshot boundary.
const editingClass=/^blink::(UndoStep|UndoStack|InsertIntoTextNodeCommand|TypingCommand|DeleteSelectionCommand|InsertTextCommand)/;
function nativeGroup(name) {
  if (editingClass.test(name)) return 'editing';
  if (/^blink::(?:NetworkResourcesData|Inspector|DevTools|SourceLocation)/.test(name)) return 'inspection';
  if (/^blink::(?:HeapVectorBacking|HeapHashTableBacking|HeapDequeBacking|HeapLinkedHashSet)/.test(name)) return 'containers';
  if (/^blink::(?:ComputedGrid|cssvalue::|FontSelector|RuleSet|Selector|MatchedProperties)/.test(name)) return 'style';
  if (/^blink::(?:ComputedStyle|Style|CSS|HashTrieNode<blink::CSS|ImmutableCSS)/.test(name)) return 'style';
  if (/^blink::(?:Layout|Inline|Physical|Paint|Fragment|HarfBuzz|ShapeResult|Font)/.test(name)) return 'layout';
  if (/^blink::(?:Performance|TaskAttribution|Observer|Timer|DOMTimer)/.test(name)) return 'timing';
  if (/^blink::(?:IDB|Storage|Blob|File|Image|Resource|Cached|Canvas)/.test(name)) return 'data';
  if (/^blink::(?:.*Event|.*Listener|Script|V8|Abort|Callback|Function|Promise)/.test(name)) return 'callbacks';
  if (/^(?:HTML|Text$|Document$|blink::(?:DOM|HTML|Node|Tree|Element|Document)|Detached )/.test(name)) return 'document';
  return 'other';
}
// Classify shapes by fixed public property names only, never by values.
// These are leads, not proof that an object belongs to a specific module.
function shapeReader(meta,edges,strings) {
  const fields=meta.edge_fields, width=fields.length;
  const type=fields.indexOf('type'), name=fields.indexOf('name_or_index');
  assert.ok(type>=0 && name>=0 && edges.length%width===0);
  const kinds=meta.edge_types[type];
  const mask=new Map([['mono',1],['trace',2],['code',4],['values',8],
    ['version',16],['id',32],['title',64],['kind',128],['row',256],['key',512],
    ['source',1024],['surface',2048],['reason',4096]]);
  return (offset,end) => {
    let m=0;
    for (let j=offset;j<end;j+=width) {
      if (kinds[edges[j+type]]==='property') m|=mask.get(strings[edges[j+name]])||0;
    }
    if ((m&15)===15) return 'logEntry';
    if ((m&240)===240) return 'catalogRow';
    if ((m&768)===768) return 'rowRef';
    if ((m&7168)===7168) return 'eventAxes';
    if ((m&48)===48) return 'versionRef';
    if (m&1024) return 'hasSource';
    return 'other';
  };
}
function codeGroup(name) {
  if (/bytecode/i.test(name)) return 'bytecode';
  if (/baseline|instruction stream/i.test(name)) return 'compiled';
  if (/feedback|deopt/i.test(name)) return 'feedback';
  return 'other';
}
function groups(data,editCounts) {
  const {nodes,snapshot:{meta},strings}=data, fields=meta.node_fields;
  const ti=fields.indexOf('type'), ni=fields.indexOf('name'), si=fields.indexOf('self_size');
  assert.ok(ti>=0 && ni>=0 && si>=0 && nodes.length%fields.length===0);
  const types=meta.node_types[ti], known=new Set(['Array','Map','Set','Object','Promise','RegExp','WeakRef',
    'ArrayBuffer','Uint8Array','Uint8ClampedArray','HTMLCanvasElement','HTMLImageElement','HTMLDivElement']);
  const buckets=Object.create(null);
  const count=fields.indexOf('edge_count');
  const shape=count>=0 ? shapeReader(meta,data.edges,strings) : null;
  let next=0;
  for(let i=0;i<nodes.length;i+=fields.length) {
    const start=next;
    if(shape)next+=nodes[i+count]*meta.edge_fields.length;
    const type=types[nodes[i+ti]], name=strings[nodes[i+ni]];
    const key=type==='object' && known.has(name) ? 'js.'+name :
      ['array','code','closure','string','native','object','hidden','concatenated string','sliced string',
        'regexp','number','object shape'].includes(type) ? type : 'other';
    const bucket=buckets[key]??={nodes:0,bytes:0};
    bucket.nodes++;
    bucket.bytes+=nodes[i+si];
    if (type==='native'||(shape&&key==='js.Object')||type==='code') {
      const category=type==='native'?nativeGroup(name):type==='code'?codeGroup(name):shape(start,next);
      if(editCounts&&type==='native'&&category==='editing') {
        const key=editingClass.exec(name)[1];
        editCounts[key]=(editCounts[key]||0)+1;
      }
      const sub=(bucket.groups??=Object.create(null))[category]??={nodes:0,bytes:0};
      sub.nodes++;
      sub.bytes+=nodes[i+si];
    }
  }
  if(shape)assert.equal(next,data.edges.length);
  return buckets;
}
async function inventory(cdp,details=false) {
  const chunks=[];
  const save=({chunk})=>chunks.push(chunk);
  cdp.on('HeapProfiler.addHeapSnapshotChunk',save);
  try {
    await cdp.send('HeapProfiler.takeHeapSnapshot',{reportProgress:false});
    const snapshot=JSON.parse(chunks.join(''));
    const editCounts=details?Object.create(null):undefined;
    return {sizes:groups(snapshot,editCounts),retention:require('./panel-retention.cjs').tracePanel(snapshot),
      ...(details?{editCounts}:{})};
  } finally {
    cdp.off('HeapProfiler.addHeapSnapshotChunk',save);
    chunks.length=0;
  }
}

async function sample(page,cdp,cycle) {
  // Keep idle/GC outside all event-to-frame intervals.
  const idleTimedOut = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
    requestAnimationFrame(() => requestIdleCallback(deadline => resolve(deadline.didTimeout),{timeout:2000})))));
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const {usedSize,embedderHeapUsedSize,backingStorageSize} = await cdp.send('Runtime.getHeapUsage');
  const {documents,nodes,jsEventListeners} = await cdp.send('Memory.getDOMCounters');
  const previousPanelAlive = await page.evaluate(() => window.__letterCycleProbe.retained());
  const panelAges=await page.evaluate(()=>window.__letterCycleProbe.panelAges());
  // Capture only after a completed, sampled trip. Keep these forced collections
  // visible in the result and out of the input/home/resume timing intervals.
  const inspection=cycle===sampleEvery||cycle===cycles ? await inventory(cdp) : {};
  return {cycle,idleTimedOut,usedBytes:usedSize,embedderHeapUsedSize,backingStorageSize,
    documents,nodes,jsEventListeners,previousPanelAlive,panelAges,...inspection};
}

async function checkDraft(page,draft,home) {
  return page.evaluate(({draft,home}) => {
    const get = selector => document.querySelector(selector);
    const all = selector => document.querySelectorAll(selector);
    const check = (valid,reason) => { if (!valid) throw Error(reason); };
    const state = window.letterDocumentCenter.state();
    check(state.home===home && state.loaded && state.active,'Unexpected editor lifecycle');
    for (const id of ['documentRoot','laGoHome','subject','body','to','sheets']) {
      check(all('#'+id).length===1,'Missing or duplicated editor element: '+id);
    }
    const slots=Object.keys(localStorage).filter(k => k===draft.key || k.startsWith('bfwy.project.document.1.'));
    check(slots.length===1 && slots[0]===draft.key,'Unexpected draft slots');
    const data = JSON.parse(localStorage.getItem(draft.key));
    for (const key of ['subject','to','body']) {
      check(get('#'+key).value===draft[key] && data?.[key]===draft[key],'Stale draft: '+key);
    }
    check(!get('#laEditorView') && !get('#laCenterView'),'Inactive template retained');
    const body=get('#body');
    check(!!body.closest('[inert]')===home,'Suspended editor mismatch');
    if (!home) {
      check(get('#documentRoot').hidden && !get('.la-center,[data-la-suspended]'),'Old center not detached');
      return;
    }
    const rows=all('#documentRoot [data-lc-row]');
    check(all('#documentRoot .la-center').length===1 && rows.length===1 &&
      rows[0].dataset.lcRow.startsWith('r-') && rows[0].textContent.includes(draft.subject),'Unexpected recovery row');
    check(get('#documentRoot [data-lc-action="resume"]')?.getClientRects().length,'Missing resume');
    return rows[0].dataset.lcRow;
  },{draft,home});
}

async function openFixture(page,url,events,panelWindow=sampleEvery) {
  await page.addInitScript(observe,panelWindow);
  await page.goto(url);
  assert.equal(page.url(),url);
  const coldMs = await elapsed(page,'cold');
  const initial = await page.evaluate(async () => ({
    ...window.letterDocumentCenter.state(),
    draft:Object.keys(localStorage).some(k => k==='bfwy.letter.draft.1' || k.startsWith('bfwy.project.document.1.')),
    lazy:!!document.getElementById('laEditorView')?.content.querySelector('#body'),
    fields:document.querySelectorAll('#entry,#subject,#body,#laGoHome').length,
    editor:typeof getDraft!=='undefined' || typeof projectUI!=='undefined' ||
      typeof wordSession!=='undefined' || typeof window.letterFinishWrites!=='undefined',
    completion:typeof window.letterCompletion!=='undefined' || typeof window.letterSemanticCompletion!=='undefined',
    longTasks:PerformanceObserver.supportedEntryTypes.includes('longtask'),
    photoDatabase:(await indexedDB.databases()).some(d => d.name==='bfwy.photo-drafts.1')
  }));
  assert.deepEqual(initial,{home:true,loaded:false,active:false,draft:false,lazy:true,fields:0,
    editor:false,completion:false,longTasks:true,photoDatabase:false});
  assert.equal(events.workers,0,'Unexpected worker before editor open');
  const panel = page.locator('#documentRoot .la-center');
  await panel.locator('[data-lc-action="new"]').click();
  await panel.locator('dialog[open] [data-lc-template=""]').click();
  const openMs = await elapsed(page,'open');
  await page.evaluate(async () => { await songReady; await document.fonts.ready; });
  assert.ok(await page.evaluate(() => typeof getDraft==='function' && typeof projectUI!=='undefined' &&
    typeof window.letterCompletion?.clear==='function' && typeof window.letterFinishWrites==='function'),
  'Expected real editor and local completion controller after opening');
  const draft={...fixture};
  await page.fill('#subject',draft.subject);
  await page.fill('#to',draft.to);
  await page.fill('#body',draft.body);
  const autosave=await page.waitForFunction(d => JSON.parse(localStorage.getItem(d.key))?.body===d.body,draft);
  await autosave.dispose();
  await checkDraft(page,draft,false);
  return {coldMs,openMs,initial,draft,panel};
}

async function exercise(page,cdp,url,events) {
  const {coldMs,openMs,initial,draft,panel}=await openFixture(page,url,events);
  const heap=[await sample(page,cdp,0)],raw=[];
  let rowId;
  for (let index=1; index<=cycles; index++) {
    const char=sequence[(index-1)%sequence.length];
    draft.body+=char;
    await page.locator('#body').press('Control+End');
    await page.evaluate(line => window.__letterCycleProbe.arm(line),draft.body.split('\n').at(-1));
    await page.keyboard.insertText(char);
    const {ms:editMs,domMs}=await elapsed(page,'edit');
    await page.locator('#laGoHome').click();
    const homeMs=await elapsed(page,'home');
    const id=await checkDraft(page,draft,true);
    rowId ??= id;
    assert.equal(id,rowId,'Draft identity changed');
    await panel.locator('[data-lc-action="resume"]').click();
    const resumeMs=await elapsed(page,'resume');
    await checkDraft(page,draft,false);
    raw.push({cycle:index,editMs,domMs,homeMs,resumeMs});
    if (index%sampleEvery===0) heap.push(await sample(page,cdp,index));
  }
  assert.equal(page.url(),url);
  const longTasks=await page.evaluate(() => window.__letterCycleProbe.finish());
  assert.equal(raw.length,cycles);
  assert.equal(heap.length,1+cycles/sampleEvery);
  const summary={};
  for (const key of ['editMs','domMs','homeMs','resumeMs']) summary[key]=stats(raw.map(row => row[key]));
  const report={coldMs,openMs,initial,summary,raw,longTasks,heap,heapTrend:trend(heap)};
  // The original GC trend, warnings, samples and timing intervals end above.
  // Compare two extra idle collections before and after a real pointer move.
  if(heap.at(-1).previousPanelAlive){
    const beforeMove=await sample(page,cdp,cycles+1);
    await page.mouse.move(2,2);
    const afterMove=await sample(page,cdp,cycles+2);
    await checkDraft(page,draft,false);
    report.pointerDiagnostic={beforeMove,afterMove};
  }
  return report;
}

async function run() {
  assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted','Use hosted Chromium, not a Mac runner');
  require('../hosted-only.cjs');
  const {chromium}=require('playwright-core');
  const [input,channel='chrome',out]=process.argv.slice(2);
  assert.ok(input,'usage: node tests/document-center/performance.cjs dist/LetterAssistant.html chrome [report.json]');
  const url=pathToFileURL(path.resolve(input)).href;
  const browser=await chromium.launch({channel,headless:true});
  try {
    const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false,
      locale:'zh-CN',viewport:{width:1440,height:960}});
    const events={network:0,webSockets:0,workers:0,dialogs:0,downloads:0,errors:0,popups:0};
    context.on('request',r => {if (!/^(file|data|blob|about):/i.test(r.url())) events.network++;});
    const page=await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror',() => events.errors++);
    page.on('websocket',() => events.webSockets++);
    page.on('worker',() => events.workers++);
    page.on('download',() => events.downloads++);
    page.on('popup',() => events.popups++);
    page.on('dialog',async d => {events.dialogs++;await d.dismiss();});
    const report=await exercise(page,await context.newCDPSession(page),url,events);
    await context.close();
    for (const [key,count] of Object.entries(events)) if (key!=='workers') assert.equal(count,0,key);
    const result={schema:'letter-center-performance/1',commit:process.env.GITHUB_SHA,
      htmlSHA256:createHash('sha256').update(fs.readFileSync(input)).digest('hex'),chromium:browser.version(),
      cycles,sampleEvery,events,clock:'navigation start or captured event to ready DOM at rAF, not displayed pixels',
      memory:'Chromium V8 used heap after two GC requests, not process RSS', ...report};
    if (out) fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify(out ? {...result,raw:undefined} : result));
    if (report.heapTrend.warning) console.warn('::warning::Document center post-GC heap rose repeatedly. Inspect raw samples.');
    if (report.heap.some(s=>s.panelAges.length>1)) {
      console.warn('::warning::More than one detached panel survived the same sampled GC.');
    }
    if (report.heap.slice(1).every(s => s.previousPanelAlive)) {
      console.warn('::warning::The last detached center survived every sampled GC. Check references.');
    }
  } finally { await browser.close(); }
}

function selfTest() {
  require('./panel-retention.cjs').check();
  const sizes=groups({
    snapshot:{meta:{node_fields:['type','name','self_size'],node_types:[['object','string','code','native']]}},
    strings:['Array','PrivateLabel','blink::ComputedStyle','blink::PrivateLabel'],
    nodes:[0,0,12,0,1,4,1,1,17,1,0,25,2,1,11,3,2,36,3,3,12]
  });
  assert.deepEqual(sizes['js.Array'],{nodes:1,bytes:12});
  assert.deepEqual(sizes.string,{nodes:2,bytes:42});
  assert.equal(sizes.object.bytes,4);assert.equal(sizes.code.bytes,11);
  assert.equal(sizes.native.nodes,2);
  assert.equal(sizes.native.bytes,48);
  assert.deepEqual(sizes.native.groups.style,{nodes:1,bytes:36});
  assert.deepEqual(sizes.native.groups.other,{nodes:1,bytes:12});
  assert.ok(!JSON.stringify(sizes).includes('PrivateLabel'));
  const editCounts={};
  const classified=groups({
    snapshot:{meta:{node_fields:['type','name','self_size','edge_count'],node_types:[['object','native','code']],
      edge_fields:['type','name_or_index','to_node'],edge_types:[['property','internal']]}},
    strings:['Object','mono','trace','code','values','PrivateLabel','blink::UndoStep PrivateLabel','blink::NetworkResourcesData::ResourceData','(instruction stream)'],
    nodes:[1,6,15,1,0,0,44,5,1,7,18,0,2,8,20,0,0,0,24,1],
    edges:[1,5,4, 0,1,0,0,2,0,0,3,0,0,4,0,1,5,0, 0,5,0]
  },editCounts);
  assert.deepEqual(editCounts,{UndoStep:1});
  assert.deepEqual(classified['js.Object'].groups.logEntry,{nodes:1,bytes:44});
  assert.deepEqual(classified['js.Object'].groups.other,{nodes:1,bytes:24});
  assert.equal(classified.native.groups.editing.bytes,15);
  assert.equal(classified.native.groups.inspection.bytes,18);
  assert.equal(classified.code.groups.compiled.bytes,20);
  assert.ok(!JSON.stringify(classified).includes('PrivateLabel'));
  assert.deepEqual(stats([4,2,1,9]),{n:4,p50:2,p95:9,p99:9,max:9});
  assert.throws(() => stats([]));
  assert.throws(() => stats([1,NaN]));
  const report = numbers => trend(numbers.map(usedBytes => ({usedBytes})));
  assert.ok(report([1,2,2,3]).monotonic);
  assert.ok(report([9,1,2,3,4,5]).warning);
  assert.ok(!report([3,2,4,2]).warning);
  assert.ok(!report([3,3,3]).warning);
  // Use the injected page function in isolation. Keep the two oldest
  // panels of one sampling interval alive deterministically, without GC.
  const page={}, handlers={}, alive=new Set([1,2,sampleEvery]);
  const body={getClientRects:()=>[1],closest:()=>null};
  let panel={...body,getAttribute:()=>'false'},tick;
  page.letterDocumentCenter={state:()=>({home:!!panel,loaded:true,active:true})};
  require('node:vm').runInNewContext('('+observe+')(stride)',{
    window:page,top:page,location:{protocol:'file:'},stride:sampleEvery,
    document:{querySelector:key=>key==='#body'?body:panel},performance:{now:()=>0},
    requestAnimationFrame:fn=>{tick=fn},addEventListener:(type,fn)=>{handlers[type]=fn},
    MutationObserver:class {},PerformanceObserver:class {observe(){}},
    WeakRef:class {constructor(p){this.id=p.id} deref(){return alive.has(this.id)?{isConnected:false}:undefined}}
  });
  const probe=page.__letterCycleProbe;
  tick();probe.take('cold');
  function resume(id) {
    panel={id};
    handlers.click({isTrusted:true,target:{closest:()=>({dataset:{lcAction:'resume'}})}});
    panel=null;tick();probe.take('resume');
  }
  for(let i=1;i<=sampleEvery;i++)resume(i);
  assert.deepEqual([...probe.panelAges()],[0,sampleEvery-2,sampleEvery-1],'first panels lost before GC sample');
  alive.delete(2);
  resume(sampleEvery+1);
  assert.deepEqual([...probe.panelAges()],[1],'do not accumulate old weak handles');
  alive.clear();
  assert.deepEqual([...probe.panelAges()],[]);
  console.log('PASS statistics, warning controls and synthetic panel sampling. No page loaded.');
}
if (require.main===module) {
  if (process.argv.length===3 && process.argv[2]==='--self-test') selfTest();
  else run().catch(error => {console.error(error);process.exitCode=1;});
} else {
  module.exports={openFixture,elapsed,checkDraft,stats,trend,sample,inventory};
}
