// Purposes are data. Each chooses defaults and suggested sections, not its own renderer.
// Names double as portable draft identifiers. Changing a label requires a migration.
const documentCatalog=(()=>{
 const forms=typeof module!=='undefined'?require('./forms.js'):workForms;
 const layouts={plain:'普通公文',red:'红头文件',letter:'信函',minutes:'会议记录表',brief:'纪要式',table:'表格式',report:'报告式',order:'命令式'};
 const standards={company:'企业标准',official:'国标参照',custom:'自定义'};
 const groups=new Map(),items=new Map();
 function group(title,rows){
  const names=[];
  for(const [types,layout,guide,recipient=false] of rows){
   for(const name of types.split(' ')){
    if(items.has(name))throw Error('重复的模板名称 '+name);
    const publicNotice=['通知','对外通知','公告','通告','公示','温馨提示','启事','风险提示书','告知书','声明','会议通知'].includes(name);
    const privateLetter=name==='工作联系函';
    const ends=({通知:'特此通知。',对外通知:'特此通知。',公告:'特此公告。',通告:'特此通告。',通报:'特此通报。',
     请示:'妥否，请批示。',项目请示:'妥否，请领导批示。',报告:'特此报告。',批复:'特此批复。',温馨提示:'感谢您的理解与配合！',整改通知书:'特此通知。',声明:'特此声明。',公示:'特此公示。'})[name]||
      (layout==='letter'?'特此函达。':'');
    names.push(name);items.set(name,{name,group:title,layout,guide,recipient,publicNotice,privateLetter,ends});
   }
  }
  groups.set(title,names);
 }
 group('标准公文',[
  ['决议','red','审议事项、决议内容、执行安排'],
  ['决定','red','决定依据、明确事项、执行要求'],
  ['命令（令）','order','发布依据、具体事项、施行时间'],
  ['公报','plain','事项背景、主要情况、公布内容'],
  ['公告','plain','公告事项、适用范围、生效时间、咨询方式'],
  ['通告','plain','适用范围、应知事项、执行期限'],
  ['意见','red','总体要求、主要措施、实施安排'],
  ['通知','plain','通知事项、时间地点、办理要求'],
  ['通报','plain','基本情况、原因分析、后续要求'],
  ['报告','report','工作概况、主要问题、下一步安排',true],
  ['请示','red','请示缘由、拟办意见、请示事项',true],
  ['批复','red','来文及文号、答复意见、落实要求',true],
  ['议案','report','提请审议事项、依据、具体方案',true],
  ['函','letter','来函缘由、商洽事项、回复要求',true],
  ['纪要','brief','会议情况、讨论事项、议定事项']
 ]);
 group('公文范本',[
  ['印发通知','plain','发文字号、印发文件、主送机关、执行要求、单独或联合署名',true]
 ]);
 group('商务函件',[
  ['工作联系函','letter','使用项目原稿表头、签发栏和图文附件'],
  ['对外通知','plain','事由、具体时间、影响范围、配合事项、联系方式'],
  ['温馨提示','plain','提示缘由、办理方法、注意事项、感谢语'],
  ['公示','plain','公示内容、公示期限、意见反馈渠道'],
  ['启事','plain','基本情况、办理地点、联系方式'],
  ['告知书 告知函','letter','告知缘由、告知内容、办理方式',true],
  ['风险提示书 风险提示函','letter','风险情形、影响范围、防范建议',true],
  ['整改函 催办函','letter','事项依据、未完成事项、办理时限、反馈要求',true],
  ['协调函','letter','背景、协调事项、建议安排',true],
  ['回复函','letter','来函文号、逐项回复、后续联系',true],
  ['询价函','letter','需求说明、规格与数量、报价要求、截止时间',true],
  ['邀请函','letter','邀请事由、时间地点、参加方式、回执',true],
  ['感谢函','letter','致谢事由、具体帮助、感谢与祝愿',true]
 ]);
 group('工程技术',[
  ['人员分工','plain','逐人安排项目工程任务、重点点位、汇总时刻和反馈要求'],
  ['工作日报','plain','工程组个人计划、实绩、未测未完、影响、照片、下一步和汇总'],
  ['户内整改日报','report','户内整改进度汇报、按户销项、今日复查、加急进度、施工单位协调和次日安排'],
  ['工程整改进度汇报（集团版）','report','集团整改汇报、承接查验、户内及加急销项、楼栋和施工单位、五方通话与公区十三个专项'],
  ['承接查验及整改进度汇报','report','户内整改和复查、施工单位及楼栋占比、加急销户、公区设施设备、资料移交与下一步安排'],
  ['工程维改工作报告','report','总体概况、各批次整改进度汇报、需重点协调及督办事项'],
  ['工程查验报告 查验报告 检查报告 专项检查报告','report','范围与依据、现场情况、问题清单、处理建议'],
  ['技术处理意见书 设计优化建议书','report','现状与问题、技术依据、建议方案、待确认事项'],
  ['技术联系单 技术核定单 技术交底书 工程签证单','table','工程部位、图纸依据、事项说明、签认意见'],
  ['整改通知书','plain','现场情况、整改要求、整改时限、资料提交与复查',true],
  ['复查报告 验收报告','report','范围与依据、核验记录、遗留事项、待确认结论'],
  ['整改回复单','table','原问题、处理说明、证明材料、待复查事项'],
  ['调研报告 可行性研究报告 评估报告 事故调查报告','report','调查范围、事实和资料、分析判断、处理建议']
 ]);
 group('行政制度',[
  ['项目请示','plain','请示缘由与方案、费用和主要条件、费用来源与请示事项',true],
  ['管理制度 管理办法 实施细则 管理规定 工作指引','report','目的与范围、职责分工、实施程序、监督与修订'],
  ['岗位职责','report','岗位目标、工作职责、权限、交接要求'],
  ['考核办法 奖惩规定','report','适用范围、评价依据、实施程序、申诉和复核'],
  ['任命书','red','任命事项、岗位职责、履职时间'],
  ['申请书 立项申请 费用申请 签报','report','申请原因、具体事项、所需资源、申请意见',true],
  ['审批单 呈批件','table','申请部门、事由、拟办意见、审批栏']
 ]);
 group('计划与汇报',[
  ['工作计划 工作部署','report','目标与范围、重点任务、时间安排、保障措施'],
  ['实施方案 专项方案','report','背景与目标、组织分工、实施步骤、检查要求'],
  ['工作总结 工作报告 述职报告','report','工作完成情况、存在问题、下一步计划'],
  ['专题汇报 专题报告','report','事项背景、当前进度、主要问题、拟办建议'],
  ['情况说明','plain','事项起因、核实经过、当前情况、后续安排'],
  ['工作简报','report','本期重点、工作进展、后续安排']
 ]);
 group('会议管理',[
  ['会议纪要 会议记录','minutes','会议主题、讨论情况、决定事项、跟进要求'],
  ['会议通知','plain','会议主题、会议时间和地点、参会范围、准备事项'],
  [forms.interview.kind,'table',forms.interview.definition.guide],
  ['会议议程','brief','会议主题、时间安排、议题与发言人'],
  ['会议决议','brief','审议事项、表决情况、通过事项、执行要求']
 ]);
 group('员工考核',forms.assessment.definitions.map(def=>[def.kind,'table',def.guide]));
 group('法律及合同',[
  ['项目合同','report','年度清掏、化粪池、污水管、污水井、集水井清掏、零星服务采购合同、水泵采购及安装、零星工程维修合同'],
  ['合同 协议书','report','签约主体与标的、双方权利义务、履行安排、争议处理、签署'],
  ['承诺书','plain','承诺主体、承诺事项、期限、签署'],
  ['授权委托书','plain','委托人与受托人、权限范围、有效期、签署'],
  ['异议函 违约通知书 违约告知函','letter','依据、事实、具体意见、回复要求',true],
  ['声明 声明书','plain','声明主体、事项与范围、说明内容']
 ]);
 group(forms.resident.group,forms.resident.kinds.map(k=>[k,'report',forms.records.get(k).guide]));
 group('电梯安全管理',forms.elevator.map(name=>[name,'table',forms.records.get(name).guide]));
 group('工程管理表单',forms.engineering.map(def=>[def.kind,'table',def.guide]));
 group('标准化管理',[
  ...[forms.incident,forms.ticket].map(name=>[name,forms.records.get(name).id?'table':'report',forms.records.get(name).guide]),
  ['SOP 操作规程 作业指导书','report','适用范围、人员与准备、操作步骤、异常处理、记录要求'],
  ['应急预案','report','适用场景、组织职责、响应流程、恢复与复盘'],
  ['巡检标准 服务标准 技术标准','report','适用范围、检查项目、判定依据、记录与复核'],
  ['移交清单 移交确认书 签收单 交接记录 档案目录','table','交接双方、移交范围、明细、遗留问题、签收']
 ]);
 const pins=['工作联系函','会议纪要','会议通知','印发通知',forms.interview.kind,...forms.assessment.kinds,'人员分工','工作日报','对外通知','公告','温馨提示','整改通知书','项目请示','工程维改工作报告','户内整改日报','承接查验及整改进度汇报','工程整改进度汇报（集团版）','项目合同',forms.incident,forms.ticket,...forms.elevator,...forms.resident.kinds,...forms.engineering.map(def=>def.kind)];
 return {groups,items,layouts,standards,pins};
})();
if(typeof module!=='undefined')module.exports=documentCatalog;
