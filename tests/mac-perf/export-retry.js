// One synthetic image and the real worker in installed Edge and hosted WebKit.
// A terminal image error must never be re-labelled as a missing font.
if(!hosted)throw Error('hosted renderer required');
await songReady;await document.fonts.ready;
const expect=(ok,message)=>{if(!ok)throw Error(message)};
const canvas=document.createElement('canvas');
canvas.width=68;canvas.height=47;
const ctx=canvas.getContext('2d');
ctx.fillStyle='#145ca4';ctx.fillRect(0,0,68,47);
const url=canvas.toDataURL('image/png'),caption='合成附图单项复查';
const body='合成测试，请核对附图后再导出。';
restore({subject:'附图故障恢复',body,to:'虚构单位',org:'合成单位',branch:'工程组',seq:'1',
 date:'2026-01-02',closing:'特此函告。',embed:false,attachment:'合成附图',
 blocks:[{kind:'photo',caption,pics:[{url,w:68,h:47}]}]});
clearTimeout(storeTimer);
await thumbnails;
const prior=JSON.stringify(getDraft()),real=Worker.prototype.postMessage;
let current,submitted=0,requests=0,accepted;
const denied=[];
try{
 Worker.prototype.postMessage=function(task,...args){
  if(task.model){
   submitted++;
   const slot=task.model.blocks[0].pics[0].url;
   expect(slot.imageBlob instanceof Blob&&slot.byteLength>0,'unexpected binary dispatch');
   slot.imageBlob=new Blob([]);
  }
  if(task.token&&task.bytes===url){
   requests++;
   if(current==='absent')task={token:task.token,error:true};
   if(current==='truncated')task={token:task.token,bytes:'data:image/png;base64,AA=='};
   if(current==='invalid')task={token:task.token,bytes:'data:image/png;base64,*'};
  }
  return real.call(this,task,...args);
 };
 for(const fault of ['absent','truncated','invalid','recover']){
  current=fault;
  try{
   const ready=await docx({...model(),embed:true,subsetFonts:true});
   expect(fault==='recover','incomplete DOCX accepted');
   accepted=ready;
  }catch(e){
   expect(fault!=='recover'&&e.name==='PhotoReadError'&&e.message.includes('附图')&&!e.message.includes('嵌字'),
    'wrong export diagnosis for '+fault+': '+e.message);
   denied.push(fault);
  }
  expect(exportThread.running&&JSON.stringify(getDraft())===prior,'worker or draft lost');
 }
}finally{Worker.prototype.postMessage=real}
expect(submitted===4&&requests===4&&denied.length===3&&accepted,'repeated or missing job');
const zip=await wordArchive.open(new File([accepted],'合成.docx'));
const nodes=zip.doc.getElementsByTagNameNS('*','blip');
expect(nodes.length>0&&zip.doc.documentElement.textContent.includes(caption)&&
 zip.doc.documentElement.textContent.includes(body),'missing final text');
const raw=atob(url.split(',')[1]);
let matches=0;
for(const pic of nodes){
 const rel=pic.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','embed');
 if(!rel)continue;
 const bytes=await zip.resource(zip.rels.get(rel));
 if(bytes.length===raw.length&&bytes.every((b,j)=>b===raw.charCodeAt(j)))matches++;
}
expect(matches===1,'lost or repeated original');
return JSON.stringify({submitted,requests,denied,recovered:matches,unchanged:true});
