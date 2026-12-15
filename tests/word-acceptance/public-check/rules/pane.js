'use strict';
// The existing Word pane already exports letter-layout/v1. Consume that payload
// without a Word handle, a write permission, or an assumption about the host.
const {inspect} = require('./index');
const {hash,integer} = require('./common');
const scope = 'letter-layout/v1 正文页段与同稿对照';
const lines = text=>text.replace(/\r\n?|[\v\u2028\u2029]/gu,'\n').replace(/\u0007+$/u,'');
const range = (values,count)=>Array.isArray(values) && values.length>0 &&
  values.every((v,i)=>integer(v) && v<=count && (i===0 || v===values[i-1]+1));

function pageTextMatches(report,block,positions,state) {
  if (!report.includesText) return true; // Preserve the redaction boundary.
  const pages=positions.map(n=>report.pages[n-1]);
  if (![...block,...pages].every(r=>typeof r.text==='string' && r.length===r.text.length)) return false;
  // Word stores signature lines as VT/CR/LF. Keep a line boundary inside a
  // number or date significant even when the host's compacted label matches.
  const normalize=s=>lines(s).replace(/[ \u00a0\u3000\t\u200b\ufeff]/gu,'')
    .replace(/\n+/gu,'\n').trim();
  const label=normalize(block.map(p=>p.text).join('\n'));
  const parts=pages.map(p=>normalize(p.text));
  const whole=parts.join('\n');
  const i=whole.indexOf(label);
  if (!label || i<0 || whole.indexOf(label,i+1)>=0) return false;
  // A shorter issuer may be the suffix of another issuer. Match complete
  // lines, and never credit unrelated pages on either end of a reported span.
  const end=i+label.length;
  if ((i>0 && whole[i-1]!=='\n') || (end<whole.length && whole[end]!=='\n')) return false;
  if (state==='split') return parts.every(Boolean) && i<parts[0].length &&
    end>whole.length-parts.at(-1).length;
  const isolated=positions[0]>1 && whole===label;
  return (state==='isolated')===isolated;
}

function inspectPane(report,options={}) {
  if (report?.format!=='letter-layout/v1' || report.source!=='Office.js' ||
      report.engine!=='Microsoft Word' || report.scope!=='body' ||
      !Array.isArray(report.paragraphs) || !Array.isArray(report.pages) ||
      !Array.isArray(report.signatures) || typeof report.includesText!=='boolean')
    throw Error('需要任务窗格导出的正文结构记录');
  const paragraphs=report.paragraphs;
  const issues=[];
  const result={schema:'la01-pane-check/1',readOnly:true,source:options.simulated===true?'simulated':'saved-report',
    hostVerified:false,fields:'unverified',media:'unverified',footer:'unverified',
    pageCount:null,signature:'unverified',reportedSignature:null,signatureBasis:'unverified',issues};
  const add=(level,code,field,current,suggested,message,paragraph)=>{
    issues.push({level,code,location:{field,...(paragraph?{paragraph}:{})},current,suggested,basis:scope,message});
  };
  const ordered = paragraphs.length>0 && paragraphs.length<=12000 &&
    paragraphs.every((p,i)=>p?.index===i && Array.isArray(p.pages));
  const count=report.pageCount;
  const physical=ordered && report.pagination==='physical-pages' && report.available?.pages===true &&
    integer(count) && count<=1500 && count===report.pages.length &&
    report.pages.every((p,i)=>p?.number===i+1) &&
    paragraphs.every(p=>range(p.pages,count) || (!p.pages.length && p.role==='empty'));
  if (physical) {
    result.pageCount=count;
    const s=report.signatures.length===1 ? report.signatures[0] : null;
    if (s && integer(s.first) && integer(s.last) && s.first<=s.last && s.last<=paragraphs.length) {
      const block=paragraphs.slice(s.first-1,s.last);
      const resolved=[...new Set(block.flatMap(p=>p.pages))];
      if (range(s.pages,count) && s.pages.join()===resolved.join() &&
          block.some(p=>p.role==='signature') && pageTextMatches(report,block,resolved,s.state) &&
          ((s.state==='together' && resolved.length===1) ||
           (s.state==='isolated' && resolved.length===1 && resolved[0]>1) ||
           (s.state==='split' && resolved.length>1))) {
        result.reportedSignature=s.state;
        if (report.includesText) result.signature=s.state;
        result.signatureBasis=report.includesText?'page-text':'reported-only';
        const where='第 '+resolved.join('、')+' 页';
        if (s.state==='split') add(report.includesText?'difference':'manual','pane.split','signature',where,
          '核对署名与日期的同页关系','采集记录显示落款跨页',s.first);
        if (s.state==='isolated') add('manual','pane.isolated','signature',where,
          '复核前页末段及本页图片','记录显示该页可能仅有落款',s.first);
      }
    }
    if (result.signatureBasis==='unverified')
      add('unverified','pane.signature','signature','缺失、重叠或不确定','逐段对照同次采集的落款与各页文字',
        '不能按页数推定落款同页');
  } else add('unverified','pane.pagination','pages','未核实','核对物理页集合和段落页段',
    '没有有效的分页记录，未推算页数');
  if (!report.includesText) {
    // Deliberately do not read document text, user labels, warnings or reference
    // data on this path. The report may have been redacted for a reason.
    add('unverified','pane.redacted','fields','结构记录未含正文','保留结构检查，文字字段待核',
      '文号、日期、主送、正文和附件说明不可核对');
    return result;
  }
  const {snapshot,input} = options.reference || {};
  if (!ordered || snapshot?.schema!=='la01-main-story/1' || !hash(snapshot.sha256) ||
      snapshot.sha256!==input?.docxSHA256 || !Array.isArray(snapshot.paragraphs) ||
      snapshot.paragraphs.length!==paragraphs.length) {
    add('unverified','pane.unbound','fields','未关联同版原件','核对原始 DOCX 摘要与段落数量',
      '未拼接不同来源的字段');
    return result;
  }
  const index=paragraphs.findIndex((p,i)=>{
    const ref=snapshot.paragraphs[i];
    return ref?.index!==i+1 || typeof ref.text!=='string' || typeof p.text!=='string' ||
      p.length!==p.text.length || lines(p.text)!==lines(ref.text);
  });
  if (index!==-1) {
    add('unverified','pane.storyMismatch','body','段落文字或顺序不同','读取同版文稿后重比',
      '已停止借用原稿字段，未回显不同文档的文字',index+1);
    return result;
  }
  // Only the readable text matched. A same-text DOCX may still have different
  // pictures, XML, footers, signing history, attachments and physical pages.
  const {profile,kind,fields,body,singleRow,annexes,numberOptional,recipientOptional}=input;
  const local = inspect({profile,kind,fields,body,singleRow,numberOptional,recipientOptional,
    annexes:{listed:annexes?.listed}},{pagination:false});
  result.fields='matching-text';
  result.issues.push(...local.issues);
  add('unverified','pane.noPackage','parts','仅已核对正文文字','另核两版 DOCX 的媒体、页脚、关系和原件差异',
    '窗格结构记录不证明图片、页脚或其他部件相同');
  return result;
}

module.exports={inspectPane};
