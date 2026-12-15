'use strict';

// A checkpoint is earned by the paired test, never by a human-readable log
// message, the presence of a file or a zero exit status in isolation.
const checks=[
 ['join','乙端等待原资料库','乙端缺少库标记时等待。收到标记才加入，拒绝错库、台账通道和跨端凭证。'],
 ['offline','传图中途断网','首块密文已写入。模拟断线后临时块清除，完整原稿留在甲端待传。'],
 ['disk','写到一半失败后重试','第一块密文为 393,244 字节。第二块触发系统写入错误 EFBIG。乙端没有半份稿，甲端重试只提交一版。'],
 ['manifest','版本清单暂时不见','临时移走清单，甲端原稿仍可读。清单回来后没有多出一份草稿。'],
 ['delayed','图片晚于模板到达','先到两份清单，再到正文和三张图。乙端可先使用模板，缺图的草稿继续等待。'],
 ['corrupt','拦下损坏的图片','改动一张合成图的一个密文字节。乙端发现校验失败，保留正常的模板。'],
 ['repair','补齐图片后接着改','放回完整密文后，正文、四张原图、各自的图注和图片组编号逐一匹配。'],
 ['reauthorize','撤销权限后保护待传稿','撤权后甲端仍可保存，传输和重试停止。错库和旧授权都被拒绝，重新授权原库后只补传一次。'],
 ['diverge','两端离线修改同一份稿','甲乙各改正文，乙还调换了附图顺序。交换文件后两端都能打开两个版本，不自动覆盖。'],
 ['resolve','确认取舍后仍能找回旧稿','过期的选择被拒绝。确认采用乙稿后，两端显示同一版，仍能从历史找回甲稿。'],
 ['account','模拟退出账号','收到账号失效信号后，旧连接停用，电脑上的合成稿仍可读取。'],
 ['reopen','从空白记录重新打开','乙端使用空白本地记录，从 5 份加密清单和 8 个内容文件重建。模板、四图和图注一致，重复刷新不再导入。'],
 ['selection','四图只选三张','未确认时不提交。确认后未选原图和摘要未写入同步内容。反复保存仍显示缺 1 张，本机原稿保留 4 张。'],
 ['parent','新版本比原清单先到','乙端遇到缺少上版清单的新稿时继续等待。补到上版后按顺序导入两版，当前正文仍是新稿。'],
 ['omissions','再少选一张后重开','乙端再去掉一张，重复保存并传回甲端。两端均提示缺 2 张，电脑里已有的图片也不会被擅自补回。'],
 ['lateReply','下载途中继续修改','乙端一边下载一边改稿。旧内容到达后，草稿和模板均保留双方版本，确认选择后两端一致。'],
 ['isolate','切换资料库','同一份本地记录按库隔离。另一库读不到原稿、模板或照片，也不能借用原来的保存凭据。'],
 ['revokedReply','撤权后才收到下载结果','乙端收到数据、尚未入库时撤销权限，过期结果未写入，原有稿件和模板保持不变。'],
 ['revokedQueue','排队写入时撤权','模板已经校验完，等待写入时撤权。断开后重新检查，本地新增记录为 0，原有版本没有变化。'],
 ['migrate','换到空白记录继续编辑','重新授权后只从密文恢复。新正文、两张选图、顺序、图注和早前版本齐全，同名模板分别保留。'],
 ['complete','主动补齐原图','未确认时补图被拦下。明确选择四张原图后，甲端缺图数归零，原来缺两张的历史版本仍可查。'],
 ['transactions','撤权时保护本机存储','5 项模拟验证覆盖打开数据库、排队写入、附件转换、正常离线保存和迟到回执。真实应用中的数据库仍待验证。']
].map(([id,title,detail])=>({id,title,detail}));

const gates=[
 '接入商店版独立的个人目录授权和编辑器入口。在签名沙盒验证撤权、过期书签、重启、账号切换以及台账隔离。',
 '准备两台测试 Mac、同一测试 Apple 账户和专用私人 iCloud Drive 目录。甲端建库，乙端只连接已有库。',
 '用合成稿核对实际上传、乙端下载和应用重启后的恢复。逐一核对原图、图注、个人模板及未勾选图片的边界。',
 '两机断网分别修改，恢复网络后检查冲突双保留和选版。再验证仅云端的附图、下载中断、权限失效和重新授权。'
];

const counts=['tests','pass','fail','cancelled','skipped','todo'];
function evaluate(result){
 const output=String(result.stdout||'');
 const lines=output.trim().split(/\r?\n/);
 const prefix='# LA05 PASS ';
 const markers=lines.filter(s=>s.startsWith(prefix)).map(s=>s.slice(prefix.length));
 let completed=0;
 while(completed<checks.length&&markers[completed]===checks[completed].id)completed++;
 const count=name=>{
  const matches=lines.filter(s=>s.startsWith('# '+name+' '));
  const value=matches.length===1?matches[0].slice(name.length+3):'';
  return /^\d+$/.test(value)?Number(value):NaN;
 };
 const [tests,pass,fail,cancelled,skip,todo]=counts.map(count);
 const summary=tests===1&&cancelled===0&&skip===0&&todo===0&&lines.includes('1..1')&&
  lines.filter(s=>/^(?:not )?ok \d+ /.test(s)).length===1;
 const exact=completed===markers.length;
 const block=reason=>({status:'blocked',reason,completed:0});
 if(result.error||result.signal||!Number.isInteger(result.status))
  return block('测试被中断或超时，未完成的步骤需重新运行。');
 if(!completed&&lines.some(s=>/^# mount NSCocoaErrorDomain 512$/.test(s)))
  return block('macOS 未能协调创建临时测试库。请在允许本机文件协调的独立命令行环境复跑。');
 if(!summary||!exact)return block('测试被跳过、取消或回执顺序不完整，不能判定通过。');
 if(result.status!==0&&fail===1&&pass===0&&lines.some(s=>/^not ok 1 /.test(s))){
  const step=checks[completed];
  return {status:'failed',completed,reason:step?
   '未通过“'+step.title+'”。请核对该环节后复跑，后续步骤尚未验证。':
   '各检查点已执行，但测试收尾失败。请检查临时库清理和子进程退出情况。'};
 }
 if(result.status!==0||fail!==0||pass!==1||completed!==checks.length||
  !lines.some(s=>/^ok 1 /.test(s))||lines.some(s=>/^not ok /.test(s)))
  return block('进程状态与检查点回执不一致，结果待复核。');
 return {status:'passed',reason:'真实双 Mac 和 iCloud 传输仍待验证。',completed};
}

function report(meta,outcome){
 const {status,reason,completed}=outcome;
 return {schema:'la05-acceptance/v1',mode:'local-synthetic',realICloudTested:false,
  realTwoMacTested:false,storeAppTested:false,authorization:'mock',status,reason,completed,
  total:checks.length,run:meta,
  checks:checks.map(({id,title,detail},i)=>{
   const result=i<completed?'passed':i===completed&&status==='failed'?'failed':'unverified';
   return {id,title,result,detail:result==='passed'?detail:
    result==='failed'?'本次未取得符合要求的结果。':'本次未完成验证。'};
  }),gates};
}
module.exports={checks,evaluate,report};
