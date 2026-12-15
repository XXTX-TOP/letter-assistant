// Read line positions only on an explicit proof request. Binary subdivision
// finds wrapped fragments without one layout call for each character.
function proofSnapshot(m){
 // Re-enable only while reading all pages. Hidden middle pages in long
 // documents may otherwise return empty rectangles during a proof.
 const sheets=$('sheets');
 sheets.classList.add('measuringProof');
 try{return measureProof(m)}
 finally{sheets.classList.remove('measuringProof')}
}
function measureProof(m){
 const pages=[...$('sheets').querySelectorAll('.paper')];
 if(!pages.length||pages.length>250)throw Error('一次请核对 1 到 250 页。');
 const {clean}=layoutCheck,width=m.geo.w/20,height=m.geo.h/20;
 const range=document.createRange(),baseFont=m.project?m.family:layout.rules.letter.body.font;
 const face=officeFaces.get(m.typography?.body)||officeFaces.fromName(baseFont);
 const label=face?.cn||baseFont||'模板字体';
 const font={label,names:[...new Set([face?.cn,face?.en,baseFont].filter(s=>s&&(!face||s===face.cn||s===face.en)))]};
 let letters=0,drawn=0;
 const sign=m.project?m.items.find(b=>b.role==='signature')?.text?.split('\n').filter(Boolean)||[]:m.sign;
 const result={pageStyle:m.project?m.pageStyle:'standard',sign,font,trial:!m.project&&!m.blocks.length,images:0,pages:[]};
 for(const page of pages){
  const bounds=page.getBoundingClientRect(),lines=[];
  if(!bounds.width||!bounds.height)throw Error('请在预览可见时核对分页。');
  const scaleX=width/bounds.width,scaleY=height/bounds.height;
  let body='',text='';
  const header='.workFormHead,.contractHead,.requestHead,.recordHead';
  const add=(value,r,role,block,probe)=>{
   if(++drawn>65000)throw Error('文字格式过多，请分段核对。');
   const previous=lines[lines.length-1],x=(r.left-bounds.left)*scaleX,y=(r.top-bounds.top)*scaleY,w=r.width*scaleX,h=r.height*scaleY;
   if(previous&&previous.block===block&&Math.abs(y+h/2-previous.y-previous.height/2)<=Math.min(h,previous.height)*.42){
    previous.text+=value;
    previous.width=Math.max(previous.width,x+w-previous.x);
    previous.probe=previous.probe&&probe;
   }else lines.push({text:value,role,x,y,width:w,height:h,block,probe});
  };
  const read=(node,start,end,role,block,probe)=>{
   if(start>=end)return;
   range.setStart(node,start);range.setEnd(node,end);
   const rects=range.getClientRects();
   if(rects.length>1&&end-start>1){
    let middle=(start+end)>>>1;
    if(/[\uDC00-\uDFFF]/.test(node.data[middle]))middle++;
    if(middle<end){
     read(node,start,middle,role,block,probe);
     read(node,middle,end,role,block,probe);
     return;
    }
   }
   if(rects.length)add(node.data.slice(start,end),rects[0],role,block,probe);
  };
  let block=0;
  for(const el of page.children){
   if(el.classList.contains('pagenum'))continue;
   block++;
   const label=el.dataset.seq||'',inHeader=el.matches(header);
   text+=label+el.textContent;
   if(!inHeader)body+=label+el.textContent;
   if((letters+=el.textContent.length)>500000)throw Error('一次最多读取 50 万个字符，请分段核对。');
   if(!inHeader&&!el.matches('.headrule'))result.images+=el.querySelectorAll('.pics img, img[alt="现场照片"]').length;
   const part=el.dataset.block!=null?m.items?.[el.dataset.block]:null;
   // The same zero indent is used for headings and continued paragraphs.
   // Closings, attachments and the placeholder do not belong to the body probe.
   const bodyLine=el.matches('.para[data-offset]:not(.dim):not(.head),.para[data-offset][data-continuation],.docP[data-field="body"]:not(.head):not(.docMainTitle)');
   const role=el.matches('.sign')||part?.role==='signature'?'signature':
    bodyLine?'body':inHeader?'header':'other';
   const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
   for(let node;node=walker.nextNode();){
    if(!node.data.trim())continue;
    const probe=!node.parentElement.closest('[style*="font-family"]')&&(!part?.font||part.font===baseFont||!!m.typography?.body);
    read(node,0,node.length,role,block,probe);
   }
  }
  const rows=lines.filter(l=>clean(l.text));
  result.pages.push({width,height,body,text,lines:rows,first:clean(rows[0]?.text||'').slice(0,28),last:clean(rows[rows.length-1]?.text||'').slice(0,28)});
 }
 if(!result.pages.some(p=>clean(p.body)))throw Error('请先填写可核对的正文。');
 return result;
}
