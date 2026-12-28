// Parse only. Exercise the text/offset oracle independently, without a
// document, event dispatch, WebKit, or generating a measurement receipt.
const fs=require('node:fs'),assert=require('node:assert/strict');
const code=fs.readFileSync(__dirname+'/appkit.js','utf8');
const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
new AsyncFunction('hosted','const pairConfig={pages:[1],samples:1,warmup:0,burst:0};\n'+code);
assert.doesNotMatch(code,/dispatchEvent|execCommand|setRangeText|\.value\s*=(?!=)/);
assert.deepEqual([...code.matchAll(/driver\.postMessage\('([a-z]+)'\)/g)].map(m=>m[1]).sort(),['commit','mark','plain']);
const start=code.indexOf('function paperMatches('),end=code.indexOf('function lineMatches(');
assert(start>=0&&end>start);
const match=new Function('paper','ctx',code.slice(start,end)+'return paperMatches(ctx)');
function rows(expected,parts){
 const nodes=parts.map(([offset,textContent])=>({dataset:{offset:String(offset)},textContent}));
 return match({querySelectorAll:()=>nodes},{expected});
}
const original='甲家\n中段\n末段';
assert(rows(original,[[0,'甲家'],[3,'中段'],[6,'末段']]));
assert(rows(original,[[0,'甲家'],[3,'中'],[4,'段'],[6,'末段']]));
assert(rows('甲家\n中家段\n末段',[[0,'甲家'],[3,'中家段'],[7,'末段']]));
assert(!rows('甲家\n中家段\n末段',[[0,'甲家'],[3,'中家段'],[6,'末段']]));
assert(!rows(original,[[0,'甲家'],[3,'中段'],[6,'末']]));
assert(!rows(original,[[0,'甲家'],[3,'中段'],[3,'中段'],[6,'末段']]));
assert(!rows(original,[[0,'甲家'],[3,'中jia段'],[6,'末段']]));
assert(!rows(original,[[0,'甲家'],[3,'中段'],[6,'末段'],[8,'']]));
console.log('Pair probe syntax and isolated text/offset checks passed (no UI)');

// Use only an injected synthetic counter, never a real clock.
const from=code.indexOf('function probeClock('),to=code.indexOf('Object.assign(report,probeClock');
assert(from>=0&&to>from);
const probe=new Function(code.slice(from,to)+'return probeClock')();
let step=0;
assert.deepEqual(probe(()=>Math.floor(step++/3)),{clockReads:24,clockStepsMs:Array(8).fill(1)});
assert.deepEqual(probe(()=>0),{clockReads:131072,clockStepsMs:[]});
