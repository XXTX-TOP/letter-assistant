// One synthetic document. No host input, window, profile, or real files.
if(hosted)throw Error('short desktop probe only');
await songReady;await document.fonts.ready;
const ok=(v,s)=>{if(!v)throw Error(s)};
const f=$('body'),sheets=$('sheets'),now=()=>performance.now();
const canvas=document.createElement('canvas');canvas.width=160;canvas.height=90;
const ctxt=canvas.getContext('2d');
const pictures=Array.from({length:4},(_,i)=>{
 ctxt.fillStyle=['#327e83','#52698f','#a8614d','#746e49'][i];ctxt.fillRect(0,0,160,90);
 return {kind:'photo',caption:'样张'+(i+1),pics:[{url:canvas.toDataURL('image/jpeg'),w:160,h:90}]};
});
const linesIn=Array.from({length:182},(_,i)=>'第'+(i+1)+'项现场复查，ABC𠮷。');
linesIn[100]='现场复核待办。';
const body=linesIn.join('\n'),marked={body:[[0,4,1,'FF0000']]};
const draft={subject:'合成分项复查',to:'合成单位',body,marks:marked,closing:'特此函告。',attachment:'复核图片',blocks:pictures};
const expectedMarks=JSON.stringify(marked.body),captions=pictures.map(p=>p.caption);
const t0=now();
restore(draft);
const setup=now()-t0;
await thumbnails;
f.focus({preventScroll:true});
const caret=body.indexOf(linesIn[100])+3;
f.setSelectionRange(caret,caret);
void sheets.offsetHeight;
const pages=sheets.childElementCount;
const matches=()=>Array.from(sheets.querySelectorAll('.caption'),n=>n.textContent).join('|')===captions.join('|');
const one=()=>Array.from(sheets.querySelectorAll('[data-offset]'),n=>n.textContent).join('\n');
ok(caret>10&&matches()&&one()===body,'fixture');
const steps=[];
const kept=[...sheets.querySelectorAll('.picblock img')];ok(kept.length===4,'image count');
const hot=body.slice(0,caret)+'甲'+body.slice(caret);
for(let i=0;i<28;i++){
 const insert=i%2===0;
 const text=insert?'甲':'',prev=insert?caret:caret+1;
 const type=insert?'insertText':'deleteContentBackward';
 const begin=now();
 f.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,data:insert?text:null,inputType:type}));
 const ready=now();
 f.setRangeText(text,caret,prev,'end');
 const stamp=now();
 f.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:type,data:insert?text:null}));
 const sent=now();
 previewSync.flush();void sheets.offsetHeight;
 const end=now();
 clearTimeout(storeTimer);
 const value=insert?hot:body;
 ok(f.selectionStart===f.selectionEnd&&f.selectionEnd===caret+(insert?1:0),'selection');
 ok(f.value===value&&one()===value&&sheets.childElementCount===pages,'content');
 const current=sheets.querySelectorAll('.picblock img');
 ok(matches()&&current.length===4&&kept.every((n,j)=>n===current[j]),'images');
 ok(JSON.stringify(getDraft().marks?.body)===expectedMarks,'ranges');
 ok(sheets.querySelector('[data-offset="0"] .markedBold')?.textContent===body.slice(0,4),'marked text');
 if(i>=4)steps.push({before:ready-begin,setter:stamp-ready,handler:sent-stamp,sync:end-sent,eventToSync:end-stamp,all:end-begin});
}
const prev=sheets.innerHTML;
resetMetrics();sheets.replaceChildren();render();
ok(prev===sheets.innerHTML&&matches()&&one()===body,'full comparison');
const stats=xs=>{
 xs.sort((a,b)=>a-b);
 const p=v=>+xs[Math.ceil(xs.length*v)-1].toFixed(3);
 return {n:xs.length,p50:p(.5),p95:p(.95),p99:p(.99),max:xs.at(-1)};
};
return JSON.stringify({
 pages,paragraphs:linesIn.length,images:4,marked:true,chars:body.length,setup,fullMatch:true,
 caret:true,keptImages:4,systemIME:null,actualDisplay:null,visible:false,
 scope:'one synthetic letter, 101st paragraph, alternating one-character insert/delete with synchronous flush and layout read, 4 warm up, not frame latency',
 timing:Object.fromEntries(Object.keys(steps[0]).map(k=>[k,stats(steps.map(s=>s[k]))]))});
