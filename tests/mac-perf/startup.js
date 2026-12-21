// The only extra marks live in a disposable copy of the bundled HTML.
if(!hosted||!Array.isArray(window.__previewClock))throw Error('missing startup marks');
const stages=window.__previewClock;
const loaded=performance.now();
await songReady;await document.fonts.ready;
const ready=performance.now();
await new Promise(resolve=>requestAnimationFrame(resolve));
const frame=performance.now();
// Freeze counters before the explicit full-layout correctness check.
const costs=JSON.parse(JSON.stringify(window.__startupCosts));
if(!costs.restore.count||!costs.render.count||!costs.letterHeight.count||!costs.zoom.count)
 throw Error('missing initial layout trace');
if(!$('sheets').querySelector('.paper .offices')||typeof showLetterLog!=='function'||
   stages.at(-1)[0]!=='finished')throw Error('editor startup incomplete');
if(!document.documentElement.classList.contains('macOffice')||!document.body.classList.contains('uiReady')||
   document.querySelector('.top').getClientRects().length||$('catalog').getClientRects().length)
 throw Error('incorrect initial native chrome');
for(const family of ['Letter Song','Letter Fang']){
 const faces=await document.fonts.load('14px "'+family+'"','工作联系函');
 if(!faces.length||faces.some(face=>face.status!=='loaded'))throw Error('bundled font missing');
}
const old=$('sheets').innerHTML,prime=measureParagraphs;
resetMetrics();render();
if(old!==$('sheets').innerHTML)throw Error('initial page changes after font readiness');
// Compare actual heights with independent block-by-block measurement. Keep
// this reference out of both the startup clock and the profiled counters.
const sizes=new Map(heights);
try{measureParagraphs=()=>{};resetMetrics();render()}finally{measureParagraphs=prime}
if(!sizes.size||sizes.size!==heights.size||old!==$('sheets').innerHTML||
   [...sizes].some(([k,h])=>!(h>0&&h===heights.get(k))))throw Error('batch height mismatch');
const timing=performance.getEntriesByType('navigation')[0];
const start=stages[0][1],end=stages.at(-1)[1];
return JSON.stringify({startup:{
 costs,htmlUntilScript:start,scriptTotal:end-start,scriptToProbe:loaded-end,
 fontWaitAfterProbe:ready-loaded,firstProbeFrame:frame,physicalDisplay:null,
 navigation:timing?{responseEnd:timing.responseEnd,interactive:timing.domInteractive,
  documentLoaded:timing.domContentLoadedEventEnd,load:timing.loadEventEnd}:null,
 modules:Object.fromEntries(stages.slice(1).map(([_,time],i)=>[stages[i][0],time-stages[i][1]]))
}});
