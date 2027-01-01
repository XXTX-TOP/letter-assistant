// Embedded in both the editor and its export worker. Synchronous callers
// keep using JS while the first asynchronous compilation is in flight.
const letterDocumentCore=(()=>{
 'use strict';
 const chunkBytes=36864,unitsPerBlock=18431;
 let pending,program,work;
 function instance(){
  const api=new WebAssembly.Instance(program).exports;
  if(api.capacity()!==18432||api.word_slots()!==4400||api.word_capacity()!==23500||
     api.phrase_capacity()!==12000||api.office_slots()!==2048||api.office_capacity()!==13750||
     api.sentence_capacity()!==18800||api.mac_capacity()!==29500||api.memory.buffer.byteLength!==262144||api.input()%4)throw Error('document core ABI');
  const words=new Uint16Array(api.memory.buffer,api.input(),api.capacity());
  const pairs=new Uint32Array(words.buffer,words.byteOffset,words.length/2);
  const vocab=new Uint16Array(words.buffer,words.byteOffset+words.byteLength,api.word_capacity());
  const records=new Uint16Array(words.buffer,vocab.byteOffset+vocab.byteLength,api.phrase_capacity());
  const office=new Uint16Array(words.buffer,records.byteOffset+records.byteLength,api.office_capacity());
  const sentences=new Uint16Array(words.buffer,office.byteOffset+office.byteLength,api.sentence_capacity());
  const mac=new Uint16Array(words.buffer,sentences.byteOffset+sentences.byteLength,api.mac_capacity());
  return {api,words,pairs,vocab,records,office,sentences,mac,bytes:new Uint8Array(words.buffer,words.byteOffset,chunkBytes)};
 }
 async function load(){
  try{
   if(!globalThis.crypto?.subtle||typeof WebAssembly==='undefined')return;
   if(new Uint8Array(Uint16Array.of(1).buffer)[0]!==1)return;
   const bytes=from64('%%DOCUMENT_WASM%%');
   const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
   if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!=='%%DOCUMENT_DIGEST%%')return;
   const module=await WebAssembly.compile(bytes);
   if(WebAssembly.Module.imports(module).length)return;
   program=module;
  }catch(_){/* The offline JS readers and writers remain available. */}
 }
 function prepare(){return pending??=load()}
 function scratch(){
  if(!program){prepare();return}
  return work??=instance();
 }
 function discard(){work=program=null}
 function crc(data,seed){
  let context;
  try{
   context=scratch();
   if(!context)return;
   const {bytes,api}=context;
   for(let i=0;i<data.length;i+=chunkBytes){
    const block=data.subarray(i,i+chunkBytes);
    bytes.set(block);
    seed=api.update(seed,block.length);
   }
   return seed;
  }catch(_){discard()} // Caller retries the original state and entire view.
  finally{if(context)context.bytes.fill(0,0,Math.min(chunkBytes,data.length))}
 }
 // Copy UTF-16 directly. A UTF-8 round trip would destroy lone surrogates.
 // Never retain a view into scratch or dispatch a caller callback during use.
 function characters(text){
  let context;
  try{
   context=scratch();
   if(!context)return;
   const {words,pairs,api}=context;
   let count=0;
   for(let start=0;start<text.length;){
    let size=Math.min(text.length-start,unitsPerBlock);
    if(start+size<text.length){
     const last=text.charCodeAt(start+size-1);
     if(last>=0xd800&&last<=0xdbff)size--;
    }
    // Two raw code units per little-endian store. Never read beyond the
    // current chunk or carry an unpaired tail into the next one.
    let i=0;
    for(;i+1<size;i+=2)pairs[i>>>1]=text.charCodeAt(start+i)|(text.charCodeAt(start+i+1)<<16);
    if(i<size)words[i]=text.charCodeAt(start+i);
    count+=api.characters(size);
    start+=size;
   }
   return count;
  }catch(_){discard()}
  finally{if(context)context.words.fill(0,0,Math.min(unitsPerBlock,text.length))}
 }
 // The fixed public tables are disjoint from transient text and ZIP
 // input. Multiple externally constructed dictionaries keep their own JS
 // data; a later request cannot replace an installed table.
 async function idle(){
  await prepare();
  if(!program)return;
  await new Promise(ready=>{
   if(typeof requestIdleCallback==='function')requestIdleCallback(ready);
   else setTimeout(ready,0);
  });
  return scratch();
 }
 function units(view,start,size){
  let s='';
  for(let i=start;i<start+size&&view[i];i++)s+=String.fromCharCode(view[i]);
  return s;
 }
 const pair=(s,i)=>s.charCodeAt(i)|(s.charCodeAt(i+1)<<16);
 function wordLookup({api},length,office=false){
  const lookup=tail=>{
   const n=tail.length;
   const result=api.lookup(length,n,pair(tail,0),pair(tail,2),n>4?pair(tail,4):0,n>6?pair(tail,6):0,office);
   if(result<=0)return result;
   return {start:result&16383,end:(result>>>14)&16383,length:result>>>28};
  };
  return lookup;
 }
 // Absolute offsets in units of UTF-16, including one end marker.
 function pack(table,list){
  let pos=list.length+1;
  if(pos>table.length)return false;
  for(let i=0;i<list.length;i++){
   const word=list[i];
   if(pos+word.length>table.length)return false;
   table[i]=pos;put(table,pos,word);pos+=word.length;
  }
  table[list.length]=pos;
  return true;
 }
 async function dictionary(source){
  try{
   const state=await idle();
   if(!state||state.hasWords||source.length>state.api.word_slots())return;
   if(!pack(state.vocab,source))return;
   state.api.build_index(0,source.length);
   state.hasWords=true;
   const find=wordLookup(state,source.length);
   find.bounds=state.vocab;
   return find;
  }catch(_){return}
 }
 function phraseLookup({api,words,records},groups,max){
  return (group,line)=>{
   const range=groups[group];
   if(!range)return null;
   const n=Math.min(line.length,max);
   try{
    for(let i=0;i<n;i++)words[i]=line.charCodeAt(line.length-n+i);
    const result=api.phrase(range[0],range[1],n);
    if(!result)return null;
    return {suffix:units(records,result>>>12,(result>>>6)&63),matchedLength:result&63};
   }finally{words.fill(0,0,n)}
  };
 }
 async function phrases(maps,entries,max){
  try{
   const state=await idle();
   if(!state||state.hasPhrases)return;
   const {records}=state,groups=Object.create(null);
   let row=0,pos=entries;
   for(const [name,map] of Object.entries(maps)){
    const start=row;
    for(const key of Array.from(map.keys()).sort())for(const {phrase,legacyRow} of map.get(key)){
     if(pos+1+phrase.length>records.length)return;
     records[row++]=pos;
     records[pos++]=phrase.length|(legacyRow?64:0);
     for(let i=0;i<phrase.length;i++)records[pos++]=phrase.charCodeAt(i);
    }
    groups[name]=[start,row];
   }
   state.hasPhrases=true;
   return phraseLookup(state,groups,max);
  }catch(_){return}
 }
 // The reviewed office tables are already sorted. Compact their space
 // padding into one offset per sentence, then search only within a kind.
 function sentenceLookup({api,words},count){
  return (code,line)=>{
   const n=Math.min(33,line.length);
   try{
    for(let i=0;i<n;i++)words[i+1]=line.charCodeAt(line.length-n+i);
    const hit=api.sentence(count,code.charCodeAt(0),n);
    return hit?{start:hit&2047,end:(hit>>>11)&2047,length:hit>>>22}:null;
   }finally{words.fill(0,0,n+1)}
  };
 }
 async function original(wordTable,count,phraseTable,rows){
  try{
   const state=await idle();
   if(!state||state.hasOffice||count>state.api.office_slots()||rows>2047)return;
   const {office,sentences}=state;
   let pos=rows+1;
   for(let i=0;i<rows;i++){
    sentences[i]=pos;
    const end=(i+1)*33;
    for(let at=33*i;at<end&&phraseTable.charCodeAt(at)!==32;at++){
     if(pos===sentences.length)return;
     sentences[pos++]=phraseTable.charCodeAt(at);
    }
   }
   sentences[rows]=pos;
   pos=count+1;
   for(let i=0;i<count;i++){
    office[i]=pos;
    for(let j=8*i;j<8*i+8&&wordTable.charCodeAt(j)!==32;j++){
     if(pos===office.length)return;
     office[pos++]=wordTable.charCodeAt(j);
    }
   }
   office[count]=pos;
   state.api.build_index(1,count);
   state.hasOffice=true;
   return {word:wordLookup(state,count,true),phrase:sentenceLookup(state,rows)};
  }catch(_){return}
 }
 // Sort once for range queries. Preserve insertion order within each
 // bucket so equal scores keep exactly the same first Tab candidate.
 function stemLookup({api,words},list,order,width){
  return text=>{
   const n=Math.min(width,text.length);
   try{
    for(let i=0;i<n;i++)words[i]=text.charCodeAt(text.length-n+i);
    const depth=api.stems(list.length,n);
    return stemRanges(depth,words.slice(16,38),list,order);
   }finally{words.fill(0,0,38)}
  };
 }
 function stemRanges(depth,bounds,list,order){
  return {depth,get(n){
   const lo=bounds[2*n],hi=bounds[2*n+1];
   if(!(hi>lo))return;
   if(hi===lo+1)return [list[order[lo]]];
   return Array.from(order.slice(lo,hi).sort(),id=>list[id]);
  }};
 }
 async function collocations(complete,width){
  try{
   const state=await idle();
   if(!state||state.hasStems||width>16||complete.size>=8192)return;
   const list=Array.from(complete);
   const order=Uint16Array.from(list,(_,i)=>i);
   order.sort((a,b)=>list[a]<list[b]?-1:list[a]>list[b]?1:0);
   if(!pack(state.mac.subarray(0,24576),Array.from(order,i=>list[i])))return;
   state.api.build_index(2,list.length);
   state.hasStems=true;
   return stemLookup(state,list,order,width);
  }catch(_){return}
 }
 function cueLookup({api,words},count,width,activity){
  return text=>{
   const size=Math.min(text.length,activity?72:64);
   try{
    for(let i=0;i<size;i++)words[i]=text.charCodeAt(text.length-size+i);
    const hit=api.cue(activity,count,size,width);
    return hit?{end:text.length-size+(hit>>>8),n:hit&255}:null;
   }finally{words.fill(0,0,size)}
  };
 }
 async function cues(source,width,activity){
  try{
   const state=await idle(),key=activity?'hasActivity':'hasTopics';
   if(!state||state[key]||width>14)return;
   const list=Array.from(source).sort();
   const table=activity?state.mac.subarray(24576,27264):state.mac.subarray(27264);
   if(list.length>1024||!pack(table,list))return;
   state.api.build_index(activity?3:4,list.length);
   state[key]=true;
   return cueLookup(state,list.length,width,activity);
  }catch(_){return}
 }
 function put(words,offset,s){
  for(let i=0;i<s.length;i++)words[offset+i]=s.charCodeAt(i);
 }
 // Keep only 4 bytes per 16 logical characters. Never close over the
 // paragraph or return a view into scratch, which the next call will erase.
 function offsetMap(index,count,length){
  return {count,at(i){
   if(i===count)return length;
   if(!Number.isInteger(i)||i<0||i>count)return;
   const row=(i>>>4)*2,within=i&15;
   let bits=index[row+1]&((1<<within)-1);
   bits-=(bits>>>1)&0x5555;
   bits=(bits&0x3333)+((bits>>>2)&0x3333);
   bits=(bits+(bits>>>4))&0x0f0f;
   return index[row]+within+((bits+(bits>>>8))&31);
  }};
 }
 function cursor(text){
  const block=16384;
  if(text.length>65535)return;
  let state,used=0;
  try{
   state=scratch();
   if(!state)return;
   const {words,pairs,api}=state;
   const index=new Uint16Array(2*Math.ceil(text.length/16));
   let count=0;
   for(let start=0;start<text.length;){
    const size=Math.min(text.length-start,block);
    used=Math.max(used,size);
    let i=0;
    for(;i+1<size;i+=2)pairs[i>>>1]=text.charCodeAt(start+i)|(text.charCodeAt(start+i+1)<<16);
    if(i<size)words[i]=text.charCodeAt(start+i);
    const read=api.scalar_blocks(size,start,start+size===text.length);
    const units=read&65535,logical=read>>>16;
    if(!units||units>size||!logical||logical>units)throw Error('scalar block');
    index.set(words.subarray(block,block+2*Math.ceil(logical/16)),(count>>>4)*2);
    start+=units;
    count+=logical;
   }
   return offsetMap(index,count,text.length);
  }catch(_){discard()}
  finally{
   if(state){
    state.words.fill(0,0,used);
    state.words.fill(0,block,block+2*Math.ceil(used/16));
   }
  }
 }
 function edit(before,after){
  if(before.length<96||before.length>2000||after.length>2000)return;
  let state;
  try{
   state=scratch();
   if(!state)return;
   put(state.words,0,before);put(state.words,before.length,after);
   return state.api.edit_window(before.length,after.length);
  }catch(_){discard()}
  finally{if(state)state.words.fill(0,0,before.length+after.length)}
 }
 function title(text,limit){
  if(text.length>4096||!(limit>0))return;
  let state;
  try{
   state=scratch();
   if(!state)return;
   const {words,api}=state;
   put(words,0,text);
   const count=api.title_lines(text.length,limit);
   let pos=0;
   const result=[];
   for(let i=0;i<count;i++){
    const end=words[text.length+i];
    result.push(text.slice(pos,end));pos=end;
   }
   result.push(text.slice(pos));
   return result;
  }catch(_){discard()}
  finally{if(state)state.words.fill(0,0,2*text.length)}
 }
 return Object.freeze({prepare,crc,characters,dictionary,phrases,original,collocations,cues,edit,title,cursor});
})();
