// Only hold animation frames. Use the editor's actual 64 ms fallback.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=name=>fs.readFileSync('src/'+name+'.js','utf8');
const preview=read('preview');
const begin=preview.indexOf('function createLivePreview(){');
const end=preview.indexOf('const previewSync=createLivePreview();');
assert(begin>=0&&end>begin);
const frames=new Map(),timers=new Map(),hooks={addEventListener(){},removeEventListener(){}};
let clock=1,next=0,paints=0;
const ctx=vm.createContext({
 navigator:{},window:hooks,document:{...hooks,body:{classList:{contains:()=>false}}},
 $:()=>hooks,revision:1,projectUI:{active:false},
 Date:class extends Date{static now(){return 1700000000000+clock}},performance:{now:()=>clock},
 setTimeout(fn,ms){timers.set(++next,{fn,ms});return next},clearTimeout:id=>timers.delete(id),
 requestAnimationFrame(fn){frames.set(++next,fn);return next},cancelAnimationFrame:id=>frames.delete(id)
});
vm.runInContext(preview.slice(begin,end)+';globalThis.previewSync=createLivePreview();',ctx);
vm.runInContext(read('diagnostics'),ctx);
vm.runInContext(read('log-trace'),ctx);
const {letterLog:log,previewSync:sync}=ctx;
const request=()=>sync.request(()=>{paints++},'docBody');
function run(ms){
 const item=[...timers].find(([,t])=>t.ms===ms);
 assert(item,'expected timer '+ms);
 timers.delete(item[0]);clock+=ms;item[1].fn();
}
function paint(){request();run(64)}
function deliver(){
 for(const [id,fn] of [...frames])if(frames.delete(id))fn(clock);
}
const measured=()=>log.events().filter(e=>e.code==='FRAME').length;
log.configure(1);
paint();paint();deliver();
assert.equal(measured(),2,'keep both live measurements');
paint();request(); // An actual pending paint alongside one diagnostic callback.
assert.equal(frames.size,2);
log.configure(0);
const manual=frames.size;
deliver();
assert.equal(paints,4,'a diagnostic stop must not suppress a pending repaint');
assert.equal(measured(),2);
log.configure(1);paint();
log.configure(1,'预览');
const scope=frames.size;
deliver();
log.configure(1);paint();
run(600000);
assert.equal(log.mode,0);
const timeout=frames.size;
deliver();
assert.equal(paints,6);
assert.equal(measured(),2);
const result={manual,scope,timeout};
console.log(JSON.stringify({pending:result,paints,measured:measured()}));
assert.deepEqual(result,{manual:1,scope:0,timeout:0},'only the real editor frame should survive');
// A suspended display can still make progress via the 64ms paint fallback.
// A previous revision may never count as this revision's frame.
log.configure(1);
for(let n=0;n<5;n++){ctx.revision++;paint()}
assert.equal(frames.size,1,'obsolete paint probes must not stack while hidden');
deliver();
assert.equal(measured(),3);assert.equal(paints,11);
log.configure(0);
