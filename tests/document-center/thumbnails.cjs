'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const code=fs.readFileSync(path.join(__dirname,'../../src/document-center/thumbnails.js'),'utf8');
const row=(n=1)=>({id:'r-'+n.toString(16).padStart(64,'0'),version:'a'.repeat(64),source:'recovery'});
const uri='data:image/png;base64,AA==';
function fixture(){
 const events=[],buffers=[],requests=[];
 const network=()=>{requests.push(true);throw Error()};
 const cases={encoded:uri,reads:0,fail:false};
 const context={
  setTransform(...v){events.push(['scale',...v])},fillRect(...v){events.push(['box',...v])},
  globalAlpha:1,save(){},restore(){},beginPath(){},rect(){},clip(){},scale(){},
  translate(x,y){events.push(['at',x,y])},measureText(s){return {width:s.length*18}},
  fillText(s){events.push(['glyph',s])},drawImage(img,...v){events.push(['image',...v])},
  getImageData(x,y,width,height){
   if(cases.fail)throw Error('tainted');
   const data=new Uint8ClampedArray(width*height*4).fill(1);buffers.push(data);return {data,width,height};
  },
  putImageData(pixels){events.push(['blit',pixels.width,pixels.height])}
 };
 const doc={defaultView:{getComputedStyle:n=>n.css,location:{origin:'null',protocol:'file:'}},createElement(type){
  assert.equal(type,'canvas');
  return {getContext:()=>context,toDataURL(kind){events.push(['encoded',kind]);return cases.encoded}};
 },createRange(){
  let n,a,b;
  return {setStart(node,start){n=node;a=start},setEnd(_,end){b=end},
   getClientRects(){
    const first={left:90,top:112,width:20,height:10},second={left:90,top:132,width:22,height:10};
    return a<n.wrap&&b>n.wrap?[first,second]:a>=n.wrap?[second]:[first];
   }};
 }};
 function element(tag,attrs={},children=[]){
  const initial={left:90,top:110,width:55,height:25};
  const node={ownerDocument:doc,nodeType:1,tagName:tag,isConnected:true,style:{},css:{fontFamily:'serif',fontSize:'18px',visibility:'hidden',opacity:'1'},
   getBoundingClientRect:()=>initial,classList:{contains:k=>k===attrs.class},getAttribute:k=>attrs[k]??null,hasAttribute:k=>Object.hasOwn(attrs,k),
   firstChild:children[0],matches:s=>s==='.paper'&&attrs.class==='paper'};
  for(let i=1;i<children.length;i++)children[i-1].nextSibling=children[i];
  return node;
 }
 const text={nodeType:3,data:'首字🙂次行',wrap:4};
 const p=element('P',{'data-seq':'2.'},[text]);
 p.css.borderTopWidth='1px';p.css.borderTopStyle='solid';p.css.borderTopColor='black';
 const attrs={src:'blob:null/8da376e3-3ae2-4b54-ae6c-71e4fcfd2d57'};
 const img=element('IMG',attrs);img.complete=true;img.naturalWidth=120;img.naturalHeight=80;
 const note=element('SPAN',{class:'dim'},[{nodeType:3,data:'占位文字',wrap:0}]);
 const paper=element('ARTICLE',{class:'paper'},[p,img,note]);
 paper.offsetWidth=800;paper.offsetHeight=1120;
 paper.getBoundingClientRect=()=>({left:50,top:60,width:400,height:560});
 const root={querySelector:sel=>sel==='.paper'?paper:null};
 const sandbox={document:doc,fetch:network,Image:network,WebSocket:network,XMLHttpRequest:network,
  navigator:{sendBeacon:network},indexedDB:{open:network},localStorage:{getItem:network,setItem:network}};
 vm.createContext(sandbox);vm.runInContext(code,sandbox);
 const service=sandbox.createLetterThumbnails({store:{async resolve(){cases.reads++;throw Error()}}});
 return {service,events,requests,buffers,cases,text,paper,p,img,attrs,root,sandbox};
}
test('a local tile gets the exact stored pixels without encoding or opening the document',async()=>{
 const {service,paper,events,requests,buffers,cases}=fixture(),r=row();
 assert.equal(await service.capture(r,paper),true);
 const stop=new AbortController();stop.abort();
 for(const wrong of [{...r,missing:true},{...r,version:'d'.repeat(64)},{...r,source:'external'}]){
  assert.equal(service.surface(wrong),null);
 }
 assert.equal(service.surface(r,stop.signal),null);
 assert.equal(events.some(e=>e[0]==='blit'),false);
 const first=service.surface(r),second=service.surface(r);
 assert.notEqual(first,second);
 assert.equal(first.width*first.height*4,buffers[0].byteLength);
 assert.deepEqual(events.filter(e=>e[0]==='blit'),Array(2).fill(['blit',first.width,first.height]));
 assert.equal(events.some(e=>e[0]==='encoded'),false);
 assert.deepEqual(requests,[]);assert.equal(cases.reads,0);
 service.clear();assert.equal(service.surface(r),null);assert.ok(!buffers[0].some(Boolean));
});
function asyncImage(){
 const f=fixture(),doc=f.paper.ownerDocument,make=doc.createElement,requests=[],reads=[];
 doc.createElement=type=>Object.assign(make(type),{
  toBlob(cb,type,q){requests.push({cb,type,q,canvas:this})},
  toDataURL(){throw Error('synchronous raster encode on a capable host')}
 });
 f.sandbox.FileReader=class {
  readAsDataURL(blob){reads.push(blob.type);this.result=blob.value;this.onload()}
 };
 return {...f,jobs:requests,reads,tick:()=>new Promise(done=>setImmediate(done))};
}
test('share asynchronous encoding, skip oversized base64 and allow the second live reader',async()=>{
 const {service,paper,jobs,reads,tick,buffers}=asyncImage(),r=row();
 await service.capture(r,paper);
 const a=new AbortController(),first=service.thumbnail(r,a.signal),second=service.thumbnail(r);
 await tick();assert.equal(jobs.length,1);assert.equal(jobs[0].type,'image/png');
 a.abort();jobs[0].cb({type:'image/png',size:200000});await tick();
 assert.deepEqual(reads,[]);assert.equal(jobs.length,2);
 assert.equal(jobs[1].type,'image/jpeg');assert.equal(jobs[1].q,.86);
 const jpeg='data:image/jpeg;base64,AA==';
 jobs[1].cb({type:'image/jpeg',size:1,value:jpeg});
 assert.equal(await first,'');assert.equal(await second,jpeg);
 assert.equal(await service.thumbnail(r),jpeg);assert.equal(jobs.length,2);
 assert.deepEqual(reads,['image/jpeg']);assert.equal(jobs[0].canvas.width,0);
 assert.ok(buffers.every(buf=>!buf.some(Boolean)));
});
test('a second grid stays under the canvas cap while the first grid retires',async()=>{
 const {service,paper,jobs,reads,tick}=asyncImage();
 const first=[];
 for(let i=1;i<=4;i++){await service.capture(row(i),paper);first.push(service.thumbnail(row(i)))}
 await tick();assert.equal(jobs.length,4);service.clear();
 await service.capture(row(5),paper);
 const fifth=service.thumbnail(row(5));await tick();
 assert.equal(jobs.length,4,'avoid a new batch of canvases');
 for(const job of jobs)job.cb({type:'image/png',size:1,value:uri});
 assert.deepEqual(await Promise.all(first),['','','','']);await tick();
 assert.equal(jobs.length,5);assert.deepEqual(reads,[]);
 jobs[4].cb({type:'image/png',size:1,value:uri});
 assert.equal(await fifth,uri);assert.deepEqual(reads,['image/png']);
 assert.ok(jobs.every(job=>job.canvas.width===0));
});
test('an abandoned cover skips its read and can be requested later, a cleared cover cannot',async()=>{
 const {service,paper,jobs,reads,tick}=asyncImage(),r=row();
 await service.capture(r,paper);
 const stop=new AbortController(),pending=service.thumbnail(r,stop.signal);
 await tick();stop.abort();jobs[0].cb({type:'image/png',size:200000});
 assert.equal(await pending,'');assert.equal(jobs.length,1);assert.equal(service.cached(r),true);
 const again=service.thumbnail(r);await tick();
 assert.equal(jobs.length,2);service.clear();
 jobs[1].cb({type:'image/png',size:1,value:uri});
 assert.equal(await again,'');assert.deepEqual(reads,[]);assert.equal(service.cached(r),false);
 assert.equal(jobs[1].canvas.width,0);
});
test('cold and mismatched requests are silent, hidden first sheet uses laid-out positions, pixels encode once on demand',async()=>{
 const {service,events,cases,requests,buffers,root}=fixture();
 const r=row();
 assert.equal(await service.thumbnail(r),'');
 assert.equal(await service.capture(r,root),true);
 assert.deepEqual(events.filter(a=>a[0]==='glyph').map(a=>a[1]).join(''),'2.首字🙂次行');
 assert.ok(events.some(a=>a[0]==='at'&&a[1]===80&&a[2]===114));
 assert.ok(events.some(a=>a[0]==='at'&&a[1]===80&&a[2]===154));
 assert.deepEqual(events.find(a=>a[0]==='image'),['image',80,100,110,50]);
 assert.equal(events.some(a=>a[0]==='encoded'),false);
 assert.equal(await service.thumbnail({...r,version:'b'.repeat(64)}),'');
 assert.equal(await service.thumbnail({...r,missing:true}),'');
 assert.equal(await service.thumbnail({...r,source:'external'}),'');
 assert.equal(await service.thumbnail(r),uri);assert.equal(await service.thumbnail(r),uri);
 assert.equal(events.filter(a=>a[0]==='encoded').length,1);
 assert.deepEqual(events.find(a=>a[0]==='blit'),['blit',257,360]);
 assert.ok(!buffers[0].some(x=>x));assert.equal(cases.reads,0);assert.deepEqual(requests,[]);
});
test('snapshot before WebKit hides the editor, publish only once after the matching save',async()=>{
 const {service,paper,events,buffers,requests}=fixture(),r=row(),doc=paper.ownerDocument;
 doc.fonts={check:()=>true};
 const publish=service.prepare(paper);
 doc.fonts.check=()=>false;
 assert.equal(await service.thumbnail(r),'');
 assert.equal(events.some(a=>a[0]==='encoded'),false);
 assert.equal(publish(r),true);
 assert.equal(publish(row(2)),false);
 assert.equal(service.cached(r),true);
 assert.equal(service.cached({...r,version:'e'.repeat(64)}),false);
 assert.equal(await service.thumbnail(r),uri);
 assert.equal(service.prepare(paper),null,'never force an unloaded font');
 doc.fonts.check=()=>true;
 const mismatch=service.prepare(paper);
 assert.equal(mismatch(null),false);
 assert.equal(mismatch(row(2)),false);
 assert.ok(!buffers.at(-1).some(Boolean));
 const late=service.prepare(paper);
 service.clear();assert.ok(!buffers.at(-1).some(Boolean));
 assert.equal(late(r),false);assert.equal(await service.thumbnail(r),'');
 assert.deepEqual(requests,[]);
});
test('WebKit can leave an unused bundled fallback unloaded behind a local font',async()=>{
 const {service,paper,requests,p}=fixture(),doc=paper.ownerDocument;
 const face={family:'Letter Song',status:'unloaded'},seen=[];
 doc.fonts=Object.assign([face],{status:'loaded',check:spec=>{seen.push(spec);return !spec.includes('Letter Song')}});
 p.css.fontFamily='OriginalSong, 宋体, SimSun, "Letter Song", Songti SC, serif';
 assert.equal(await service.capture(row(),paper),true);
 assert.ok(seen.some(s=>s.endsWith('OriginalSong, 宋体, SimSun, Songti SC, serif')));
 face.status='loading';assert.equal(await service.capture(row(),paper),false);
 face.status='error';assert.equal(await service.capture(row(),paper),false);
 face.status='unloaded';p.css.fontFamily='Letter Song, serif';
 assert.equal(await service.capture(row(),paper),false,'first-choice missing face may not be substituted');
 p.css.fontFamily='Local, Letter Song, Missing, serif';doc.fonts.check=()=>false;
 assert.equal(await service.capture(row(),paper),false,'keep checking the actual local face');
 assert.deepEqual(requests,[]);
});
test('abort, replacement, clear and teardown cancel late requests and discard pixels',async()=>{
 const {service,paper,buffers,events}=fixture(),r=row();
 await service.capture(r,paper);
 const job=new AbortController(),a=service.thumbnail(r,job.signal);job.abort();
 assert.equal(await a,'');assert.equal(await service.thumbnail(r,job.signal),'');
 assert.equal(events.some(e=>e[0]==='encoded'),false);
 const pending=service.thumbnail(r);
 const newer={...r,version:'c'.repeat(64)};
 await service.capture(newer,paper);
 assert.equal(await pending,'');assert.equal(await service.thumbnail(r),'');
 const more=service.thumbnail(newer);service.invalidate();assert.equal(await more,'');
 assert.ok(buffers.every(buf=>!buf.some(x=>x)));
 await service.capture(r,paper);service.clear();assert.equal(await service.thumbnail(r),'');
 await service.capture(r,paper);service.close();assert.equal(await service.thumbnail(r),'');
 assert.equal(await service.capture(r,paper),false);
});
test('no attempt to load a remote, substituted, oversized, unavailable or tainted image',async()=>{
 const {service,requests,paper,img,attrs,events,cases}=fixture(),r=row();
 for(const src of ['https://example.invalid/file','blob:https://example.invalid/item','data:image/svg+xml,<svg/>','file:///path','javascript:example']){
  attrs.src=src;assert.equal(await service.capture(r,paper),false);
 }
 attrs.src=uri;img.currentSrc='blob:null/a';assert.equal(await service.capture(r,paper),false);
 img.currentSrc=attrs.src;img.complete=false;assert.equal(await service.capture(r,paper),false);
 img.complete=true;img.naturalWidth=100000;assert.equal(await service.capture(r,paper),false);
 assert.equal(events.some(e=>e[0]==='image'),false);
 img.naturalWidth=20;cases.fail=true;assert.equal(await service.capture(r,paper),false);
 assert.equal(await service.thumbnail(r),'');assert.deepEqual(requests,[]);
});
test('size and entry limits evict old pages, unsupported layouts never reuse an earlier rendered version',async()=>{
 const {service,paper,cases,buffers,text,p,requests}=fixture();
 for(let i=1;i<=13;i++)await service.capture(row(i),paper);
 assert.equal(await service.thumbnail(row(1)),'');
 assert.equal(await service.thumbnail(row(13)),uri);
 assert.ok(buffers.filter(buf=>buf[0]).length<=11);
 p.css.writingMode='vertical-rl';assert.equal(await service.capture(row(13),paper),false);
 assert.equal(await service.thumbnail(row(13)),'');delete p.css.writingMode;
 cases.encoded='data:image/png;base64,'+'A'.repeat(200000);
 await service.capture(row(14),paper);assert.equal(await service.thumbnail(row(14)),'');
 text.data='字'.repeat(12001);assert.equal(await service.capture(row(15),paper),false);
 paper.isConnected=false;assert.equal(await service.capture(row(1),paper),false);
 assert.deepEqual(requests,[]);
});
