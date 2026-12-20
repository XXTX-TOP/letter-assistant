// Browser-side proof for one selected sfnt face. No network, font enumeration or CSS probes.
// Only the two template families are equivalent. A general FangSong, Songti SC or a visually
// similar open face is never an alias. Publisher and license provenance are separate checks.
const letterSfnt=(()=>{
 const families={
  '宋体':{family:['SimSun','宋体'],ps:['SimSun']},
  '仿宋_GB2312':{family:['仿宋_GB2312','FangSong_GB2312','FangSong-GB2312'],ps:['FangSong_GB2312','FangSong-GB2312','FangSongGB2312']},
  'Letter Song':{family:['Letter Song'],ps:['LetterSong-Regular']},
  'Letter Fang':{family:['Letter Fang'],ps:['LetterFang-Regular']}
 };
 const must=(condition,msg='字体结构无法核对')=>{if(!condition)throw Error(msg)};
 // Exact documented aliases only. Do not guess equivalence by substrings,
 // CSS fallback order, filenames, or removing spaces and punctuation.
 const canonical=name=>Object.keys(families).find(key=>families[key].family.includes(name));
 async function fingerprint(bytes){
  must(globalThis.crypto?.subtle,'当前环境无法校验字库摘要');
  const data=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(data),n=>n.toString(16).padStart(2,'0')).join('');
 }
 function embedding(bits){
  // Treat unknown combinations as unverified, including restricted, preview and bitmap-only.
  if(!Number.isInteger(bits)||bits<0||bits>65535)return {editable:false,subset:false};
  return {editable:(bits&~0x108)===0,subset:(bits&~0x008)===0};
 }
 function describe(family,postscript,fsType,covers){
  const match=name=>{
   const spec=Object.prototype.hasOwnProperty.call(families,name)&&families[name];
   return !!spec&&family.every(f=>spec.family.includes(f))&&spec.ps.includes(postscript);
  };
  function missing(text){
   const seen=new Set(),examples=[];
   let count=0;
   for(const ch of text){
    const cp=ch.codePointAt(0);
    if(seen.has(cp))continue;
    seen.add(cp);
    if(!covers(cp)){count++;if(examples.length<4)examples.push('U+'+cp.toString(16).toUpperCase().padStart(4,'0'))}
   }
   return {count,examples};
  }
  return {family,postscript,fsType,...embedding(fsType),match,missing};
 }
 const lookupBits=bits=>cp=>!!(bits[cp>>3]&(1<<(cp&7)));
 function parse(bytes,compact=false){
  must(bytes instanceof Uint8Array&&bytes.length>=128&&bytes.length<=50000000);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=p=>view.getUint16(p),u32=p=>view.getUint32(p);
  const count=u16(4),directory=12+count*16;
  must(u32(0)===65536&&count<=256&&directory<=bytes.length,'仅核对 TrueType 单字面');
  const tables=new Map(),slices=[];
  for(let i=12;i<directory;i+=16){
   const tag=String.fromCharCode(...bytes.subarray(i,i+4)),at=u32(i+8),end=at+u32(i+12);
   must(!tables.has(tag)&&at>=directory&&end<=bytes.length);
   tables.set(tag,{at,end});if(end>at)slices.push([at,end]);
  }
  slices.sort((a,b)=>a[0]-b[0]);
  must(slices.every(([start],i)=>!i||start>=slices[i-1][1]));
  function table(k,n){
   const t=tables.get(k);
   must(t&&t.end-t.at>=n,'字库表不完整 · '+k);
   return t;
  }
  const fsType=u16(table('OS/2',10).at+8);
  const names=table('name',6),n=names.at,total=u16(n+2),start=n+u16(n+4);
  must(total<=4096&&n+6+12*total<=start&&start<=names.end);
  const family=new Set(),ps=new Set(),decoder=new TextDecoder('utf-16be',{fatal:true});
  for(let p=n+6;p<n+6+total*12;p+=12){
   const platform=u16(p),id=u16(p+6);
   if(![0,3].includes(platform)||![1,6,16].includes(id))continue;
   const first=start+u16(p+10),len=u16(p+8);
   must(len&&len%2===0&&len<=512&&first+len<=names.end);
   const name=decoder.decode(bytes.subarray(first,first+len));
   must(name.trim()===name&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name));
   (id===6?ps:family).add(name);
  }
  must(family.size&&ps.size===1,'无法确认字体家族或 PostScript 名');
  const postscript=[...ps][0];
  must(/^[!-~]{1,63}$/.test(postscript)&&!/[()[\]{}<>\/%]/.test(postscript),'PostScript 名异常');
  const glyphCount=u16(table('maxp',6).at+4),locFormat=u16(table('head',54).at+50);
  must(glyphCount>1&&locFormat<=1);
  const step=locFormat?4:2,loca=table('loca',(glyphCount+1)*step).at,glyf=table('glyf',10);
  const offset=id=>locFormat?u32(loca+4*id):2*u16(loca+2*id);
  function usable(id,cp){
   if(!id||id>=glyphCount)return false;
   const a=offset(id),b=offset(id+1);
   if(a>b||b>glyf.end-glyf.at)return false;
   if(cp===32||cp===0xa0||cp===0x3000)return true;
   return b-a>=10&&u16(glyf.at+a)!==0;
  }
  const cmap=table('cmap',4),c=cmap.at,records=u16(c+2),maps=new Map();
  let limit=65535;
  must(!u16(c)&&records<=256&&c+4+records*8<=cmap.end);
  for(let i=c+4;i<c+4+8*records;i+=8){
   const platform=u16(i),encoding=u16(i+2),at=c+u32(i+4);
   if(!(platform===0||platform===3&&[1,10].includes(encoding)))continue;
   must(at>=c+4+records*8&&at+2<=cmap.end);
   const format=u16(at);
   if(![4,12].includes(format)||maps.has(at))continue;
   must(at+16<=cmap.end);
   const end=at+(format===12?u32(at+4):u16(at+2));
   must(end<=cmap.end);
   if(format===12){
    const groups=u32(at+12);
    must(groups<=262144&&at+16+groups*12<=end);
    let last=-1;
    for(let p=at+16;p<at+16+groups*12;p+=12){
     const a=u32(p),b=u32(p+4);
     must(a>last&&a<=b&&b<=0x10ffff);last=b;
    }
    limit=Math.max(limit,last);
    maps.set(at,{format,visitRanges(visit){
     for(let p=at+16;p<at+16+groups*12;p+=12)visit(u32(p),u32(p+4));
    },lookup(cp){
     let l=0,r=groups;
     while(l<r){
      const i=(l+r)>>>1,p=at+16+12*i;
      if(cp<u32(p))r=i;
      else if(cp>u32(p+4))l=i+1;
      else return u32(p+8)+cp-u32(p);
     }
     return 0;
    }});
   }else{
    const segments=u16(at+6)/2;
    must(segments>0&&Number.isInteger(segments)&&at+16+8*segments<=end);
    const ends=at+14,starts=ends+2*segments+2,delta=starts+2*segments,ranges=delta+2*segments;
    let last=-1;
    for(let k=0;k<2*segments;k+=2){
     const a=u16(starts+k),b=u16(ends+k);
     must(a>last&&a<=b);last=b;
     const r=u16(ranges+k);
     if(r)must(!(r%2)&&ranges+k+r>=ranges+2*segments&&ranges+k+r+(b-a)*2+2<=end);
    }
    maps.set(at,{format,visitRanges(visit){
     for(let k=0;k<2*segments;k+=2)visit(u16(starts+k),u16(ends+k));
    },lookup(cp){
     if(cp>=0xffff)return 0;
     let l=0,r=segments;
     while(l<r){
      const i=(l+r)>>>1,k=i*2,a=u16(starts+k);
      if(cp<a)r=i;
      else if(cp>u16(ends+k))l=i+1;
      else{
       const off=u16(ranges+k),id=off?u16(ranges+k+off+2*(cp-a)):cp;
       return id?(id+u16(delta+k))&65535:0;
      }
     }
     return 0;
    }});
   }
  }
  const lookups=[...maps.values()].sort((a,b)=>b.format-a.format);
  must(lookups.length>0&&lookups.length<=16,'没有可核对的 Unicode 字形表');
  const wide=lookups.filter(map=>map.format===12);
  // If Unicode tables disagree on coverage, a different renderer could silently substitute.
  function covers(cp){
   if([9,10,13].includes(cp))return true;
   if(cp<32||cp>0x10ffff||(cp>=0xd800&&cp<=0xdfff)||cp===0x200d||cp===0x200c||
     (cp>=0xfe00&&cp<=0xfe0f)||(cp>=0xe0100&&cp<=0xe01ef))return false;
   const applicable=cp<65536?lookups:wide;
   if(!applicable.length)return false;
   const id=applicable[0].lookup(cp);
   if(!usable(id,cp))return false;
   for(let i=1;i<applicable.length;i++)if(applicable[i].lookup(cp)!==id)return false;
   return true;
  }
  if(!compact)return describe([...family],postscript,fsType,covers);
  // A cached face needs only a coverage bitmap. Do not retain a duplicate
  // full font buffer (or the DataView that refers to it) for the page lifetime.
  const bits=new Uint8Array(1+(limit>>3));
  // Missing from the first map means unusable in every case except the
  // three layout controls. Skip gaps, especially above the BMP. Still check
  // glyph data and agreement with all other applicable maps for each hit.
  function addRange(first,last){
   for(let cp=first;cp<=last;cp++)if(covers(cp))bits[cp>>3]|=1<<(cp&7);
  }
  addRange(9,13);
  lookups[0].visitRanges(addRange);
  return describe([...family],postscript,fsType,lookupBits(bits));
 }
 function deobfuscate(bytes,guid){
  must(bytes instanceof Uint8Array&&bytes.length>=32&&/^\{[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\}$/i.test(guid),'嵌入字体密钥无效');
  const key=guid.match(/[\da-f]{2}/ig).reverse().map(v=>parseInt(v,16));
  const copy=new Uint8Array(bytes);
  for(let i=0;i<32;i++)copy[i]^=key[i%16];
  return copy;
 }
 return {parse,embedding,fingerprint,deobfuscate,canonical};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=letterSfnt;
