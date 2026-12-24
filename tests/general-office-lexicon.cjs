'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{performance}=require('node:perf_hooks');
const moduleIndex=require('../src/general-office-lexicon.js');
const root=path.join(__dirname,'../data/general-office-lexicon');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8'));
const words=catalog.terms.map(x=>x[0]);
assert.equal(words.length,4275);
assert.equal(new Set(words).size,words.length);
assert.deepEqual(words,[...words].sort());
const index=moduleIndex.create({schema:catalog.schema,words:words.join('\n')});
assert.equal(index.stats().loaded,false);
assert.equal(index.find('消防'),null,'low priority must not claim two-character anchor');
assert.equal(index.stats().loaded,false);
assert.equal(index.find('绩效考核制'),'度');
assert.equal(index.find('消防联动控制'),'盘');
assert.equal(index.find('渗漏检测'),'层');
assert.equal(index.find('系统管'),null,'ambiguous words cannot select an arbitrary candidate');
assert.equal(index.find('绩效考核制度'),null,'completed term not extended');
assert.equal(index.find('虚构地点2027'),null);
assert.equal(index.find('合同'),null);
assert.equal(index.find('x'.repeat(121)+'消防联动控制'),null);
for(const line of ['姓名绩效考核制','文号消防联动控制','金额消防联动控制','手机号渗漏检测','账号密码消防联动控制','2027消防联动控制','A-007消防联动控制','十元，消防联动控制','身份证：渗漏检测'])assert.equal(index.find(line),null,line);
for(const term of ["单扇滑轴内平开窗","单扇滑轴外平开窗","灯泡式水轮发电机","电力系统暂态稳定","电力系统静态稳定","脱硫装置整套启动","高压直流输电系统"])for(const context of ['', '经核实，'])assert.equal(index.find(context+term),null,context+term);
assert.equal(index.find('现场：消防联动控制'),'盘');assert.equal(index.find('现场，渗漏检测'),'层');assert.equal(index.find('近期安排绩效考核制'),'度');
const untouched=moduleIndex.create({schema:catalog.schema,words:words.join('\n')});assert.equal(untouched.find('账号密码消防联动控制'),null);assert.equal(untouched.stats().loaded,false);
assert.equal(index.stats().entries,4275);
// Full exact comparison with a deliberately slow reference is offline only.
const ref=line=>{
 if(typeof line!=='string'||line.length>120||!/^[\u3400-\u9fff，。；：！？、（）《》“”‘’…— \u3000]+$/u.test(line)||/姓名|身份证|手机|电话|联系方式|房号|门牌|文号|发文字号|先生|女士|住址|账号|账户|密码|密钥|金额|单价|银行卡|合同编号|(?:[零〇一二三四五六七八九十百千万亿两]+)(?:年|月|日|元|栋|室|号|层|台|件)/u.test(line))return null;
 const last=line.match(/[\u3400-\u9fff]+$/u)?.[0]||'';
 if(last.length>=8&&words.includes(last.slice(-8)))return null;
 for(let n=Math.min(7,last.length);n>=3;n--){
  const key=last.slice(-n);
  if(words.includes(key))return null;
  const matches=words.filter(word=>word.startsWith(key));
  if(matches.length)return matches.length===1?matches[0].slice(n):null;
 }
 return null;
};
const seen=new Set();let comparisons=0;
for(const word of words)for(let n=3;n<=word.length;n++){
 const prefix=word.slice(0,n);if(seen.has(prefix))continue;seen.add(prefix);
 for(const text of [prefix,'背景'+prefix,'现场：'+prefix,'现场，'+prefix,'姓名'+prefix]){
  assert.equal(index.find(text),ref(text),'binary lookup differs from strict reference');comparisons++;
 }
}
const sequence=['绩效考核制','消防联动控制','渗漏检测','系统管','设备管理制','其他内容'];
const start=performance.now();for(let i=0;i<100000;i++)index.find(sequence[i%sequence.length]);
const elapsed=performance.now()-start;
const sample=catalog.terms.find(x=>x[0]==='消防联动控制盘');
assert(sample&&sample[2].length&&catalog.standards[sample[2][0][0]][0]);
assert.equal(catalog.terms.filter(x=>x[1].length).length,470);
assert.equal(catalog.terms.filter(x=>x[2].length).length,3812);
const packed=JSON.stringify({words:words.join('\n')});
console.log(JSON.stringify({terms:words.length,comparisons,wordStringBytes:Buffer.byteLength(packed),iterations:100000,elapsedMs:Number(elapsed.toFixed(3)),note:'informational local timing only; release gate unchanged'}));

// Independent sorted-reference ambiguity classification across the full catalog.
const prefixGroups=new Map(),completed=new Set(words);
for(const word of words)for(let n=3;n<word.length;n++){const p=word.slice(0,n);if(!prefixGroups.has(p))prefixGroups.set(p,[]);prefixGroups.get(p).push(word)}
let sharedCases=0,choiceCases=0;const ambiguityEntries=[];
for(const [prefix,group] of prefixGroups){
 if(group.length<2||completed.has(prefix))continue;
 const suffixes=group.map(word=>word.slice(prefix.length));
 let common='';for(let i=0;i<suffixes[0].length;i++){const c=suffixes[0][i];if(!suffixes.every(s=>s[i]===c))break;common+=c}
 for(const input of [prefix,'现场：'+prefix]){
  const result=index.resolve(input);assert.deepEqual(result,{type:common?'shared':'choices',suffix:common||null,alternatives:suffixes.slice(0,5),count:suffixes.length},input);
  assert.equal(index.find(input),null,'unique API must not change');if(common)sharedCases++;else choiceCases++;
 }
}
assert.equal(sharedCases,288);assert.equal(choiceCases,312);
// An unshown sixth candidate disagrees with the first five; no fake common prefix.
const hiddenSix=['甲乙丙丁一','甲乙丙丁二','甲乙丙丁三','甲乙丙丁四','甲乙丙丁五','甲乙丙戊六'].sort();
const hiddenIndex=moduleIndex.create({schema:catalog.schema,words:hiddenSix.join('\n')});
assert.deepEqual(hiddenIndex.resolve('甲乙丙'),{type:'choices',suffix:null,alternatives:hiddenSix.slice(0,5).map(x=>x.slice(3)),count:6});
assert.deepEqual(index.resolve('系统管'),{type:'shared',suffix:'理',alternatives:['理','理文件','理模式'],count:3});
assert.deepEqual(index.resolve('中央控制'),{type:'choices',suffix:null,alternatives:['室','盘'],count:2});
assert.equal(index.resolve('系统管理'),null,'completed recognized term is not extended');
const blocked=moduleIndex.create({schema:catalog.schema,words:words.join('\n')});
for(const input of ['姓名系统管','账号密码中央控制','2027电力系','文号中央控制','单扇滑轴内平开窗']){
 assert.equal(blocked.resolve(input),null,input);
}
assert.equal(index.resolve('施工'),null,'two Han not opened indiscriminately');
console.log(JSON.stringify({ambiguousCases:600,shared:sharedCases,choicesOnly:choiceCases,hiddenSixAbstainsFromPrimary:true,uniqueAPIUnchanged:true}));
