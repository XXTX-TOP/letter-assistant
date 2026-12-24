'use strict';
// Fixed synthetic QA only. Uses actual built catalog compiler and the
// deterministic selection body of inline-completion.js, not a reimplemented
// matching algorithm. The DOM/browser transaction is tested separately.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{performance}=require('node:perf_hooks');
const root=path.resolve(__dirname,'..'),src=fs.readFileSync(path.join(root,'src/inline-completion.js'),'utf8');
const [p,o,x]=JSON.parse(execFileSync('python3',['-B','-c','import json; from pathlib import Path; from phrase_catalog import compile_catalog; from general_lexicon_catalog import compile_general_catalog; from original_completion_catalog import compile_original; p=compile_catalog(Path("data/professional-phrases.v1.json"),Path("data/engineering-terms.v1.json")); o=compile_general_catalog(Path("data/general-office-lexicon")); print(json.dumps([p,o,compile_original(Path("data/original-completion.v1.json"),o,p)],ensure_ascii=False))'],{cwd:root,encoding:'utf8',maxBuffer:2*1024*1024}));
const pi=require('../src/phrase-index.js'),gf=require('../src/general-office-lexicon.js').create, general=gf(o),words=require('../src/professional-word-candidates.js'),extra=require('../src/original-office-completion.js').create(x,gf);
assert.equal(o.words.split('\n').length,4275);assert.equal(p.rows.length,250);assert.equal(p.terms.length,36);
assert.equal(x.wordCount,1918);assert.equal(x.phraseCount,561);assert.equal(x.anchors.length,28);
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
'const s={kind,prefix};const show=(_s,suffix,source,options=[])=>validSuffix(suffix)?{primary:suffix,options:[suffix,...options.filter(v=>v!==suffix&&validSuffix(v))].slice(0,5),source,type:"unique",count:[suffix,...options.filter(v=>v!==suffix&&validSuffix(v))].slice(0,5).length}:null;'+
'const showGeneral=(_s,d)=>d?.type==="unique"?show(_s,d.suffix,"general"):d&&["shared","choices"].includes(d.type)&&Number.isSafeInteger(d.count)&&d.count>=2&&Array.isArray(d.alternatives)&&d.alternatives.length>=2&&d.alternatives.length<=5&&new Set(d.alternatives).size===d.alternatives.length&&d.alternatives.every(validSuffix)&&(d.type==="shared"?validSuffix(d.suffix)&&d.alternatives.every(v=>v.startsWith(d.suffix)):d.suffix===null)?{primary:d.type==="shared"?d.suffix:null,options:d.alternatives,source:"general-"+d.type,type:d.type,count:d.count}:null;'+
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
const sixth=JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-sixth-fixture.json'),'utf8'));
assert.equal(sixth.length,304);assert.equal(new Set(sixth.map(r=>r.kind+'\0'+r.input)).size,304);
// Existing #86 authoritative results pinned; retained misses and explicit choices
// must never be manufactured as unique matches just to raise top-one scores.
const sixthPreserved={"审批权限划分":{"options":["划分","清单"],"primary":null},"主副送单位":null,"设备出厂编号":{"options":["资料"],"primary":"资料"},"设备检修履历":null,"空调回风过滤网":null,"空调检修口":{"options":["空间"],"primary":"空间"},"风机电机防护":null,"风机皮带张紧":{"options":["张力"],"primary":"张力"},"空调水系统排气":null,"风口调节阀":null,"新风百叶防雨":null,"冷冻水过滤器":null,"风机震动测量":null,"机房通风量":{"options":["散热"],"primary":"散热"},"摄像机供电模块":null,"监控存储周期":{"options":["容量"],"primary":"容量"},"门禁控制箱":{"options":["模块","电源"],"primary":null},"门禁电源模块":null,"电梯层门地坎":{"options":["门锁"],"primary":"门锁"},"轿厢照明电源":{"options":["状态"],"primary":"状态"},"电梯紧急报警":{"options":["通话"],"primary":"通话"},"电梯缓冲器":{"options":["冲装置"],"primary":"冲装置"},"电梯检修开关":{"options":["开关","装置"],"primary":null},"电梯曳引轮":{"options":["机"],"primary":"机"},"电梯底坑照明":{"options":["排水","照明"],"primary":null},"电梯底坑爬梯":null,"电梯限速器":{"options":["位开关"],"primary":"位开关"},"园林树池盖板":null,"室外排水坡":{"options":["水沟盖"],"primary":"水沟盖"},"院墙压顶石":null,"水景循环泵":{"options":["环装置"],"primary":"环装置"},"室外设施防锈":{"options":["巡检"],"primary":"巡检"},"分项能耗分析":{"options":["统计"],"primary":"统计"},"设备运行台数":{"options":["交接","参数"],"primary":null},"能耗计量点位":{"options":["分区"],"primary":"分区"},"水表计量误差":{"options":["核对"],"primary":"核对"},"公区用能类型":{"options":["类型","边界"],"primary":null},"材料进场复验":{"options":["验收"],"primary":"验收"},"外窗密封胶缝":{"options":["修复"],"primary":"修复"},"地坪漆基层":{"options":["色差","起皮"],"primary":null},"墙面饰面接缝":{"options":["层"],"primary":"层"},"吊顶检修空间":null,"合同履约节点":{"options":["情况","评价"],"primary":null},"服务质量抽检":{"options":["评价"],"primary":"评价"},"项目结算资料":{"options":["料审核"],"primary":"料审核"},"合同履约期限":null,"集水坑盖板":{"options":["格栅","液位计","盖板"],"primary":null},"水箱溢流水位":{"options":["管口"],"primary":"管口"},"消防管道支架":{"options":["吊架"],"primary":"吊架"},"有关技术和费用条件尚需进一步核实。":{"options":["步明确具体影响范围。"],"primary":"步明确具体影响范围。"}};
let sixthHits=0,sixthChoices=0,sixthProtected=0,sixthOther=0;
for(const r of sixth){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);sixthProtected++;}else if(Object.hasOwn(sixthPreserved,r.term)){assert.deepEqual(got?{options:got.options,primary:got.primary}:null,sixthPreserved[r.term],r.input);if(got?.options.includes(r.expected[0]))sixthChoices++;else sixthOther++;}else{assert.equal(got?.primary,r.expected[0],r.input);sixthHits++;}}
assert.equal(sixthHits,230);assert.equal(sixthChoices,5);assert.equal(sixthProtected,24);assert.equal(sixthOther,45);
// Freeze all 28,530 pre-seventh decisions, not merely whether expected text
// appears in the first five. Digest includes ordered options, default/null,
// source, decision type and full count. The inputs are independently frozen:
// 27,386 exact SHA plus the original six existing fixtures.
const strictOld=[...require('./original-office-completion-matrix.cjs'),...fixed,...natural,...third,...fourth,...fifth,...sixth];
assert.equal(strictOld.length,28530);
const strictLines=strictOld.map(r=>JSON.stringify(lookup(r.kind,r.input))).join('\n')+'\n';
const strictOldSHA256=require('node:crypto').createHash('sha256').update(strictLines).digest('hex');
assert.equal(strictOldSHA256,'67a213b6f3adffbccbdb235d44f544bea4b9a0839718a325dee4eafef82a36f5','all pre-seventh complete ordered decisions must remain identical');
assert.deepEqual(lookup('工作联系函','请将相关处理情况'),{primary:'书面反馈。',options:['书面反馈。'],source:'dictionary',type:'unique',count:1});
const seventh=JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-seventh-fixture.json'),'utf8'));
assert.equal(seventh.length,493);assert.equal(new Set(seventh.map(r=>r.kind+'\0'+r.input)).size,493);
// Preserve existing legitimate alternative results and disclosed declined targets.
const seventhPreserved={"飘窗窗台积水":null,"地砖接缝松散":null,"屋面防水鼓包":{"options":["卷材"],"primary":"卷材"},"地下室顶板湿痕":null,"潮湿印迹范围":null,"防水层保护面":{"options":["护"],"primary":"护"},"排水坡向倒置":null,"地面贯通裂缝":null,"地库地坪脱皮":{"options":["漆修复"],"primary":"漆修复"},"地库排水沟沉积":null,"车行出入口门岗":null,"车辆通行识别":{"options":["标识"],"primary":"标识"},"车位标线缺损":null,"车道通行障碍":null,"地库反光护角":{"options":["设施"],"primary":"设施"},"大堂门禁通行":null,"石材拼缝勾缝":null,"公区墙面污染":{"options":["保护","污染"],"primary":null},"饰面板拼接高差":null,"公区成品保护膜":{"options":["护拆除","护措施"],"primary":"护"},"公区构件松动":null,"电梯厅门套划伤":null,"楼层标识安装":null,"电缆端头封护":null,"电缆桥架盖板":null,"电气回路命名":null,"配电图纸版本":null,"停供电记录表":null,"集水井液位异常":null,"排水泵自动状态":null,"排水泵故障告警":{"options":["指示"],"primary":"指示"},"供水压力波动":null,"水泵基础积水":{"options":["减振"],"primary":"减振"},"水箱进水控制":null,"排水立管异响":{"options":["伸缩节","检查口"],"primary":null},"排水口防异物":null,"给水阀门启闭":{"options":["检查"],"primary":"检查"},"排水井盖破损":null,"消火栓箱标牌":{"options":["识"],"primary":"识"},"消火栓栓口渗漏":{"options":["压力"],"primary":"压力"},"喷淋末端压力":{"options":["排水"],"primary":"排水"},"喷淋末端标识":null,"消防水泵铭牌":{"options":["巡检","接合器","控制柜","远程控制"],"primary":null},"消防控制柜状态":null,"消防电话标识":null,"防火封堵缺失":{"options":["修复"],"primary":"修复"},"监控画面丢失":null,"监控画面遮挡":{"options":["清晰度","遮挡"],"primary":null},"门禁读卡异常":{"options":["装置","面板"],"primary":null},"门禁联动记录":{"options":["测试"],"primary":"测试"},"对讲通话中断":{"options":["测试"],"primary":"测试"},"对讲设备清册":{"options":["单核对"],"primary":"单核对"},"设备联网状态":null,"电梯运行异响":{"options":["状态"],"primary":"状态"},"电梯启用状态":null,"电梯轿厢载重":{"options":["扶手","视频"],"primary":null},"电梯轿厢划伤":null,"电梯轿顶积尘":{"options":["护栏"],"primary":"护栏"},"电梯底坑杂物":{"options":["排水","照明"],"primary":null},"电梯底坑渗漏":null,"电梯机房温度":{"options":["通风"],"primary":"通风"},"电梯机房标识":null,"电梯运行告警":{"options":["状态"],"primary":"状态"},"电梯检验标志":{"options":["识"],"primary":"识"},"风机运行异响":{"options":["常分类"],"primary":"常分类"},"风机排风方向":null,"排风口堵塞":null,"送风口积尘":{"options":["风量"],"primary":"风量"},"送风口固定件":null,"风管接口漏风":null,"风管保温脱落":{"options":["层"],"primary":"层"},"冷凝水排放口":null,"冷凝水倒流":{"options":["排水坡度","提升泵","集水盘"],"primary":null},"空调回风受阻":{"options":["口"],"primary":"口"},"设备机房闷热":null,"植物长势异常":null,"清除枯死植株":null,"绿地排水不畅":{"options":["巡查"],"primary":"巡查"},"景观池底沉积":null,"水景循环异常":{"options":["装置"],"primary":"装置"},"园区石材松动":null,"装修施工计划":{"options":["范围"],"primary":"范围"},"施工范围核对":null,"装修垃圾堆放":{"options":["堆放","清运"],"primary":null},"材料进场通道":null,"公区墙面保护":{"options":["保护","污染"],"primary":null},"电梯轿厢保护":null,"管道排水保护":null,"装修过程巡查":null,"异常持续范围":null,"影响对象范围":null,"应急处置反馈":{"options":["预案"],"primary":"预案"},"现场异常变化":null,"实际受影响范围":{"options":["范围核实"],"primary":"范围核实"},"现场复验条件":{"options":["件确认"],"primary":"件确认"},"现场图片记录":null,"处理过程记录":null,"整改事项清单":null,"整改完成反馈":{"options":["时间"],"primary":"时间"},"整改工序确认":null,"整改资料缺失":{"options":["项清单"],"primary":"项清单"},"复验结果记录":{"options":["签认"],"primary":"签认"},"约定事项跟踪":null,"未整改事项":{"options":["项核实"],"primary":"项核实"},"未决事项清册":{"options":["登记"],"primary":"登记"},"处理意见台账":null,"现场复查签认":{"options":["记录"],"primary":"记录"},"服务事项受理":{"options":["清单"],"primary":"清单"},"公共设施使用":null,"出行提示事项":null,"服务通知记录":null,"服务沟通记录":null,"家庭装修咨询":null,"事项解释说明":null,"工程变更说明":null,"服务项目明细":null,"预计费用说明":null,"实际支出核对":null,"备品备件移交":{"options":["交明细"],"primary":"交明细"},"文稿内容核对":null,"文件签收登记":{"options":["记录"],"primary":"记录"},"收件部门核对":null,"事项协调对象":null,"事项办理依据":{"options":["结果","进度"],"primary":null},"工作任务分解":{"options":["清单"],"primary":"清单"},"会议意见记录":null,"会议事项跟踪":null,"办公流程优化":null,"现阶段尚无法依据外观情况确认设备功能状态。":{"options":["能"],"primary":"能"},"现场情况与现有资料存在差异，需进一步核对。":{"options":["步明确具体影响范围。"],"primary":"步明确具体影响范围。"},"会议建议根据核查结果逐项明确后续处理安排。":{"options":["理安排"],"primary":"理安排"},"会议明确有关事项仍需结合现场情况核实。":{"options":["况判断实际影响。"],"primary":"况判断实际影响。"}};
const withdrawnSeventh="请将相关处理情况及后续安排及时反馈。";
let seventhHits=0,seventhChoices=0,seventhProtected=0,seventhOther=0,seventhWithdrawn=0;
for(const r of seventh){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);seventhProtected++;}else if(r.term===withdrawnSeventh){assert.deepEqual(r.expected,['时反馈。']);assert.equal(got,null,'withdrawn conflicting sentence; fixed expectation retained');seventhWithdrawn++;}else if(Object.hasOwn(seventhPreserved,r.term)){assert.deepEqual(got?{options:got.options,primary:got.primary}:null,seventhPreserved[r.term],r.input);if(got?.options.includes(r.expected[0]))seventhChoices++;else seventhOther++;}else{assert.equal(got?.primary,r.expected[0],r.input);seventhHits++;}}
assert.equal(seventhHits,324);assert.equal(seventhChoices,4);assert.equal(seventhProtected,36);assert.equal(seventhOther,128);assert.equal(seventhWithdrawn,1);
// The complete original 939 authored coverage cases are frozen verbatim.
// The withdrawn sentence's two original positive targets now intentionally
// abstain to preserve the longstanding default. Keep both inputs/expectations;
// do not count conservative sacrifice as a target hit or delete the cases.
const coverageBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-seventh-coverage-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(coverageBytes).digest('hex'),'f3efbefa25ce7ca8c914275743075cd28dad4d48b353c080bf0b3819a58267dd');
const seventhCoverage=JSON.parse(coverageBytes);assert.equal(seventhCoverage.length,939);
let seventhCoverageHits=0,seventhCoverageComplete=0,seventhCoverageWithdrawn=0;
for(const r of seventhCoverage){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);seventhCoverageComplete++;}else if(r.term===withdrawnSeventh){assert.deepEqual(r.expected,['时反馈。']);assert.equal(got,null,r.input);seventhCoverageWithdrawn++;}else{assert.equal(got?.primary,r.expected[0],r.input);seventhCoverageHits++;}}
assert.equal(seventhCoverageHits,624);assert.equal(seventhCoverageComplete,313);assert.equal(seventhCoverageWithdrawn,2);
// Eighth extension: protect the complete already corrected seventh decisions
// (including intentionally withdrawn prior targets), not merely target contains.
const digestDecisions=rs=>require('node:crypto').createHash('sha256').update(rs.map(r=>JSON.stringify(lookup(r.kind,r.input))).join('\n')+'\n').digest('hex');
assert.equal(digestDecisions([...seventh,...seventhCoverage]),'c1722aac912fd8dcbf470cf3dd8067b92ec95a5285e5a323ab6b9f51f138f78b','all prior 493+939 full decisions');
const eighthAccepted=new Set(JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-eighth-accepted.json'),'utf8')));assert.equal(eighthAccepted.size,175);
const eighthBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-eighth-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(eighthBytes).digest('hex'),'b1cc681209aeade3d6fb83e8fc5be41bd9ee5f68eeea2efd09cc452f440391fc');
const eighth=JSON.parse(eighthBytes);assert.equal(eighth.length,370);assert.equal(new Set(eighth.map(r=>r.kind+'\0'+r.input)).size,370);
const eighthUnselected=eighth.filter(r=>!eighthAccepted.has(r.term));assert.equal(eighthUnselected.length,195);
assert.equal(digestDecisions(eighthUnselected),'7f4cee6488158329d89fafb3e2ea910200c04fdca7a5c3719ee71a9d2c7848c0','all unselected/old/sensitive full decisions');
const eighthChoices={"办公设备领用":["报废","调拨","领用"],"办公设备报废":["报废","调拨","领用"],"征求意见汇总":["反馈","汇总"]};
let eighthHits=0,eighthChoiceHits=0,eighthProtected=0;
for(const r of eighth){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);eighthProtected++;}else if(eighthAccepted.has(r.term)){if(Object.hasOwn(eighthChoices,r.term)){assert.deepEqual(got,{primary:null,options:eighthChoices[r.term],source:'general-choices',type:'choices',count:eighthChoices[r.term].length},r.input);assert(got.options.includes(r.expected[0]));eighthChoiceHits++;}else{assert.equal(got?.primary,r.expected[0],r.input);eighthHits++;}}}
assert.equal(eighthHits,172);assert.equal(eighthChoiceHits,3);assert.equal(eighthProtected,36);
const eighthCoverageBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-eighth-coverage-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(eighthCoverageBytes).digest('hex'),'184091e09a41daed6655a19af6ecb3e97baddf492557eb1acdd2e5fb1978e978');
const eighthCoverage=JSON.parse(eighthCoverageBytes);assert.equal(eighthCoverage.length,525);let eighthCoverageHits=0,eighthCoverageComplete=0;
for(const r of eighthCoverage){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);eighthCoverageComplete++;}else{assert.equal(got?.primary,r.expected[0],r.input);eighthCoverageHits++;}}
assert.equal(eighthCoverageHits,350);assert.equal(eighthCoverageComplete,175);
// Ninth challenge frozen before evaluating the approved eighth data. Keep every
// rejected input (including old default and complete-word conflicts) unchanged.
const ninthAccepted=new Set(JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-ninth-accepted.json'),'utf8')));assert.equal(ninthAccepted.size,176);
const ninthBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-ninth-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(ninthBytes).digest('hex'),'7db09e24ca646b2c9f140ea970a1e5485e06521988d1a1e082705c0a6b1b466e');
const ninth=JSON.parse(ninthBytes);assert.equal(ninth.length,362);assert.equal(new Set(ninth.map(r=>r.kind+'\0'+r.input)).size,362);
assert.equal(digestDecisions([...eighth,...eighthCoverage]),'b31ce78c13eca73def865b18d415c7a62433cb1ea76b739981c4b2cb72210a79','all previous 370+525 complete ordered decisions');
const ninthUnselected=ninth.filter(r=>!ninthAccepted.has(r.term));assert.equal(ninthUnselected.length,186);
assert.equal(digestDecisions(ninthUnselected),'e721b2f1704d96c9db760c1afbd6c77296339a6fb1689634b54de1049edc9946','all rejected/old/sensitive complete decisions');
let ninthHits=0,ninthProtected=0;
for(const r of ninth){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);ninthProtected++;}else if(ninthAccepted.has(r.term)){assert.equal(got?.primary,r.expected[0],r.input);ninthHits++;}}
assert.equal(ninthHits,176);assert.equal(ninthProtected,36);
const ninthCoverageBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-ninth-coverage-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(ninthCoverageBytes).digest('hex'),'9a698984dd9c4f0bb2b06da244299988c112452a6aaa17a60343754dfcaa3246');
const ninthCoverage=JSON.parse(ninthCoverageBytes);assert.equal(ninthCoverage.length,528);let ninthCoverageHits=0,ninthCoverageComplete=0;
for(const r of ninthCoverage){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);ninthCoverageComplete++;}else{assert.equal(got?.primary,r.expected[0],r.input);ninthCoverageHits++;}}
assert.equal(ninthCoverageHits,352);assert.equal(ninthCoverageComplete,176);
// Tenth challenge covers fifteen document purposes without introducing new
// document-type support. All selected ambiguous natural inputs remain choices.
const tenthAccepted=new Set(JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-tenth-accepted.json'),'utf8')));assert.equal(tenthAccepted.size,158);
const tenthBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-tenth-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(tenthBytes).digest('hex'),'2c253e4b03f6c15db575a604b0ee7e8c9c15ce57b24cd815b8167266a3bb177a');
const tenth=JSON.parse(tenthBytes);assert.equal(tenth.length,376);assert.equal(new Set(tenth.map(r=>r.kind+'\0'+r.input)).size,376);
assert.equal(digestDecisions([...ninth,...ninthCoverage]),'df01b4e5d9a870edbfe7fc67caba1e42f6750df986c69abd834cffa456904f5e','all previous 362+528 complete ordered decisions');
const tenthUnselected=tenth.filter(r=>!tenthAccepted.has(r.term));assert.equal(tenthUnselected.length,218);
assert.equal(digestDecisions(tenthUnselected),'6a29d21699030c1fcc7780d95d531609196c1b504928887cbe70ea81d91d277a','all rejected/old/sensitive complete decisions');
const tenthChoices={"批复事项跟踪":["范围","跟踪"],"议案审议程序":["意见","程序"],"议案审议意见":["意见","程序"],"检验批资料":["签认","资料"]};
let tenthHits=0,tenthChoiceHits=0,tenthProtected=0;
for(const r of tenth){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);tenthProtected++;}else if(tenthAccepted.has(r.term)){if(Object.hasOwn(tenthChoices,r.term)){assert.deepEqual(got,{primary:null,options:tenthChoices[r.term],source:'general-choices',type:'choices',count:2},r.input);assert(got.options.includes(r.expected[0]));tenthChoiceHits++;}else{assert.equal(got?.primary,r.expected[0],r.input);tenthHits++;}}}
assert.equal(tenthHits,154);assert.equal(tenthChoiceHits,4);assert.equal(tenthProtected,36);
const tenthCoverageBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-tenth-coverage-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(tenthCoverageBytes).digest('hex'),'e07c6cde093e3d2a70789aa9ae31e127154223b6d47a5c186caaaac7e2ae727a');
const tenthCoverage=JSON.parse(tenthCoverageBytes);assert.equal(tenthCoverage.length,474);let tenthCoverageHits=0,tenthCoverageComplete=0;
for(const r of tenthCoverage){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);tenthCoverageComplete++;}else{assert.equal(got?.primary,r.expected[0],r.input);tenthCoverageHits++;}}
assert.equal(tenthCoverageHits,316);assert.equal(tenthCoverageComplete,158);
// Eleventh quality audit: lexicon-only, preserve negation, sensitive
// boundaries and intentional choices without guessing a factual outcome.
const eleventhAccepted=new Set(JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-eleventh-accepted.json'),'utf8')));assert.equal(eleventhAccepted.size,164);
const eleventhBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-eleventh-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(eleventhBytes).digest('hex'),'8b876e59fffeb8f04b1f810c653c22f0ac61407940de57782ccf918bed5f1a21');
const eleventh=JSON.parse(eleventhBytes);assert.equal(eleventh.length,336);assert.equal(new Set(eleventh.map(r=>r.kind+'\0'+r.input)).size,336);
assert.equal(digestDecisions([...tenth,...tenthCoverage]),'32d13ddff8d43790b33ffbe07fbab8db373e81abda1a73ba9c690367bf708f9d','all previous 376+474 complete ordered decisions');
const eleventhUnselected=eleventh.filter(r=>!eleventhAccepted.has(r.term));assert.equal(eleventhUnselected.length,172);
assert.equal(digestDecisions(eleventhUnselected),'25e6b954d3ef13672e299eb02d3e7f71b50aa509205f19e49126b6588bd21878','all rejected/old/sensitive complete decisions');
const eleventhChoices={"承接查验点位":["点位","签认","范围","资料"],"承接查验签认":["点位","签认","范围","资料"],"消防疏散照明":["标牌","照明"],"报警主机时钟":["时钟","记录"],"空调外机底座":["底座","护栏"],"交叉作业计划":["影响","计划"],"现场作业边界":["留痕","边界"],"现场作业留痕":["留痕","边界"]};
let eleventhHits=0,eleventhChoiceHits=0,eleventhShared=0,eleventhProtected=0,eleventhNegation=0,eleventhCompetition=0;
for(const r of eleventh){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);if(r.group==='eleventh-negation-complete')eleventhNegation++;else eleventhProtected++;}else if(r.mode==='prior'){assert.deepEqual(got?.options??[],r.expected,r.input);assert.equal(got?.primary??null,r.expected.length===1?r.expected[0]:null,r.input);eleventhCompetition++;}else if(eleventhAccepted.has(r.term)){if(Object.hasOwn(eleventhChoices,r.term)){assert.deepEqual(got,{primary:null,options:eleventhChoices[r.term],source:'general-choices',type:'choices',count:eleventhChoices[r.term].length},r.input);assert(got.options.includes(r.expected[0]));eleventhChoiceHits++;}else if(r.term==='车道反光镜'){assert.deepEqual(got,{primary:'光',options:['光道钉','光镜'],source:'general-shared',type:'shared',count:2},r.input);eleventhShared++;}else{assert.equal(got?.primary,r.expected[0],r.input);eleventhHits++;}}}
assert.equal(eleventhHits,155);assert.equal(eleventhChoiceHits,8);assert.equal(eleventhShared,1);assert.equal(eleventhProtected,36);assert.equal(eleventhNegation,12);assert.equal(eleventhCompetition,12);
const eleventhCoverageBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-eleventh-coverage-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(eleventhCoverageBytes).digest('hex'),'4c07e6f121d065d5c8ce633973e08f25daa8aa6cb353df804289cb7e4404fb3b');
const eleventhCoverage=JSON.parse(eleventhCoverageBytes);assert.equal(eleventhCoverage.length,492);let eleventhCoverageHits=0,eleventhCoverageChoices=0,eleventhCoverageComplete=0;
for(const r of eleventhCoverage){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);eleventhCoverageComplete++;}else if(r.term==='车道反光镜'){assert.deepEqual(got,{primary:null,options:['道钉','镜'],source:'general-choices',type:'choices',count:2},r.input);assert(got.options.includes(r.expected[0]));eleventhCoverageChoices++;}else{assert.equal(got?.primary,r.expected[0],r.input);eleventhCoverageHits++;}}
assert.equal(eleventhCoverageHits,326);assert.equal(eleventhCoverageChoices,2);assert.equal(eleventhCoverageComplete,164);
// Twelfth quality extension explicitly preserves complete negation, common
// suffixes, sensitive context and old competing defaults within v2 bounds.
const twelfthAccepted=new Set(JSON.parse(fs.readFileSync(path.join(__dirname,'original-office-completion-twelfth-accepted.json'),'utf8')));assert.equal(twelfthAccepted.size,142);
const twelfthBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-twelfth-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(twelfthBytes).digest('hex'),'a82e316e390f68f549ad84a516f0600a0025e2a7f6fb20b9aa47ea6560ee3918');
const twelfth=JSON.parse(twelfthBytes);assert.equal(twelfth.length,336);assert.equal(new Set(twelfth.map(r=>r.kind+'\0'+r.input)).size,336);
assert.equal(digestDecisions([...eleventh,...eleventhCoverage]),'9402c4e278beeabffc866f9550bb2360bab776d0919b03ed79227c126b137252','all previous 336+492 complete ordered decisions');
const twelfthUnselected=twelfth.filter(r=>!twelfthAccepted.has(r.term));assert.equal(twelfthUnselected.length,194);
assert.equal(digestDecisions(twelfthUnselected),'2cbddada52877e8afb1b36e716d6dd320bebad7ab2987306e0ff31b68af034a6','all rejected/old/sensitive complete decisions');
let twelfthHits=0,twelfthChoiceHits=0,twelfthProtected=0,twelfthNegation=0,twelfthCompetition=0;
for(const r of twelfth){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);if(r.group==='twelfth-negation-complete')twelfthNegation++;else twelfthProtected++;}else if(r.mode==='prior'){assert.deepEqual(got?.options??[],r.expected,r.input);assert.equal(got?.primary??null,r.primary,r.input);twelfthCompetition++;}else if(twelfthAccepted.has(r.term)){if(r.term==='回风口遮挡'){assert.deepEqual(got,{primary:null,options:['积灰','遮挡'],source:'general-choices',type:'choices',count:2},r.input);assert(got.options.includes(r.expected[0]));twelfthChoiceHits++;}else{assert.equal(got?.primary,r.expected[0],r.input);twelfthHits++;}}}
assert.equal(twelfthHits,141);assert.equal(twelfthChoiceHits,1);assert.equal(twelfthProtected,36);assert.equal(twelfthNegation,12);assert.equal(twelfthCompetition,12);
const twelfthCoverageBytes=fs.readFileSync(path.join(__dirname,'original-office-completion-twelfth-coverage-fixture.json'));
assert.equal(require('node:crypto').createHash('sha256').update(twelfthCoverageBytes).digest('hex'),'76f7d65eb98456631f7de9baf581b188225e32dfaa12a94d4ee26d89293cddf3');
const twelfthCoverage=JSON.parse(twelfthCoverageBytes);assert.equal(twelfthCoverage.length,426);let twelfthCoverageHits=0,twelfthCoverageComplete=0;
for(const r of twelfthCoverage){const got=lookup(r.kind,r.input);if(r.mode==='abstain'){assert.equal(got,null,r.input);twelfthCoverageComplete++;}else{assert.equal(got?.primary,r.expected[0],r.input);twelfthCoverageHits++;}}
assert.equal(twelfthCoverageHits,284);assert.equal(twelfthCoverageComplete,142);
const asset=JSON.parse(fs.readFileSync(path.join(root,'data/original-completion.v1.json'),'utf8'));
const alias={'函':'工作联系函','请示':'请示','报告':'专题报告','通知':'通知','纪要':'纪要'};
// Exact former asset coverage generated independently of eighth acceptance:
// keep the prior input digest as well as full decision digest. This catches
// old defaults, alternatives, source and counts even where a target still exists.
const priorAssetRows=[];
function priorAssetAdd(kind,input,term,mode,expected){priorAssetRows.push({kind,input,term,mode,expected})}
for(const {term:t} of asset.words)if(!eighthAccepted.has(t)&&!ninthAccepted.has(t)&&!tenthAccepted.has(t)&&!eleventhAccepted.has(t)&&!twelfthAccepted.has(t)){for(const [k,lead]of [['工作联系函',''],['整改函','现场核查，']])priorAssetAdd(k,lead+t.slice(0,-1),t,'exact',[t.slice(-1)]);priorAssetAdd('工作报告',t,t,'abstain',[]);}
for(const row of asset.phrases)if(!eighthAccepted.has(row.phrase)&&!ninthAccepted.has(row.phrase)&&!tenthAccepted.has(row.phrase)&&!eleventhAccepted.has(row.phrase)&&!twelfthAccepted.has(row.phrase)){const t=row.phrase,n=Math.max(5,t.length-4),k=alias[row.kinds[0]];for(const lead of ['', '有关事项：'])priorAssetAdd(k,lead+t.slice(0,n),t,'exact',[t.slice(n)]);priorAssetAdd(k,t,t,'abstain',[]);}
const priorAssets=[...new Map(priorAssetRows.map(r=>[r.kind+'\0'+r.input,r])).values()];
assert.equal(priorAssets.length,4990);
assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(priorAssets)+'\n').digest('hex'),'558cdfd8f3aed02ff30d09ca9d1f1d7c59a831f569e8d3fe55b3b2aff46f5551','exact corrected prior asset inputs');
assert.equal(digestDecisions(priorAssets),'07890ac02a1b2f7b6ca8643ffa3550a86610c42211430c690ed886ed7d2dcdd9','all prior assets complete decision baseline');
const eighthAssetRows=[];
function eighthAssetAdd(kind,input,term,mode,expected){eighthAssetRows.push({kind,input,term,mode,expected})}
for(const {term:t} of asset.words)if(!ninthAccepted.has(t)&&!tenthAccepted.has(t)&&!eleventhAccepted.has(t)&&!twelfthAccepted.has(t)){for(const [k,lead]of [['工作联系函',''],['整改函','现场核查，']])eighthAssetAdd(k,lead+t.slice(0,-1),t,'exact',[t.slice(-1)]);eighthAssetAdd('工作报告',t,t,'abstain',[]);}
for(const row of asset.phrases)if(!ninthAccepted.has(row.phrase)&&!tenthAccepted.has(row.phrase)&&!eleventhAccepted.has(row.phrase)&&!twelfthAccepted.has(row.phrase)){const t=row.phrase,n=Math.max(5,t.length-4),k=alias[row.kinds[0]];for(const lead of ['', '有关事项：'])eighthAssetAdd(k,lead+t.slice(0,n),t,'exact',[t.slice(n)]);eighthAssetAdd(k,t,t,'abstain',[]);}
const eighthAssets=[...new Map(eighthAssetRows.map(r=>[r.kind+'\0'+r.input,r])).values()];
assert.equal(eighthAssets.length,5515);
assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(eighthAssets)+'\n').digest('hex'),'781f2c8c5187c229f32b3a978f17c1fed280a28e4b92b768711b42f77b33de7a','exact prior 1867 asset inputs');
assert.equal(digestDecisions(eighthAssets),'aef552ed099027566525ef3f933eef12d1421c05e8c7c66dff3ee5113d3a95fe','all prior 1867 assets complete decision baseline');
const ninthAssetRows=[];
function ninthAssetAdd(kind,input,term,mode,expected){ninthAssetRows.push({kind,input,term,mode,expected})}
for(const {term:t} of asset.words)if(!tenthAccepted.has(t)&&!eleventhAccepted.has(t)&&!twelfthAccepted.has(t)){for(const [k,lead]of [['工作联系函',''],['整改函','现场核查，']])ninthAssetAdd(k,lead+t.slice(0,-1),t,'exact',[t.slice(-1)]);ninthAssetAdd('工作报告',t,t,'abstain',[]);}
for(const row of asset.phrases)if(!tenthAccepted.has(row.phrase)&&!eleventhAccepted.has(row.phrase)&&!twelfthAccepted.has(row.phrase)){const t=row.phrase,n=Math.max(5,t.length-4),k=alias[row.kinds[0]];for(const lead of ['', '有关事项：'])ninthAssetAdd(k,lead+t.slice(0,n),t,'exact',[t.slice(n)]);ninthAssetAdd(k,t,t,'abstain',[]);}
const ninthAssets=[...new Map(ninthAssetRows.map(r=>[r.kind+'\0'+r.input,r])).values()];
assert.equal(ninthAssets.length,6043);
assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(ninthAssets)+'\n').digest('hex'),'105f75b231d86a4b76be84a3508a65ab901a9ec41d9d0b255ac591e87d00d092','exact prior 2043 asset inputs');
assert.equal(digestDecisions(ninthAssets),'78429f4c3a490757f109f07c76763d5b51886b50eeb61c21e4ee5de6b83b514d','all prior 2043 assets complete decision baseline');
const tenthAssetRows=[];
function tenthAssetAdd(kind,input,term,mode,expected){tenthAssetRows.push({kind,input,term,mode,expected})}
for(const {term:t} of asset.words)if(!eleventhAccepted.has(t)&&!twelfthAccepted.has(t)){for(const [k,lead]of [['工作联系函',''],['整改函','现场核查，']])tenthAssetAdd(k,lead+t.slice(0,-1),t,'exact',[t.slice(-1)]);tenthAssetAdd('工作报告',t,t,'abstain',[]);}
for(const row of asset.phrases)if(!eleventhAccepted.has(row.phrase)&&!twelfthAccepted.has(row.phrase)){const t=row.phrase,n=Math.max(5,t.length-4),k=alias[row.kinds[0]];for(const lead of ['', '有关事项：'])tenthAssetAdd(k,lead+t.slice(0,n),t,'exact',[t.slice(n)]);tenthAssetAdd(k,t,t,'abstain',[]);}
const tenthAssets=[...new Map(tenthAssetRows.map(r=>[r.kind+'\0'+r.input,r])).values()];
assert.equal(tenthAssets.length,6517);
assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(tenthAssets)+'\n').digest('hex'),'73b4433059a931e27a57dbe8ec2ded50b8c4e3b1521d93afbc629637d8b3a5fa','exact prior 2201 asset inputs');
assert.equal(digestDecisions(tenthAssets),'4f34486df8ca8cb432d80b6163f1f72f6ca99c204facbbc57335d9493b64704a','all prior 2201 assets complete decision baseline');
const eleventhAssetRows=[];
function eleventhAssetAdd(kind,input,term,mode,expected){eleventhAssetRows.push({kind,input,term,mode,expected})}
for(const {term:t} of asset.words)if(!twelfthAccepted.has(t)){for(const [k,lead]of [['工作联系函',''],['整改函','现场核查，']])eleventhAssetAdd(k,lead+t.slice(0,-1),t,'exact',[t.slice(-1)]);eleventhAssetAdd('工作报告',t,t,'abstain',[]);}
for(const row of asset.phrases)if(!twelfthAccepted.has(row.phrase)){const t=row.phrase,n=Math.max(5,t.length-4),k=alias[row.kinds[0]];for(const lead of ['', '有关事项：'])eleventhAssetAdd(k,lead+t.slice(0,n),t,'exact',[t.slice(n)]);eleventhAssetAdd(k,t,t,'abstain',[]);}
const eleventhAssets=[...new Map(eleventhAssetRows.map(r=>[r.kind+'\0'+r.input,r])).values()];
assert.equal(eleventhAssets.length,7009);
assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(eleventhAssets)+'\n').digest('hex'),'a5607ded5ec485e30338a9768063ecb87cecca69a29abd23ab420885b0444754','exact prior 2365 asset inputs');
assert.equal(digestDecisions(eleventhAssets),'c6dfb1951f1f008a6668e0e7660b30532b48b3e9fd97d66383973578a717d1d1','all prior 2365 assets complete decision baseline');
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
assert.equal(wordHits,3828);assert.equal(wordCases,3836);assert.equal(phraseHits,1122);assert.equal(phraseCases,1122);assert.equal(anchorCases,84);assert.equal(negative,84);assert.equal(completed,2479);
// Existing exact priority and safety remain authoritative.
assert.equal(lookup('工作联系函','绩效考核制').primary,'度');
assert.equal(lookup('工作联系函','消防').primary,'系统');
assert.equal(lookup('工作联系函','系统管').primary,'理');
assert.equal(lookup('工作联系函','中央控制').primary,null);
for(const line of ['账号密码馈','未知馈','编号A100，止回','检查门','消防联动控制盘'])assert.equal(lookup('工作联系函',line),null,line);
const perf=fixed.filter(r=>r.mode!=='abstain'),dur=[];for(let j=0;j<4;j++){const s=performance.now();for(let i=0;i<20000;i++){const r=perf[i%perf.length];lookup(r.kind,r.input)}dur.push(performance.now()-s)}
dur.sort((a,b)=>a-b);console.log(JSON.stringify({catalogRows:2507,wordCases,wordHits,phraseCases,phraseHits,completed,anchorCases,negative,fixed:48,natural:164,naturalHits,naturalProtected,third:148,thirdHits,thirdProtected,fourth:232,fourthHits,fourthProtected,fifth:248,fifthHits,fifthChoices,fifthProtected,sixth:304,sixthHits,sixthChoices,sixthProtected,sixthOther,seventh:493,seventhHits,seventhChoices,seventhProtected,seventhOther,seventhWithdrawn,strictOld:28530,strictOldSHA256,seventhCoverage:939,seventhCoverageHits,seventhCoverageComplete,seventhCoverageWithdrawn,priorSeventhStrict:1432,priorAssetStrict:4990,eighth:370,eighthHits,eighthChoiceHits,eighthProtected,eighthUnselected:195,eighthCoverage:525,eighthCoverageHits,eighthCoverageComplete,ninth:362,ninthHits,ninthProtected,ninthUnselected:186,ninthCoverage:528,ninthCoverageHits,ninthCoverageComplete,priorEighthStrict:895,priorEighthAssetStrict:5515,tenth:376,tenthHits,tenthChoiceHits,tenthProtected,tenthUnselected:218,tenthCoverage:474,tenthCoverageHits,tenthCoverageComplete,priorNinthStrict:890,priorNinthAssetStrict:6043,eleventh:336,eleventhHits,eleventhChoiceHits,eleventhShared,eleventhProtected,eleventhNegation,eleventhCompetition,eleventhUnselected:172,eleventhCoverage:492,eleventhCoverageHits,eleventhCoverageChoices,eleventhCoverageComplete,priorTenthStrict:850,priorTenthAssetStrict:6517,twelfth:336,twelfthHits,twelfthChoiceHits,twelfthProtected,twelfthNegation,twelfthCompetition,twelfthUnselected:194,twelfthCoverage:426,twelfthCoverageHits,twelfthCoverageComplete,priorEleventhStrict:828,priorEleventhAssetStrict:7009,pinnedPriorityExceptions:4,pinnedLongerCompleteTerm:4,warm20000MedianMs:dur[2],note:'pure lookup informational; not a published latency threshold'}));
