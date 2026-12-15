'use strict';
const escape=text=>String(text).replace(/[&<>"']/g,c=>({
 '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[c]);
const labels={passed:'通过',failed:'未通过',blocked:'待复核',unverified:'未验证'};

// A local file. No scripts, network requests, system paths or document values.
function html(data){
 const {run,status,checks,completed,total,reason,gates}=data;
 const pill=s=>'<span class="badge '+s+'">'+labels[s]+'</span>';
 const rows=checks.map(({title,result,detail},i)=>
  '<tr><td>'+String(i+1).padStart(2,'0')+'</td><th scope="row">'+escape(title)+
  '</th><td>'+pill(result)+'</td><td>'+escape(detail)+'</td></tr>').join('');
 const source=run.revision?run.revision.slice(0,12)+(run.dirty?'（有本地改动）':''):'未记录提交';
 const metrics=[['开始时间',new Date(run.startedAt).toLocaleString('zh-CN',{hour12:false})],
  ['本地版本',source],['本次用时',(run.durationMs/1000).toFixed(2)+' 秒，含准备时间'],
  ['验证环境',[run.platform,run.node,run.swift].filter(Boolean).join(' · ')]];
 return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'+
 '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
 '<meta name="viewport" content="width=device-width, initial-scale=1">'+
 '<title>个人资料同步验收 · 本机演练'+labels[status]+'</title><style>'+
 STYLE+'</style></head><body><main><header><p class="kicker">工作联系函助手　 /　 LA-05</p>'+
 '<h1>个人资料同步验收</h1><p class="sub">本机双端演练　·　合成联系函、四张附图和个人模板</p></header>'+
 '<section class="summary '+status+'"><div class="score"><strong>'+completed+'</strong> / '+total+
 '<span> 检查点通过</span></div><div><b>本机演练'+labels[status]+'</b><p>'+escape(reason)+'</p></div></section>'+
 '<p class="boundary"><b>本次范围</b>　两份隔离目录使用项目的同步与加密代码。授权状态、账号变化和文件到达顺序由测试程序模拟。没有登录 Apple 账户、打开应用或连接 iCloud。</p>'+
 '<h2>各步骤结果</h2><table><thead><tr><th>序号</th><th>使用场景</th><th>结果</th><th>观察到的情况</th></tr></thead><tbody>'+
 rows+'</tbody></table><section class="gates"><h2>两台 Mac 联机验收 <small>待验证</small></h2><ol>'+
 gates.map(s=>'<li>'+escape(s)+'</li>').join('')+'</ol></section>'+
 '<footer><dl>'+metrics.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+escape(v)+'</dd></div>').join('')+
 '</dl><p>仅供研发验收。此结果不代表商店签名版、正式应用或真实云端同步已通过。</p></footer></main></body></html>\n';
}

const STYLE=[
 '*{box-sizing:border-box}body{margin:0;color:#1c2b38;background:#f4f6f8;font:15px/1.66 system-ui,"PingFang SC",sans-serif}',
 'main{max-width:1000px;margin:24px auto;background:white;padding:36px 48px;border-top:4px solid #203a51}',
 'h1,h2,p,ol,dl,dd{margin:0}h1{font-size:32px;line-height:1.35;margin:4px 0}h2{font-size:19px;margin:28px 0 10px}',
 '.kicker,.sub,.boundary,footer,thead{color:#506175}.kicker{font-weight:600;font-size:13px;letter-spacing:.08em}',
 '.passed{--ink:#115b43;--bg:#e5f5ed}.failed{--ink:#932b2b;--bg:#fff0ec}.blocked,small{--ink:#775011;--bg:#fff6db}',
 '.unverified{--ink:#465669;--bg:#edf1f4}.summary{display:flex;gap:28px;align-items:center;background:var(--bg);color:var(--ink);padding:18px 24px;margin:24px 0 14px;border-left:4px solid}',
 '.summary b{font-size:18px}.score{white-space:nowrap;font-size:19px;font-variant-numeric:tabular-nums}.score strong{font-size:38px;line-height:1.1}.score span{display:block;font-size:13px}',
 'table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;border-bottom:1px solid #dee5eb;padding:11px 10px;vertical-align:top}',
 'thead{background:#f3f6f8;font-size:13px;white-space:nowrap}tbody th{width:28%}tbody td:first-child{color:#536879}tbody td:nth-child(3){width:82px}',
 '.badge,small{color:var(--ink);background:var(--bg);display:inline-block;white-space:nowrap;padding:1px 9px;border-radius:5px;font-size:13px;font-weight:600}',
 'small{vertical-align:middle;margin-left:6px}ol{padding-left:22px}li+li{margin-top:6px}',
 'footer{margin-top:28px;padding-top:16px;border-top:1px solid #cbd6e1;font-size:13px;overflow-wrap:anywhere}',
 'dl{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px}dt{font-weight:600}dd{font-variant-numeric:tabular-nums}',
 '@media screen and (max-width:720px){main{margin:0;padding:24px 18px}h1{font-size:26px}.summary{align-items:flex-start;gap:10px;flex-direction:column}.score span{display:inline}',
 'thead{position:absolute;clip-path:inset(100%)}tr{display:grid;grid-template-columns:auto 1fr auto;gap:6px;padding:12px 0;border-bottom:1px solid #dee5eb}',
 'td,th,tbody th,tbody td:nth-child(3){width:auto;padding:0;border:0}tbody td:last-child{grid-column:1/-1}dl{grid-template-columns:1fr}}',
 '@page{size:A4;margin:12mm}@media print{body,main{background:white;margin:0;padding:0;font-size:10pt}tr,li,.gates,footer{break-inside:avoid}td,th{padding:4px 6px;font-size:9pt}',
 'h1{font-size:20pt}h2{margin-top:12px;font-size:12pt}.summary{padding:8px;margin:10px 0}.score strong{font-size:22pt}footer{font-size:8pt;margin-top:10px;padding-top:6px}dl{gap:0;margin:0}}'
].join('');
module.exports={html};
