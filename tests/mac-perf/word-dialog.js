// WKWebView.callAsyncJavaScript body. Exercise the editor's button, including
// preflight, transport, completion and archive. Never synthesize a save reply.
const result={ok:false,clicks:[],cases:[],hashes:{},stage:'setup'};
const check=(ok,label)=>{if(!ok)throw Error(label)};
const json=JSON.stringify;
const numbers=()=>localStorage.getItem('bfwy.document.numbers.1');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function photo(i){
 const c=document.createElement('canvas');c.width=360;c.height=240;
 const ctx=c.getContext('2d');
 ctx.fillStyle='rgb(50,90,'+(60+i*40)+')';ctx.fillRect(0,0,c.width,c.height);
 return {kind:'photo',caption:'合成附图'+(i+1),trade:'',drawing:'',place:'',problem:'',advice:'',
         pics:[{url:c.toDataURL('image/jpeg'),w:c.width,h:c.height}]};
}
// Compare the same preview source in the host and an isolated worker.
// No editor responses are patched or intercepted by this diagnostic.
async function blobProbe(source){
 const url=URL.createObjectURL(new Blob([
  "self.onmessage=async ({data})=>{const result=[];for(const part of [data,data.slice(0,1<<20)]){",
  "try{result.push((await part.arrayBuffer()).byteLength)}catch(e){result.push(String(e.name).slice(0,40))}}",
  "postMessage(result)}"
 ],{type:'text/javascript'}));
 let worker;
 try{
  worker=new Worker(url);
  const workerBytes=await Promise.race([
   new Promise((ok,no)=>{worker.onmessage=e=>ok(e.data);worker.onerror=()=>no(Error('probe worker'));worker.postMessage(source)}),
   sleep(4000).then(()=>{throw Error('probe worker timeout')})
  ]);
  return {host:(await source.arrayBuffer()).byteLength,workerBytes};
 }finally{worker?.terminate();URL.revokeObjectURL(url)}
}
async function click(cancel,name){
 const button=$('export'),b=button.getBoundingClientRect();
 check(!button.disabled && b.width && b.height &&
       button.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),'export not clickable');
 result.clicks.push(Date.now());
 button.click();
 check(button.disabled || activeSaves,'export did not start');
 const end=performance.now()+19500;
 while(button.disabled || activeSaves || filing.pending){
  check(performance.now()<end,'export timeout');await sleep(25);
 }
 await filing.flush();
 check(!filing.failures.size,'filing failure');
 const expected=cancel?'已取消保存。':'已保存并校验 '+name;
 if($('flash').textContent!==expected){
  // This program only runs on the hosted synthetic samples. Keep the
  // exact preflight and layout failure instead of an opaque button error.
  const clip=text=>String(text).replace(/data:[^ ]+/g,'[redacted]').slice(0,140);
  result.notice=clip($('flash').textContent);
  result.preflight=clip($('report').textContent);
  result.pageCount=$('sheets').childElementCount;
  result.invalid=Array.from($('entry').querySelectorAll(':invalid'),el=>el.id||el.tagName);
  if(result.notice.includes('生成失败')){
   try{await docx(letterModel(getDraft()));result.zipOnly='generated'}
   catch(error){result.zipOnly=clip(error.name+' '+error.message)}
  }
  throw Error('save response');
 }
}
try {
 await songReady;await document.fonts.ready;
 check(window.webkit?.messageHandlers?.fileStream && filing.nativeSave,'native stream');
 const expected=[];
 for(let i=0;i<2;i++){
  const seq=i?'002':'001',subject=i?'合成附图核对函':'合成单页核对函';
  const body=i?'请核对四张合成图片和各自图注。':'请核对合成单页记录。';
  const number='TEST-2026-01-'+seq,name='20260102-'+seq+'-'+subject+'.docx';
  const images=i?[0,1,2,3].map(photo):[];
  result.stage='prepare '+seq;
  restore({subject,to:'模拟收文组',body,org:'合成单位',branch:'测试组',date:'2026-01-02',
           signDate:'2026-01-02',closing:'特此函告。',seq,stem:'TEST',embed:false,blocks:structuredClone(images)});
  await document.fonts.ready;
  await new Promise(resolve=>requestAnimationFrame(resolve));
  // Production previews lazy-load offscreen pages. Decode the same Blob
  // URLs in detached images, never wait for an unscrolled lazy element.
  const pictures=Array.from($('sheets').querySelectorAll('.pics img'));
  check(pictures.length===images.length,'preview photos');
  if(pictures.length){
   result.stage='decode '+seq;
   result.photoRead=await blobProbe(photoSource(images[0].pics[0].url));
   await Promise.race([
    Promise.all(pictures.map(async pic=>{
     const detached=new Image();
     detached.src=pic.src;
     await detached.decode();
     check(detached.naturalWidth===360&&detached.naturalHeight===240,'preview image dimensions');
    })),
    sleep(7000).then(()=>{throw Error('decode timeout')})
   ]);
  }
  await new Promise(resolve=>requestAnimationFrame(resolve));
  const pages=$('sheets').childElementCount;
  check(pages>0 && (i || pages===1) && $('sheets').textContent.includes(body),'preview');
  const before=await filing.summary(),prior=numbers();
  check(before.length===i && json(JSON.parse(prior||'[]'))===json(expected),'initial archive');
  result.stage='cancel '+seq;
  await click(true,name);
  check(prior===numbers() && json(before)===json(await filing.summary()),'cancel changed records');
  result.stage='save '+seq;
  await click(false,name);
  const receiptMs=Date.now();
  expected.unshift([number,subject]);
  const rows=await filing.summary(),row=rows.find(r=>r.number===number);
  check(json(JSON.parse(numbers()))===json(expected),'number mismatch');
  check(rows.length===i+1 && row && row.title===subject && row.name===name &&
        row.kind==='工作联系函' && row.mode==='saved' && row.output==='Word' && row.events===0,'ledger');
  check(before.every(old=>rows.some(r=>json(r)===json(old))),'previous entry modified');
  const original=await filing.original(row.id);
  check(original.number===number && original.name===name && original.title===subject &&
        (await filing.history(row.id)).length===1 && (await filing.checked(row.sha)).size===row.bytes,'ledger payload');
  const draft=await filing.draft(row);
  check(draft.body===body && draft.subject===subject && draft.seq===seq &&
        letterModel(draft).no===number && draft.blocks.length===images.length,'draft');
  check(row.photos.length===images.length && images.every((img,n)=>{
   const saved=draft.blocks[n];
   return saved.caption===img.caption && saved.pics.length===1 && saved.pics[0].url===img.pics[0].url;
  }),'original photos or captions');
  result.hashes[name]=row.sha;
  result.cases.push({name,number,subject,body,pages,receiptMs,bytes:row.bytes,photos:row.photos,
                     captions:images.map(img=>img.caption),afterCancel:before.length,afterSave:rows.length});
 }
 result.stage='complete';result.ok=true;
} catch(error){result.failure=String(error.message||error).slice(0,160)}
return json(result);
