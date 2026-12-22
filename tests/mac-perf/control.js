// Isolate the interval *before* the editor sees an input event. Use the same
// AppKit dispatcher as the normal benchmark, but disposable, unbound controls.
// Never modify the real editor's attributes, focus, selection or event handling.
const sender=window.webkit?.messageHandlers?.fixtureInput;
if(!hosted||!sender)throw Error('requires isolated hosted WebKit responder');
const ensure=(ok,why)=>{if(!ok)throw Error(why)};
const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve)),now=()=>performance.now();
await songReady;await document.fonts.ready;
const field=$('body'),paper=$('sheets'),source=field.value,markup=paper.innerHTML;
const computed=getComputedStyle(field);
const style={position:'fixed',left:'20px',top:'40px',zIndex:'900'};
for(const key of ['width','height','padding','boxSizing','fontSize','fontWeight','fontFamily','lineHeight',
 'wordBreak','textIndent','letterSpacing','overflowWrap','direction','whiteSpace','unicodeBidi']){
 style[key]=computed[key];
}
const width=field.offsetWidth,height=field.offsetHeight;
ensure(width>0&&height>0,'body unavailable');
const lines=Array.from({length:2857},(_,i)=>'第'+(i+1)+'项现场复检记录。');
const original=lines.join('\n');
const position=i=>lines.slice(0,i).join('\n').length+1+5;
const early=position(32),late=position(2250);
ensure(original.length+22<=field.maxLength,'fixture too long');
// None of these diagnostic variants change the shipped page. They distinguish
// hard line breaks, visible wrapping, optional field services and containment.
const variants={
 early:{},late:{at:late},
 contained:{set:el=>{el.style.contain='layout style'}},
 noLimit:{set:el=>el.removeAttribute('maxlength')},
 noAssist:{set:el=>{el.spellcheck=false;el.setAttribute('autocorrect','off');el.setAttribute('autocapitalize','none')}},
 noWrap:{set:el=>{el.wrap='off';el.style.whiteSpace='pre';el.style.overflowWrap='normal'}},
 tenthBreaks:{text:lines.map((s,i)=>s+(i===lines.length-1?'':i%10===9?'\n':'。')).join('')},
 softBreaks:{text:original.replaceAll('\n','。')},
 shortTail:{text:original.slice(0,early+original.length-late)}
};
const samples=[];
async function attempt(key){
 const {text=original,at=early,set}=variants[key];
 ensure(at<text.length&&text.slice(at-1,at+2)===original.slice(at-1,at+2),'changed insertion boundary');
 const el=field.cloneNode(false);
 el.removeAttribute('id');el.removeAttribute('name');
 Object.assign(el.style,style);
 if(set)set(el);
 el.value=text;
 const rows=[];
 document.body.append(el);
 try{
  el.focus({preventScroll:true});el.setSelectionRange(at,at);
  await tick();await tick();
  ensure(document.activeElement===el&&el.value===text&&el.offsetWidth===width&&el.offsetHeight===height,'fixture mismatch '+key);
  const scrollHeight=el.scrollHeight;
  for(let i=1;i<=22;i++){
   const expected=text.slice(0,at)+'甲'.repeat(i)+text.slice(at);
   let start,before,input,timer,valid=true;
   const record=e=>{valid=valid&&e.target===el&&e.isTrusted&&!e.isComposing;before=now()};
   try{
    await new Promise((ok,fail)=>{
     timer=setTimeout(()=>fail(Error('missing control input '+key)),3000);
     const onInput=e=>{
      input=now();valid=valid&&e.isTrusted&&!e.isComposing&&e.target===el;
      ok();
     };
     el.addEventListener('beforeinput',record,{once:true});
     el.addEventListener('input',onInput,{once:true});
     start=now();sender.postMessage('plain');
    });
   }finally{clearTimeout(timer);el.removeEventListener('beforeinput',record)}
   ensure(valid&&start<=before&&before<=input,'unexpected control events');
   await tick();
   ensure(el.value===expected&&el.selectionStart===at+i&&el.selectionEnd===at+i,'control text or caret drift');
   if(i>2)rows.push({sendToBefore:before-start,beforeToInput:input-before,dispatchToInput:input-start});
  }
  ensure(field.value===source&&paper.innerHTML===markup,'control reached the editor');
  const summary=Object.fromEntries(Object.keys(rows[0]).map(k=>{
   const times=rows.map(row=>row[k]).sort((a,b)=>a-b);
   const q=p=>times[Math.ceil(times.length*p)-1];
   return [k,{n:times.length,p50:q(.5),p95:q(.95),p99:q(.99)}];
  }));
  samples.push({key,rows,summary,length:text.length,newlines:text.split('\n').length-1,offset:at,scrollHeight,innerWidth:el.clientWidth,innerHeight:el.clientHeight});
 }finally{el.remove()}
}
const keys=Object.keys(variants);
for(const key of [...keys,...keys.slice().reverse()])await attempt(key);
return JSON.stringify({samples,width,height,systemIME:null,physicalDisplay:null});
