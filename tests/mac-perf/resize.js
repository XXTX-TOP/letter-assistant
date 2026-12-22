// Hosted WebKit and Edge only. Exercise a narrower desk without a window.resize,
// then the same editor's PDF capture and real generated Word original.
if(!hosted)throw Error('hosted renderer required');
const ensure=(ok,why)=>{if(!ok)throw Error(why)};
const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const settle=async()=>{await tick();await tick();await tick()};
await songReady;await document.fonts.ready;
const desk=$('desk'),body=$('body'),sheets=$('sheets');
const text=Array.from({length:82},(_,n)=>'第'+(n+1)+'项　待核记录与材料复验。').join('\n');
restore({subject:'合成版式测试',body:text,to:'模拟工程组',org:'合成单位',branch:'合成项目部',
 date:'2026-01-02',closing:'特此函告。',seq:'1',embed:false,blocks:[]});
clearTimeout(storeTimer);
await settle();
const original=JSON.stringify(getDraft()),paper=sheets.textContent,pages=sheets.childElementCount;
ensure(body.value===text&&pages>=2,'missing synthetic letter');
const widths=[],drift=[];
function size(w){desk.style.width=w+'px'}
function check(label,reading=false){
 const page=reading?$('wordPaper'):sheets.querySelector('.paper'),style=getComputedStyle(desk);
 const inner=desk.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-2;
 const ideal=Math.min(inner,page.offsetWidth*1.14);
 const measured=page.getBoundingClientRect().width;
 ensure(ideal>180&&measured>0&&Number.isFinite(measured),label+' zero width');
 widths.push({label,ideal,measured,zoom:$('zoom').textContent});
 if(Math.abs(ideal-measured)>=1)drift.push(label);
}
body.focus({preventScroll:true});
body.setSelectionRange(3,8);
size(530);await settle();check('desk');
for(const value of [385,411,547,408,423])size(value);
await settle();check('burst');
$('plus').click();await settle();
const label=$('zoom').textContent,manual=sheets.querySelector('.paper').getBoundingClientRect().width;
for(const value of [510,372]){
 size(value);await settle();
 ensure($('zoom').textContent===label&&sheets.querySelector('.paper').getBoundingClientRect().width===manual,'manual zoom drift');
}
$('fit').click();await settle();check('fit');
desk.style.display='none';await settle();
size(480);desk.style.removeProperty('display');await settle();check('zero then restore');
ensure(document.activeElement===body&&body.selectionStart===3&&body.selectionEnd===8,'focus or selection');
let capture;
try{
 capture=await beginPDF(true);
 await settle();
 ensure(Array.isArray(capture)&&capture.join(',')===[pages,595,842].join(','),'A4 capture');
}finally{finishPDF(true)}
await settle();check('after capture');
ensure(JSON.stringify(getDraft())===original&&sheets.textContent===paper&&sheets.childElementCount===pages,'letter changed');
const bytes=await docx(model());
ensure(bytes.size>1024,'no DOCX');
await importFiles([new File([bytes],'合成原件.docx')]);
await settle();
ensure(document.body.classList.contains('reading')&&$('wordPaper').textContent.includes('待核记录'),'Word reopen');
const content=$('wordPaper').textContent;
size(516);await settle();check('read',true);
desk.style.paddingLeft='9px';desk.style.paddingRight='33px';
await settle();check('read padding',true);
size(490);await settle();check('read asymmetric',true);
const beforeHide=$('zoom').textContent;
desk.style.display='none';await settle();
ensure($('zoom').textContent===beforeHide,'hidden original changed zoom');
size(467);desk.style.removeProperty('display');await settle();check('read restored',true);
$('plus').click();await settle();
const wordZoom=$('zoom').textContent;
size(412);await settle();
ensure($('zoom').textContent===wordZoom&&$('wordPaper').textContent===content,'manual original drift');
$('fit').click();await settle();check('read fit',true);
desk.style.removeProperty('padding-left');desk.style.removeProperty('padding-right');
$('backDraft').click();await settle();check('return');
ensure(!document.body.classList.contains('reading')&&sheets.childElementCount===pages&&
       JSON.stringify(getDraft())===original&&sheets.textContent===paper,'draft restored');
ensure(drift.length===0,'width drift '+JSON.stringify(widths.filter(item=>drift.includes(item.label))));
return JSON.stringify({widths,pages,capture,manualZoom:true,wordReopened:true,selection:true,restored:true});
