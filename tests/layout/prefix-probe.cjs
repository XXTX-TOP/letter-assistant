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
// Exercise the live form and primitive layout snapshot without mocking a
// change event. Restores and radio clicks need not dispatch the same events.
{
 const input={body:{value:'正文甲'},closing:{value:'请回复'},date:{value:'2027-01-01'},
  embed:{checked:true},sync:{checked:false},subject:{value:'样稿'}};
 let radio={value:'普通'};
 const selector='[name=level]:checked';
 input.entry={querySelector:s=>s===selector?radio:null,
  get elements(){throw Error('Do not enumerate the form to read the checked level')}};
 let serializations=0;
 const ctx={JSON:{stringify:x=>{serializations++;return JSON.stringify(x)}},
  $:k=>input[k],ids:['body','date','subject','closing'],blocks:[],
  document:{querySelector:s=>s===selector?{value:'后备'}:null},
  formatUI:{collect:d=>d},previewSync:{read:el=>el.value}};
 vm.runInNewContext(extract(source,'function getDraft()','const model=')+
  extract(source,'function plainLetterKey(','const blockFields='),ctx);
 const {getDraft,plainLetterKey:key}=ctx;
 const doc=getDraft(),first=key(doc);
 assert.equal(doc.level,'普通');
 input.body.value='正文乙';
 assert.strictEqual(key(getDraft(),first),first);
 assert.equal(serializations,0);
 assert(!JSON.stringify(first).includes(doc.body));
 assert(!JSON.stringify(first).includes('blocks'));
 for(const [name,value] of Object.entries({level:'紧急',sync:true,embed:false,subject:'另一稿',
  closing:'另一落款',date:'2027-01-02',extra:'附注',version:2})){
  assert.notStrictEqual(key({...doc,[name]:value},first),first,name);
 }
 const changed={...doc,note:doc.closing};delete changed.closing;
 assert.notStrictEqual(key(changed,first),first);
 const shorter={...doc};delete shorter.closing;
 assert.notStrictEqual(key(shorter,first),first);
 assert.equal(key({...doc,extra:{content:'mutable'}},first),'');
 assert.equal(key({...doc,level:undefined},first),'');
 assert.strictEqual(key({...doc,blocks:[{caption:'new image'}]},first),first);
 assert.equal(key({...doc,typography:{align:'right'}},first),'');
 assert.equal(key({...doc,marks:{subject:[[0,1,1,'','font']] }},first),'');
 const rich={...doc,marks:{subject:[[0,1,1,'']]}},richKey=key(rich,first);
 rich.marks.subject[0][1]=2;assert.notStrictEqual(key(rich,richKey),richKey);
 radio.value='特急';assert.equal(getDraft().level,'特急');
 radio={value:'加急'};assert.equal(getDraft().level,'加急');
 radio=null;assert.equal(getDraft().level,'后备');
 console.log('PASS live priority, plain metadata reuse, field and nested mark invalidation');
}
const text='正文𠮷'.repeat(78)+'，请核实。';
function preview(kind,input=text,columns=10,reserve=0,used=0){
 const parts=[],reads=[];
 const ctx={northLayout,room:350,used,px:1,isHeading:()=>false,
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
for(const kind of ['notice','letter']){
 // Space for two lines, but a third would be stranded on the next page.
 assert.deepEqual(preview(kind,'甲'.repeat(25),10,0,280).breaks,[0]);
 assert.deepEqual(preview(kind,'甲'.repeat(40),10,0,280).breaks,[0,20]);
 assert.deepEqual(preview(kind,'甲'.repeat(101)).breaks,[0,90]);
}
require('./line-reflow.cjs');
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

const fallback=vm.runInNewContext(fs.readFileSync(require.resolve('../../src/layout.js'),'utf8')+'\nnorthLayout',
 {Intl:{},module:{},require:()=>northLayout.rules},{timeout:500});
// Make the page boundary fall inside each of these user-perceived glyphs.
for(const cluster of ['e\u0301','1️⃣','👩🏽‍💻','🇨🇳','葛\u{e0100}']){
 const mixed='甲'.repeat(99)+cluster+'乙'.repeat(25);
 assert.equal(fallback.cursor(mixed).at(100),99+cluster.length);
 for(const kind of ['notice','letter'])assert.equal(preview(kind,mixed).breaks[1],99);
}
const painted='<span class="textMark" style="color:#FF0000;">标记</span>';
assert.equal(northLayout.metricKey(painted),northLayout.metricKey(painted.replace('FF0000','112233')));
assert.notEqual(northLayout.metricKey(painted),northLayout.metricKey(painted.replace('color:', 'font-weight:700;color:')));
assert.equal(northLayout.metricKey('color:#FF0000;'), 'color:#FF0000;');
console.log('PASS combining, keycap, ZWJ, flag, variation sequence and generated color keys');

// A cursor is only a performance hint. Validate against an independent
// linear scan, including stale cursors, deleted lines and UTF-16 offsets.
{
 const resume=vm.runInNewContext(extract(source,'function resumePoint(','// The cursor offset')+'\nresumePoint');
 const line='段落𠮷 e\u0301\t相同\n',raw=line.repeat(130);
 const points=[32,64,96,128,129].map(index=>({index,offset:line.length*index}));
 const plan={points,source:raw};
 assert.equal(resume({source:raw,points:[]},raw),undefined);
 for(const current of [raw,'',raw.slice(0,-11),' '+raw,raw.slice(3),raw+'\n加行',
  ...points.flatMap(p=>[-1,0,1].map(d=>raw.slice(0,p.offset+d)+'插'+raw.slice(p.offset+d+1)))])
  for(const length of [0,32,33,128,129,Infinity]){
   const expected=points.filter(p=>p.index<length&&current.startsWith(raw.slice(0,p.offset))).at(-1);
   for(const caret of [0,1,320,raw.length,raw.length+1,null,NaN,undefined])
    assert.equal(resume(plan,current,length,caret),expected);
  }
 const at=points[2].offset+1,edited=raw.slice(0,at)+'新'+raw.slice(at+1);
 let checked=0;
 const probe={length:edited.length,slice(a,b){checked+=b-a;return edited.slice(a,b)},
  startsWith(part,start){checked+=part.length;return edited.startsWith(part,start)}};
 assert.equal(resume(plan,probe,Infinity,at+1),points[2]);
 assert.equal(checked,points[3].offset);
 checked=0;
 const first='改'+raw.slice(1);
 const early={length:first.length,startsWith(part,start){checked+=part.length;return first.startsWith(part,start)}};
 assert.equal(resume(plan,early,Infinity,1),undefined);
 assert.equal(checked,points[0].offset);
 console.log('PASS verified checkpoints, stale selection and bounded prefix scan');
}

// Rebuild checkpoints after each edit, as happens when switching between
// two different histories. Verify raw suffix reconstruction, not just indices.
{
 const resume=vm.runInNewContext(extract(source,'function resumePoint(','// The cursor offset')+'\nresumePoint');
 const lines=s=>s.split('\n').map(v=>v.trim()).filter(Boolean);
 const initial='首段𠮷\n\n'+('  重复行 \n').repeat(66)+'末段';
 const cut=initial.indexOf('重复行')+31*'  重复行 \n'.length;
 const changed=initial.slice(0,cut)+'改动\n插入一段'+initial.slice(cut+3);
 let previous=initial;
 for(const next of [initial.slice(5),initial,changed,initial,changed,'',initial,'首段',initial]){
  const saved=lines(previous),points=[];
  let searchAt=0;
  saved.forEach((s,index)=>{
   const offset=previous.indexOf(s,searchAt);
   if(index&&(index%32===0||index===saved.length-1))points.push({index,offset,searchAt});
   searchAt=offset+s.length;
  });
  for(const caret of [0,cut,previous.length+50]){
   const p=resume({points,source:previous},next,Infinity,caret);
   const restored=p?saved.slice(0,p.index).concat(lines(next.slice(p.searchAt))):lines(next);
   assert.deepEqual(restored,lines(next));
  }
  previous=next;
 }
 console.log('PASS first paragraph removal, stale caret, undo/redo and raw suffix reconstruction');
}
require('./mixed-caret.cjs');
require('./rebase-markup.cjs');
