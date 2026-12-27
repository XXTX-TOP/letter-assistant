'use strict';
const assert=require('node:assert/strict'),{find}=require('../src/professional-word-candidates.js');
const kind='工作联系函';
assert.deepEqual(find(kind,'消'),['防','除','耗','毒']);
assert.deepEqual(find(kind,'渗'),['漏','漏水','水','透']);
assert.deepEqual(find(kind,'现场发现消'),['防','除','耗','毒']);
assert.deepEqual(find(kind,'消防'),['系统','设施','设备','联动','通道']);
assert.deepEqual(find(kind,'系统管'),[]);
for(const line of ['你','好','已消','消息消','房号消','电话消','金额消','账号消','密码消','2027消','十元，消','虚构姓名，消','消A','消😊','消\n','x'.repeat(121)+'消']) assert.deepEqual(find(kind,line),[],line);
for(const documentKind of ['函','通知','纪要','报告','请示','公告','合同',''])assert.deepEqual(find(documentKind,'消'),[]);
for(const c of '消渗排电水验整核修通工')assert(find(kind,c).length>=3&&find(kind,c).length<=5);
assert(Object.isFrozen(find(kind,'消')));
console.log('Curated single-Han and ambiguous engineering suffixes PASS; bounded context, sensitive text, unsupported document types, immutable alternatives.');

// Independently pinned human-reviewed QA matrix for committed one-Han prefixes.
const matrix={"给":["水","排水","予"],"供":["电","水","配电","暖","应"],"配":["电","套","置","合"],"门":["窗","禁","锁","框","扇"],"窗":["户","框","扇","台","边"],"墙":["体","面","砖","板"],"地":["坪","面","下","漏"],"屋":["面","顶","檐"],"防":["水","火","护","冻","堵"],"漏":["水","电","点","项"],"泵":["房","站","组","体"],"井":["道","盖","壁"],"阀":["门","组","体","位"],"管":["道","线","井","理","网"],"强":["电","度","制"],"弱":["电","电井","电系统"],"监":["控","测","理","督"],"控":["制","制柜","制器"],"装":["修","饰","置","配"],"设":["备","施","计","置"],"施":["工","工方","工单位","工方案"],"验":["收","证","算"],"收":["尾","口","房","集","悉"],"移":["交","位","除","动"],"交":["付","接","底"],"清":["理","单","洗","运","点"],"查":["验","明","阅","看"],"复":["查","核","验","测","位"],"检":["查","修","验","测","定"],"报":["告","修","备","送"],"请":["协助","核实","确认","配合","示"],"建":["议","设","筑","档"],"议":["题","程"],"协":["调","助","商","同"],"调":["试","整","度","节"],"问":["题","询"],"处":["理","置"],"理":[],"安":["全","装","排","置"],"全":[],"风":["险","机","管","口","量"],"排":["水","查","污","风"],"消":["防","除","耗","毒"],"渗":["漏","漏水","水","透"],"电":["梯","气","源","缆","表"],"水":["表","泵","管","井","位"],"整":["改","理","修"],"改":["造","善","进","动","正"],"核":["实","查","对","验"],"修":["复","缮","改","理"],"通":["风","道","行","电","知"],"工":["程","作","序","期","艺"],"热":["水","源","量","交换"],"冷":["凝","却","水","媒"],"湿":["度","区","润"],"干":[],"保":["温","护","修","养","洁"],"温":["度","控","差"],"层":[],"砂":["浆","石","砾"],"石":["材","膏","板"],"玻":["璃","璃门","璃窗"],"线":["路","缆","槽","管"],"缆":[],"机":["房","械","电","组","柜"],"房":["屋","间","修","门"],"燃":["气","烧","料"],"雨":["水","棚"],"污":["水","染","物"]};
let matches=0,misses=[];const allWords=new Set();
for(const [prefix,expected] of Object.entries(matrix)){
 const actual=find(kind,prefix);assert.deepEqual(actual,expected,prefix);
 assert(actual.length<=5&&new Set(actual).size===actual.length,prefix+' bounds/duplicate');
 if(actual.length)matches++;else misses.push(prefix);
 for(const suffix of actual){assert(/^[\u3400-\u9fff]{1,5}$/u.test(suffix));allWords.add(prefix+suffix)}
 assert.deepEqual(find(kind,'手机号，'+prefix),[]);
 assert.deepEqual(find(kind,'未知'+prefix),[]);
 assert.deepEqual(find('公告',prefix),[]);
}
assert.equal(Object.keys(matrix).length,69);assert.equal(matches,64);assert.deepEqual(misses,['理','全','干','层','缆']);assert.equal(allWords.size,250);
assert.deepEqual(find(kind,'现场发现供'),matrix['供']);assert.deepEqual(find(kind,'关于给'),matrix['给']);assert.deepEqual(find(kind,'存在问'),matrix['问']);
console.log(JSON.stringify({tested:69,matched:matches,abstained:misses,distinctWordOptions:allWords.size,scope:'curated engineering document kinds only'}));

for(const line of ['检查门','经核实，检查门','现场检查门'])assert.deepEqual(find(kind,line),[],'completed-term collision');assert.deepEqual(find(kind,'门'),matrix['门']);

// Independent explicit-topic ranking pairs: same typed anchor, different known topic.
const topicCases=[["集水井现场检查水","泵"],["抄表，需水","表"],["管网，现场检查水","管"],["读卡，核查门","禁"],["门窗安装，核查门","窗"],["锁芯，核查门","锁"],["传感器，核实控","制器"],["配电柜，检查控","制柜"],["饰面，检查收","口"],["完工，核查收","尾"],["值班，需交","接"],["业主收房，需交","付"],["施工图纸，需交","底"],["设备故障，需检","修"],["送样，需检","验"],["检测报告，需检","测"],["设备故障，需报","修"],["工作总结，需报","告"],["报备流程，需报","备"],["排烟，核查风","机"],["安全隐患，核查风","险"],["通风管道，核查风","管"],["保修期，需保","修"],["节能，需保","温"],["保养记录，需保","养"],["环境卫生，需保","洁"],["户内维修，需房","修"],["房屋质量，需房","屋"],["降雨，发现渗","漏水"]];
const nonTopicCases=[["渗","漏"],["水","表"],["门","窗"],["控","制"],["收","尾"],["交","付"],["检","查"],["报","告"],["风","险"],["保","温"],["房","屋"],["关于水","表"],["现场检查水","表"],["集水井与抄表，需水","表"],["读卡与门窗安装，核查门","窗"],["设备故障与工作总结，需报","告"],["排烟与安全隐患，核查风","险"],["保修期与节能，需保","温"]];
let better=0;
for(const [line,preferred] of topicCases){const actual=find(kind,line),base=matrix[line.slice(-1)];assert.equal(actual[0],preferred,line);assert.deepEqual([...actual].sort(),[...base].sort(),line+' must preserve exact options');if(base[0]!==preferred)better++;}
for(const [line,preferred] of nonTopicCases){const actual=find(kind,line);assert.equal(actual[0],preferred,line);assert.deepEqual(actual,matrix[line.slice(-1)],line+' no-confident-topic means original order');}
for(const line of ['姓名集水井，需水','房号，排烟，核查风','金额，保修期，需保','未知设备故障报','2027抄表，需水','读卡，检查门'])assert.deepEqual(find(kind,line),[],line);
console.log(JSON.stringify({topicPairs:topicCases.length,top1:topicCases.length,baseFirstAlreadyCorrect:topicCases.length-better,contextImproved:better,neutralOrConflicting:nonTopicCases.length,noNewCandidates:true}));

// Double-word reordering can promote the sixth candidate without changing
// the default engineering dictionary or manufacturing a new suffix.
const {rankDouble}=require('../src/professional-word-candidates.js');
const elevator=['维保','调试','设备','机房','底坑'];
assert.deepEqual(rankDouble(kind,'底坑积水，需电梯','井道',elevator),['底坑','井道','维保','调试','设备']);
assert.deepEqual(rankDouble(kind,'保养周期，核查电梯','井道',elevator),['维保','井道','调试','设备','机房']);
assert.equal(rankDouble(kind,'电梯','井道',elevator),null);
assert.equal(rankDouble(kind,'保养周期与平层偏差，核查电梯','井道',elevator),null);
for(const line of ['账号密码，核查电梯','账户，核查电梯','银行卡，核查电梯','金额，核查电梯']){assert.deepEqual(find(kind,line),[]);assert.equal(rankDouble(kind,line,'井道',elevator),null)}
assert.equal(rankDouble(kind,'现场核查电梯','井道',['虚构词']),null,'unknown candidate must not be admitted');
console.log('Explicit double-word context may promote existing sixth option; conflict/default/privacy and non-public option rejected.');

// Regress prior independent blind-set conflicts (now revealed) and prove
// generalized strong/weak conflict cancellation, compound nesting, and negation.
const pools={电梯:['井道',elevator],消防:['系统',['系统','设施','设备','联动','通道']],排水:['管道',['管道','系统','立管','设施']],渗漏:['水',['水','点','处理','检测']],整改:['措施',['方案','计划','措施','进度']],工程:['整改',['整改','验收','移交','进度','资料']]};
const evidenceExamples={
 电梯:[['维保','保养计划','维护'],['调试','门机参数','参数'],['设备','设备台账','清册'],['机房','机房通风','控制柜'],['底坑','底坑积水','坑底'],['井道','导轨安装','井壁']],
 消防:[['系统','消防主机','报警主机'],['设施','设施清单','喷淋'],['设备','设备台账','器材'],['联动','联动试验','联合测试'],['通道','疏散路线','出口']],
 排水:[['管道','管道接口','接口'],['系统','集水井','汇水'],['立管','立管位置','竖管'],['设施','地漏格栅','沟渠']],
 渗漏:[['水','墙面水迹','潮湿'],['点','具体漏点','点位'],['处理','止漏方案','修补'],['检测','试验检测','测试']],
 整改:[['方案','施工方案','工法'],['计划','施工时间表','排期'],['措施','防护措施','防护'],['进度','完成比例','销项']],
 工程:[['整改','质量缺陷','缺陷'],['验收','竣工验收','查验'],['移交','移交清单','交接'],['进度','工期节点','工期'],['资料','归档资料','档案']]
};
let conflictChecks=0,negationChecks=0;
for(const [key,rows] of Object.entries(evidenceExamples)){
 const [primary,pool]=pools[key];
 for(const [suffix,strong,weak] of rows){
  const solo=rankDouble(kind,strong+'，核查'+key,primary,pool);assert.equal(solo?.[0]??primary,suffix,strong);
  assert.equal(rankDouble(kind,'不涉及'+strong+'，核查'+key,primary,pool),null,strong+' negation');negationChecks++;
  for(const [other,otherStrong,otherWeak] of rows){
   if(suffix===other)continue;
   for(const competing of [otherStrong,otherWeak]){assert.equal(rankDouble(kind,strong+'与'+competing+'，核查'+key,primary,pool),null,key+' '+strong+' '+competing);conflictChecks++;}
  }
 }
}
const regressions=[['电梯','现场同时需保养设备并校准门机参数，需电梯',null],['消防','联动逻辑与疏散路径均需核实，核查消防',null],['排水','接口漏水与立管位置均待复查，检查排水',null],['电梯','井道最下部积水待处理，检查电梯','底坑'],['电梯','井道底部积水及导轨损伤，核查电梯',null],['排水','立管接口，核查排水','立管'],['消防','消防联动系统，核查消防','联动'],['工程','验收资料，需工程','资料'],['电梯','不涉及底坑积水，核查电梯',null]];
for(const [key,line,preferred] of regressions){const [primary,pool]=pools[key],actual=rankDouble(kind,line,primary,pool);assert.equal(actual?.[0]??null,preferred,line)}
assert(conflictChecks>=200&&negationChecks>=25);
console.log(JSON.stringify({conflictChecks,negationChecks,priorBlindRegressions:regressions.length,policy:'strong-only promotion, weak conflict cancellation, longer compound containment, explicit negation preserves default'}));

// Frozen action-negation paraphrase matrix: 23 general linguistic forms × 6
// distinct topics. Status expressions still represent progress.
const negFixture=require('./fixtures/professional-double-negation-v1.json');
let actionDenials=0;for(const marker of negFixture.markers)for(const [key,cue,primary] of negFixture.cases){
 const [,pool]=pools[key];const text=marker+cue+'，核查'+key;
 assert.equal(rankDouble(kind,text,primary,pool),null,text);actionDenials++;
}
assert.equal(actionDenials,138);
for(const status of negFixture.positiveStatus)assert.equal(rankDouble(kind,status+'，核查整改','措施',pools['整改'][1])?.[0],'进度',status);
for(const text of negFixture.knownRevealed){const key=text.slice(-2),[primary,pool]=pools[key];assert.equal(rankDouble(kind,text,primary,pool),null,text)}
console.log(JSON.stringify({actionDenials,progressStateRetained:negFixture.positiveStatus.length,secondBlindRevealedRegressions:negFixture.knownRevealed.length}));

// Generic explicit parallel structure with an unresolved second item must
// preserve the old order, not assume the known first topic is primary.
const sameTopicLists={电梯:['维保','保养计划','维保记录'],消防:['联动','联动试验','信号反馈'],排水:['立管','立管位置','竖向排水'],渗漏:['点','漏点定位','具体点位'],整改:['计划','时间表','排期'],工程:['资料','归档资料','竣工文件']};
const constructions=[['及','均需'],['与','均待'],['和','均应'],['以及','分别'],['、','都需']];
let unknownParallel=0,consistentParallel=0;
for(const [key,[desired,a,b]] of Object.entries(sameTopicLists)){
 const [primary,pool]=pools[key];
 for(const [join,marker] of constructions){
  for(const [left,right] of [[a,'其他事项'],['其他事项',a]]){
   const line=left+join+right+marker+'明确，核查'+key;assert.equal(rankDouble(kind,line,primary,pool),null,line);unknownParallel++;
  }
  const line=a+join+b+marker+'明确，核查'+key;assert.equal(rankDouble(kind,line,primary,pool)?.[0],desired,line);consistentParallel++;
 }
 const front='分别'+a+'及其他事项，核查'+key;assert.equal(rankDouble(kind,front,primary,pool),null,front);unknownParallel++;
 const sameFront='分别'+a+'及'+b+'，核查'+key;assert.equal(rankDouble(kind,sameFront,primary,pool)?.[0],desired,sameFront);consistentParallel++;
}
assert.equal(unknownParallel,66);assert.equal(consistentParallel,36);
assert.equal(rankDouble(kind,'漏点定位及维修处理均需明确，核查渗漏','水',pools['渗漏'][1]),null);
// A plain neutral invocation is not a second topic; true nested concepts are unaffected.
assert.equal(rankDouble(kind,'具体漏点，处理渗漏','水',pools['渗漏'][1])?.[0],'点');
assert.equal(rankDouble(kind,'井道底部积水，核查电梯','井道',elevator)?.[0],'底坑');
console.log(JSON.stringify({unknownParallel,consistentSameTopicParallel:consistentParallel,revealedThirdBlindRegression:1,neutralInvocationAndCompoundPreserved:true}));

// Native preference admission uses the same fixed public IDs as #67. No
// historical/private input creates identifiers; source policy must separately
// be 'word' and original options must be the whole admitted candidate family.
{
 const {find,learningRows,learningIds}=require('../src/professional-word-candidates.js');
 assert(learningIds.length>30&&learningIds.length<=1024&&new Set(learningIds).size===learningIds.length);
 assert(learningIds.every(id=>/^w[0-9a-f]{8}$/.test(id)));
 const baseline=find(kind,'水'),rows=learningRows(kind,'水',baseline);
 assert(rows&&rows.length===5&&Object.isFrozen(rows)&&rows.every(Object.isFrozen));
 assert.deepEqual(rows.map(r=>r.suffix),baseline);
 assert.deepEqual(learningRows(kind,'现场检查水',find(kind,'现场检查水')).map(r=>r.id),rows.map(r=>r.id));
 for(const line of ['姓名需水','账号需水','具体底坑积水，需水','现场消防','验收','检查门']){
   assert.equal(learningRows(kind,line,find(kind,line)),null,line+' must not learn');
 }
 assert.equal(learningRows(kind,'水',baseline.slice(0,3)),null);
 assert.equal(learningRows(kind,'水',[baseline[1],...baseline.filter(x=>x!==baseline[1])]),null);
 assert.equal(learningRows(kind,'水',[...baseline.slice(0,4),'虚构']),null);
 console.log('Reviewed public preference ID admission: bounded, immutable, no protected or contextual learning.');
}
