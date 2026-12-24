'use strict';
// Fixed synthetic QA only. Uses actual built catalog compiler and the
// deterministic selection body of inline-completion.js, not a reimplemented
// matching algorithm. The DOM/browser transaction is tested separately.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{performance}=require('node:perf_hooks');
const root=path.resolve(__dirname,'..'),src=fs.readFileSync(path.join(root,'src/inline-completion.js'),'utf8');
const [p,o,x]=JSON.parse(execFileSync('python3',['-B','-c','import json; from pathlib import Path; from phrase_catalog import compile_catalog; from general_lexicon_catalog import compile_general_catalog; from original_completion_catalog import compile_original; p=compile_catalog(Path("data/professional-phrases.v1.json"),Path("data/engineering-terms.v1.json")); o=compile_general_catalog(Path("data/general-office-lexicon")); print(json.dumps([p,o,compile_original(Path("data/original-completion.v1.json"),o,p)],ensure_ascii=False))'],{cwd:root,encoding:'utf8',maxBuffer:2*1024*1024}));
const pi=require('../src/phrase-index.js'),gf=require('../src/general-office-lexicon.js').create, general=gf(o),words=require('../src/professional-word-candidates.js'),extra=require('../src/original-office-completion.js').create(x,gf);
assert.equal(o.words.split('\n').length,4275);assert.equal(p.rows.length,250);assert.equal(p.terms.length,36);
assert.equal(x.wordCount,800);assert.equal(x.phraseCount,336);assert.equal(x.anchors.length,28);
assert.equal(x.anchors.filter(r=>r[0].length===1).length,10);
assert.equal(extra.stats().words.loaded,false);
const a=src.indexOf(' const groups='),b=src.indexOf(' let provider=');
assert(a>=0&&b>a);
const declarations=src.slice(a,b).replace('/* PROFESSIONAL_PHRASES_V1 */ null','packed');
const gate=src.match(/if\(prefix\.trim\(\)\.length<3[^;]+return null;/)?.[0];assert(gate);
const first=src.indexOf('  const suggestion=phrases(s.kind,s.prefix);'),last=src.indexOf('  // Never load a model',first);assert(first>=0&&last>first);
const logic=src.slice(first,last).replaceAll('show(s,','return show(s,').replaceAll('showGeneral(s,','return showGeneral(s,').replaceAll(';return;',';');
const invoke=new Function('letterPhraseIndex','letterGeneralOfficeLexicon','letterProfessionalWordCandidates','letterOriginalOfficeCompletion','packed',declarations+
'return (kind,prefix)=>{if(!owns(types,kind))return null;'+gate+
'const s={kind,prefix};const show=(_s,suffix,source,options=[])=>validSuffix(suffix)?{primary:suffix,options:[suffix,...options.filter(v=>v!==suffix&&validSuffix(v))].slice(0,5),source}:null;'+
'const showGeneral=(_s,d)=>d?.type==="unique"?show(_s,d.suffix,"general"):d&&["shared","choices"].includes(d.type)&&d.alternatives.length<=5&&d.alternatives.every(validSuffix)?{primary:d.type==="shared"?d.suffix:null,options:d.alternatives,source:"general-"+d.type}:null;'+
'return (()=>{'+logic+'return null})()}');
const lookup=invoke(pi,general,words,extra,p);
const fixed=JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-fixture.json'),'utf8'));
assert.equal(fixed.length,48);assert.equal(new Set(fixed.map(r=>r.kind+'\0'+r.input)).size,48);
for(const r of fixed){const got=lookup(r.kind,r.input);if(r.mode==='abstain')assert.equal(got,null,r.input);else assert(got?.options.some(v=>r.expected.includes(v)),r.input)}
const natural=JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-natural-fixture.json'),'utf8'));
assert.equal(natural.length,164);assert.equal(new Set(natural.map(r=>r.kind+'\0'+r.input)).size,164);
const preserved={消防电话分机:null,电气设备接地:'线核查',电梯信号覆盖:'盖复测'};
let naturalHits=0,naturalProtected=0;
for(const r of natural){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);naturalProtected++;}else if(Object.hasOwn(preserved,r.term)){assert.equal(got?.primary??null,preserved[r.term],r.input);}else{assert.equal(got?.primary,r.expected[0],r.input);naturalHits++;}}
assert.equal(naturalHits,145);assert.equal(naturalProtected,16);
const third=JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-third-fixture.json'),'utf8'));
assert.equal(third.length,148);assert.equal(new Set(third.map(r=>r.kind+'\0'+r.input)).size,148);
const thirdPreserved={值守工作记录:'录归档',临时作业许可:'可手续',工作记录归集:'归档'};
let thirdHits=0,thirdProtected=0;
for(const r of third){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);thirdProtected++;}else if(Object.hasOwn(thirdPreserved,r.term)){assert.equal(got?.primary??null,thirdPreserved[r.term],r.input);}else{assert.equal(got?.primary,r.expected[0],r.input);thirdHits++;}}
assert.equal(thirdHits,125);assert.equal(thirdProtected,20);
const fourth=JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-fourth-fixture.json'),'utf8'));
assert.equal(fourth.length,232);assert.equal(new Set(fourth.map(r=>r.kind+'\0'+r.input)).size,232);
const fourthPreserved={"电缆桥架盖板":{"options":["支吊架"],"primary":"支吊架"},"电气设备台账":{"options":["账编码"],"primary":"账编码"},"消防阀门启闭":{"options":["闭状态"],"primary":"闭状态"},"消火栓箱门":{"options":["给水系统"],"primary":"给水系统"},"消防设备状态":{"options":["态信息"],"primary":"态信息"},"消防联动反馈":{"options":["控制盘"],"primary":"控制盘"},"污水泵运行状态":{"options":["态交接"],"primary":"态交接"},"风机运行电流":{"options":["反馈"],"primary":"反馈"},"排风设备检修":{"options":["修计划","验报告"],"primary":null},"冷凝水排放":{"options":["水坡度"],"primary":"水坡度"},"除湿设备维护":{"options":["保手册","修记录"],"primary":null},"电梯厅门保护":{"options":["地坎"],"primary":"地坎"},"电梯门锁装置":{"options":["回路"],"primary":"回路"},"监控设备清册":{"options":["单核对"],"primary":"单核对"},"摄像机安装位置":{"options":["支架"],"primary":"支架"},"工程质量缺陷":{"options":["保修书"],"primary":"保修书"},"服务验收意见":{"options":["见反馈"],"primary":"见反馈"},"拟结合实际使用情况完善设备维护安排。":{"options":["保手册","修记录"],"primary":null},"请在开展相关检查前做好现场安全准备。":{"options":["全确认"],"primary":"全确认"},"请根据实际安排准备相关工作记录及资料。":{"options":["归档"],"primary":"归档"},"会议建议根据实际情况完善设备维护计划。":{"options":["保手册","修记录"],"primary":null},"设备接地标识":null,"风量平衡调节":null,"合同约定事项":null,"请将需要协调的事项及时汇总并反馈。":null};
let fourthHits=0,fourthProtected=0;
for(const r of fourth){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);fourthProtected++;}else if(Object.hasOwn(fourthPreserved,r.term)){const wanted=fourthPreserved[r.term];assert.deepEqual(got?{options:got.options,primary:got.primary}:null,wanted,r.input);}else{assert.equal(got?.primary,r.expected[0],r.input);fourthHits++;}}
assert.equal(fourthHits,183);assert.equal(fourthProtected,24);
assert.equal(lookup('工作联系函','风量平衡'),null);assert.equal(lookup('工作联系函','合同约定'),null);
assert.equal(lookup('工作联系函','风量平衡调')?.primary,'节');assert.equal(lookup('工作联系函','合同约定事')?.primary,'项');
const fifth=JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-fifth-fixture.json'),'utf8'));
assert.equal(fifth.length,248);assert.equal(new Set(fifth.map(r=>r.kind+'\0'+r.input)).size,248);
const fifthPreserved={"消防管网末端试水":{"options":["水装置"],"primary":"水装置"},"室内消火栓箱":{"options":["给水系统"],"primary":"给水系统"},"消防电源切换":{"options":["换状态"],"primary":"换状态"},"消防控制室联动":{"options":["值守"],"primary":"值守"},"疏散指示灯":{"options":["测试"],"primary":"测试"},"低压配电回路":{"options":["路标签"],"primary":"路标签"},"配电柜电源指示":{"options":["示状态"],"primary":"示状态"},"风机轴承温升":{"options":["度监测"],"primary":"度监测"},"空调风管接口":{"options":["口密封"],"primary":"口密封"},"电梯门机皮带":{"options":["调试"],"primary":"调试"},"外墙排水坡度":{"options":["度复核"],"primary":"度复核"},"质量问题清册":{"options":["单更新"],"primary":"单更新"},"文件流转台账":{"options":["记录"],"primary":"记录"},"拟结合实际办理进度更新未决事项清单。":{"options":["项登记"],"primary":"项登记"},"水泵基础螺栓":null,"湿式报警阀压力表":null,"电缆桥架转弯":null,"电气设备运行温度":null,"电气设备防潮":null,"设备检验合格":null,"服务验收清单":null,"会议议题清单":null};
const fifthAmbiguous={"加压送风口":["口","机"],"加压送风机":["口","机"],"电梯轿厢视频":["扶手","视频"]};
let fifthHits=0,fifthChoices=0,fifthProtected=0;
for(const r of fifth){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);fifthProtected++;}else if(Object.hasOwn(fifthPreserved,r.term)){const wanted=fifthPreserved[r.term];assert.deepEqual(got?{options:got.options,primary:got.primary}:null,wanted,r.input);}else if(Object.hasOwn(fifthAmbiguous,r.term)){assert.equal(got?.primary,null,r.input);assert.deepEqual(got.options,fifthAmbiguous[r.term],r.input);assert(got.options.includes(r.expected[0]));fifthChoices++;}else{assert.equal(got?.primary,r.expected[0],r.input);fifthHits++;}}
assert.equal(fifthHits,199);assert.equal(fifthChoices,3);assert.equal(fifthProtected,24);
const asset=JSON.parse(fs.readFileSync(path.join(root,'data/original-completion.v1.json'),'utf8'));
const alias={'函':'工作联系函','请示':'请示','报告':'专题报告','通知':'通知','纪要':'纪要'};
let wordHits=0,wordCases=0,phraseHits=0,phraseCases=0,completed=0,anchorCases=0,negative=0;
const expectedOld={'交通导向标':'志','高压柜操作指':'南','室外排水沟':null,'水箱溢流管':null};
for(const {term} of asset.words){
 const prefix=term.slice(0,-1),want=term.slice(-1);
 for(const [kind,line] of [['工作联系函',prefix],['整改函','现场核查，'+prefix]]){
  const got=lookup(kind,line);wordCases++;
  if(got?.options.includes(want))wordHits++;
  else{assert(Object.hasOwn(expectedOld,prefix),'unexpected word miss '+prefix);assert.equal(got?.primary??null,expectedOld[prefix],prefix);}
 }
 const done=lookup('工作报告',term);if(term==='墙面垂直度'){assert.equal(done?.primary,'测量','retain previously known longer measurement term');}else if(['管道保温层','风管保温层'].includes(term)){assert.equal(done?.primary,null);assert.deepEqual(done.options,['喷涂施工','施工','浇注施工','经济厚度'],'retain old legal insulation alternatives');}else if(term==='浪涌保护器'){assert.equal(done?.primary,'件动作电流','retain existing longer surge-protection term');}else assert.equal(done,null,'completed term '+term);completed++;
}
for(const row of asset.phrases){
 const n=Math.max(5,row.phrase.length-4),prefix=row.phrase.slice(0,n),want=row.phrase.slice(n),kind=alias[row.kinds[0]];
 if(want)for(const line of [prefix,'有关事项：'+prefix]){phraseCases++;assert(lookup(kind,line)?.options.includes(want),prefix);phraseHits++}
 assert.equal(lookup(kind,row.phrase),null,'completed phrase');completed++;
}
for(const row of asset.anchors){
 for(const lead of ['','现场检查','关于']){
  const got=lookup('工作联系函',lead+row.anchor);assert.deepEqual(new Set(got?.options),new Set(row.suffixes),row.anchor);
  if(row.anchor.length===1&&row.suffixes.length>1)assert.equal(got.primary,null,'single anchor no guessed first');
  anchorCases++;
 }
 for(const lead of ['姓名：','文号','2027年，']){assert.equal(lookup('工作联系函',lead+row.anchor),null);negative++}
}
assert.equal(wordHits,1592);assert.equal(wordCases,1600);assert.equal(phraseHits,672);assert.equal(phraseCases,672);assert.equal(anchorCases,84);assert.equal(negative,84);assert.equal(completed,1136);
// Existing exact priority and safety remain authoritative.
assert.equal(lookup('工作联系函','绩效考核制').primary,'度');
assert.equal(lookup('工作联系函','消防').primary,'系统');
assert.equal(lookup('工作联系函','系统管').primary,'理');
assert.equal(lookup('工作联系函','中央控制').primary,null);
for(const line of ['账号密码馈','未知馈','编号A100，止回','检查门','消防联动控制盘'])assert.equal(lookup('工作联系函',line),null,line);
const perf=fixed.filter(r=>r.mode!=='abstain'),dur=[];for(let j=0;j<4;j++){const s=performance.now();for(let i=0;i<20000;i++){const r=perf[i%perf.length];lookup(r.kind,r.input)}dur.push(performance.now()-s)}
dur.sort((a,b)=>a-b);console.log(JSON.stringify({catalogRows:1164,wordCases,wordHits,phraseCases,phraseHits,completed,anchorCases,negative,fixed:48,natural:164,naturalHits,naturalProtected,third:148,thirdHits,thirdProtected,fourth:232,fourthHits,fourthProtected,fifth:248,fifthHits,fifthChoices,fifthProtected,pinnedPriorityExceptions:4,pinnedLongerCompleteTerm:4,warm20000MedianMs:dur[2],note:'pure lookup informational; not a published latency threshold'}));
