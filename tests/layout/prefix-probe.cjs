// Synthetic geometry only. Use the production splitters without a GUI or real fonts.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const northLayout=require('../../src/layout.js');
const source=fs.readFileSync(require.resolve('../../src/preview.js'),'utf8');
const project=fs.readFileSync(require.resolve('../../src/project-preview.js'),'utf8');
function extract(text,start,end){
 const a=text.indexOf(start),b=text.indexOf(end,a);
 assert(a>=0&&b>a);
 return text.slice(a,b);
}
const text='正文𠮷'.repeat(78)+'，请核实。';
function preview(kind,input=text,columns=10,reserve=0){
 const parts=[],reads=[];
 const ctx={northLayout,room:350,used:0,px:1,isHeading:()=>false,
  letterPara:(s,offset)=>({s,offset}),paragraph:(_,s,offset)=>({s,offset}),
  size:row=>{reads.push(row.s.length);return Math.ceil([...row.s].length/columns)*35},
  put:row=>parts.push(row),next:()=>{ctx.used=0}};
 const code=kind==='letter'?extract(source,' function para(s,',' const sig=')+'\npara(input,reserve,0)':
  extract(project,' function split(b){',' const paragraphs=[];')+'\nsplit({text:input,line:35})';
 ctx.input=input;ctx.reserve=reserve;
 vm.runInNewContext(code,ctx,{timeout:500});
 assert.equal(parts.map(row=>row.s).join(''),input);
 let offset=0;
 for(const row of parts){
  assert.equal(row.offset,offset);
  assert(!/^[\udc00-\udfff，。]/.test(row.s));
  assert([...row.s].length<=10*columns);
  offset+=row.s.length;
 }
 return {breaks:parts.map(row=>row.offset),reads:reads.length};
}
const a=preview('letter'),b=preview('notice');
assert.deepEqual(a.breaks,b.breaks);
assert.equal(a.breaks.length,3);
assert(a.reads<=20&&b.reads<=20);
// A 20-character remainder is only one line in a narrow typeface.
// A 12-character remainder may already take two lines in a wider one.
for(const kind of ['notice','letter']){
 assert.deepEqual(preview(kind,'i'.repeat(420),40).breaks,[0,360]);
 assert.deepEqual(preview(kind,'宽'.repeat(112)).breaks,[0,100]);
 assert.deepEqual(preview(kind,'文'.repeat(99)+'《'+'新'.repeat(31)).breaks,[0,99]);
 assert.deepEqual(preview(kind,'文'.repeat(100)+'】'+'新'.repeat(31)).breaks,[0,99]);
}
assert.deepEqual(preview('letter','字'.repeat(100),10,105).breaks,[0,80]);
console.log('PASS measured one-line tail, two-line tail, punctuation and signature reserve');
const calls=new Set();
const probe=northLayout.prefixProbe(n=>n,n=>{
 assert(!calls.has(n),'measured the same prefix twice');
 calls.add(n);return n;
});
assert.equal(probe.fit(40,0),0);
assert.equal(probe.fit(40,29),29);
assert.equal(probe.at(29).height,29);
assert.equal(probe.fit(40,40),40);
console.log('PASS synthetic mixed CJK, offsets and measured prefixes',a,b);

// Model the asynchronous bitmap encoder without decoding a real image.
async function thumbnail(fail){
 const events=[],url='synthetic',sourceBlob={type:'image/jpeg'},entry={refs:1,original:'original'};
 const canvas={getContext:()=>({drawImage(){events.push('draw')}}),toBlob(done){
  events.push('encode');
  if(fail)throw Error('mock encoding failure');
  done({size:1});
 }};
 const job={url,source:sourceBlob,w:4096,h:3072};
 const ctx={job,document:{createElement:()=>canvas,images:[]},usingOriginals:false,
  photoSources:new Map([[url,entry]]),thumbnailJobs:new Map([[url,job]]),liveThumbnail:()=>true,
  URL:{createObjectURL:()=> 'preview'},activeThumbnails:1,exclusiveThumbnail:true,drainThumbnails(){},
  createImageBitmap:async()=>({close:()=>events.push('close')})};
 await vm.runInNewContext(extract(source,'async function makeThumbnail(job)','function drainThumbnails()')+'\nmakeThumbnail(job)',ctx,{timeout:500});
 assert.deepEqual(events,['draw','close','encode']);
 assert.deepEqual([canvas.width,canvas.height,ctx.activeThumbnails,ctx.thumbnailJobs.size],[1,1,0,0]);
 assert.equal(entry.original,'original');
 assert.equal(entry.small,fail?undefined:'preview');
}
thumbnail(false).then(()=>thumbnail(true)).then(()=>console.log('PASS thumbnail lifecycle success and failure'))
 .catch(e=>{console.error(e);process.exitCode=1});
require('./notice-reflow.cjs');
