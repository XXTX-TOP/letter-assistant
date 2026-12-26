// Appended to appkit.js only in the disposable ARM64 profile. Use the same
// responder, editor, observed paragraph and frame clock for both paths.
// Neither path uses a physical input method or a wall-clock UI deadline.
async function compareNativeBody(){
 const control=globalThis.webkit?.messageHandlers?.fixtureBody;
 const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
 const cases=[], raw=[];
 const until=async (test,name)=>{
  const end=now()+5000;
  while(!await test()){ensure(now()<end,'timeout '+name);await wait(20)}
 };
 const post=op=>control.postMessage(op);
 const fixtures=new Map();
 async function setup(pages,n,page){
  input.blur();
  let data=fixtures.get(pages);
  for(let iteration=0;iteration<5;iteration++){
   if(!data){
    const text=Array.from({length:n},(_,i)=>'合成第'+(i+1)+'条。').join('\n');
    ensure(text.length<=input.maxLength,'body overflow');
    data={subject:'原生输入时序核验',to:'合成收文单位',org:'模拟发文单位',date:'2026-01-02',body:text,
          closing:'特此函告。',seq:'1',embed:false,blocks:[]};
   }
   restore(data);clearTimeout(storeTimer);
   if(paper.childElementCount===pages)break;
   n+=(pages-paper.childElementCount)*(paper.children[2]?.querySelectorAll('[data-offset]').length||24);data=null;
  }
  ensure(data&&paper.childElementCount===pages,'calibration '+pages);
  fixtures.set(pages,data);
  const nodes=paper.children[page].querySelectorAll('[data-offset]'),node=nodes[Math.floor(nodes.length/2)];
  const offset=Number(node.dataset.offset),line=node.textContent,at=offset+2;
  ensure(data.body.startsWith(line,offset)&&line.length>2,'row mismatch');
  input.focus({preventScroll:true});input.setSelectionRange(at,at);
  await tick();await tick();
  ensure(input===document.activeElement&&input.value===data.body,'field focus');
  return {line,at,offset,original:data.body,n:data.body.split('\n').length};
 }
 async function measure(phase,kind,pages,n,page,action){
  const info=await setup(pages,n,page);
  const {line,offset,at,original}=info;
  const isNative=kind==='textKit';
  const character=action==='plain'?'甲':'家';
  if(isNative){
   $('nativeBodyOpen').click();
   await wait(380);
   await until(()=>post('focused'),'responder');
  }
  const rows=[];
  const serial=revision;
  const firstNode=paper.children[page], lastNode=paper.lastElementChild;
  let last='';
  for(let i=1;i<=14;i++){
   const addition=character.repeat(i);
   const expected=original.slice(0,at)+addition+original.slice(at);
   const middle={offset,page,text:line.slice(0,2)+addition+line.slice(2)};
   if(action==='commit'){
    if(isNative)ensure(await post('compose-bench'),'IME mark');
    else await observe(input,'mark',original.slice(0,at)+last+'jia'+original.slice(at),0,{});
    ensure(revision===serial+i-1,'marked input leaked');
   }
   let handlerStart=null,handler=null,work;
   function enter(){handlerStart=now()}
   function end(){if(handlerStart!==null)handler=now()-handlerStart}
   input.addEventListener('input',enter,true);
   document.addEventListener('input',end,false);
   const driver={postMessage(name){work=post(name+'-bench')}};
   const sample=await observe(input,action,expected,info.n,middle,isNative?driver:send);
   const second=await tick().then(now);
   input.removeEventListener('input',enter,true);
   document.removeEventListener('input',end,false);
   ensure(handler!==null,'missing handler');
   if(isNative){
    const reply=await work;
    ensure(reply&&reply.exact&&reply.ms>=0,'native revision');
    sample.responderMs=reply.ms;
    const s=await post('sync');
    ensure(!s.blocked&&s.settled&&s.n===i,'native receipt');
   }
   sample.handler=handler;
   sample.inputToSecondFrame=second-handlerStart;
   ensure(input.value===expected&&getDraft().body===expected&&revision===serial+i,'draft delivery');
   ensure(input.selectionEnd===at+i&&input.selectionStart===at+i,'native selection');
   if(i>2)rows.push(sample);
   last=addition;clearTimeout(storeTimer);
  }
  if(isNative){
   ensure(await post('done'),'close');
   await until(()=>post('closed'),'close sheet');
   ensure(input===document.activeElement&&input.selectionStart===at+last.length,'restore caret');
  }
  const samePage=firstNode===paper.children[page],sameTail=lastNode===paper.lastElementChild;
  const old=paper.innerHTML,count=$('count').textContent;
  const expected=original.slice(0,at)+last+original.slice(at);
  ensure(input.value===expected&&Array.from(paper.querySelectorAll('[data-offset]'),node=>node.textContent).join('\n')===expected,'all paragraphs');
  resetMetrics();render();
  ensure(old===paper.innerHTML&&count===$('count').textContent,'pagination mismatch');
  const meta={phase,kind,pages,page:page+1,action};
  cases.push({...meta,paragraphs:info.n,units:original.length,fullMatch:true,samePage,sameTail,metrics:summarize(rows)});
  raw.push({...meta,rows});
 }
 let stage='setup';
 try{
  ensure(hosted&&control&&$('nativeBodyOpen'),'native host');
  // Reverse the order on even rounds, and run the same synthetic cases.
  for(const phase of [1,2,3,4]){
   const order=phase%2?['webKit','textKit']:['textKit','webKit'];
   for(const [pages,n,page] of [[1,6,0],[10,250,1],[100,2770,79]]){
    for(const action of ['plain','commit']){
     for(const kind of order){
      stage=[phase,pages,page+1,action,kind].join('/');
      await measure(phase,kind,pages,n,page,action);
     }
    }
   }
  }
  ensure(cases.length===48,'series');
  return JSON.stringify({passed:true,visibleWebView:true,systemIME:null,physicalDisplay:null,
   clock:'JavaScript dispatch to observed DOM and subsequent rAF',cases,raw});
 }catch(e){
  return JSON.stringify({passed:false,visibleWebView:true,stage,failure:String(e.message||e).slice(0,220),cases,raw});
 }
}
