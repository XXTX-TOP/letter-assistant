'use strict';
const {GB,LAW,LETTER,field,list,absent} = require('./common');

const cn = '零一二三四五六七八九';
function chinese(n) {
  if (n < 10) return cn[n];
  if (n > 99) return String(n);
  return (n < 20 ? '' : cn[Math.floor(n/10)]) + '十' + (n%10 ? cn[n%10] : '');
}
const numbers = new Map(Array.from({length:99},(_,i)=>[chinese(i+1),i+1]));
const markers = [null,n=>chinese(n)+'、',n=>'（'+chinese(n)+'）',n=>n+'.',n=>'（'+n+'）'];

function heading(s) {
  // Do not interpret "1.5米", "2026.12.16" or a table cell as a numbered heading.
  const m = /^(?:([一二三四五六七八九十]{1,3})[、.．]|[（(]([一二三四五六七八九十]{1,3})[）)]|(\d{1,3})[.．、](?!\d)|[（(](\d{1,3})[）)])(?=\s*\S)/u.exec(s);
  if (!m) return;
  const level = m.findIndex((part,i)=>i>0 && part != null);
  const n = level < 3 ? numbers.get(m[level]) : Number(m[level]);
  if (n != null) return {level,n,marker:m[0]};
}

function checkLevel(c, row, sequence, prior, declared) {
  const h = heading(row.value);
  if (!h) return prior;
  const {level,n,marker} = h;
  const basis = c.official ? GB+'7.3.3（常用结构序号）' : LETTER+' · 同级条目连续性复核';
  if (c.official && markers[level](n) !== marker)
    c.manual('heading.marker',row,markers[level](n),basis,'常用层次标记不同，请核实是否采用特殊体例',marker);
  if (declared && declared !== level && markers[declared])
    c.manual('heading.level',row,markers[declared](n),basis,'段落指定级别与编号不一致',marker);
  else if (c.official && level > prior+1)
    c.manual('heading.jump',row,'核实上级标题或简化后的编号顺序',basis,'序号层级可能跳级',marker);
  const last = sequence[level];
  if (last != null && n !== last+1)
    c.manual('heading.sequence',row,markers[level](last+1),basis,'同级序号重复或不连续',marker);
  else if (n === 0)
    c.manual('heading.zero',row,markers[level](1),basis,'核实编号起点',marker);
  sequence.length = level+1;
  sequence[level] = n;
  return level;
}

// These are review prompts only. A request and its supporting explanation
// may be the same matter. Never infer an approval, violation or final wording.
function cues(s, report) {
  const visible = s.replace(/“[^”]*”|「[^」]*」|《[^》]*》|"[^"]*"/gu,'');
  const parts = visible.split(/[。！？；;\n]/u);
  const found = [];
  for (const p of parts) {
    if (report) {
      // Scope negation to this cue: "无需补印，请批准调整目录" still needs review.
      const expression = /(?:提请|恳请|报请|申请|请求|请|望)(?:[^，,、：]{0,14}?)(?:批准|审批|批复|审定|核准|同意|批示|审议决定)|妥否[，,]?(?:请)?批示/gu;
      for (const match of p.matchAll(expression)) {
        const prefix = p.slice(Math.max(0,match.index-15),match.index);
        const tail = p.slice(match.index+match[0].length);
        if (/(?:不|无需|无须|未|严禁|禁止|避免|曾|已)(?:再|得|涉及|应|需|可|用|予|经|曾|另行|重复|在.{0,6}中){0,3}$/u.test(prefix)) continue;
        if (/(?:原文|示例|例如|引用|上次请示|已于|已按)/u.test(prefix)) continue;
        if (/^(?:流程|制度|权限|手续|材料|记录|表格?|情况|意见|文件|结果|文号|依据|单)/u.test(tail)) continue;
        found.push(p);
        break;
      }
    } else {
      if (/^(?:妥否|以上请示|当否|特此请示)/u.test(p.trim())) continue;
      const requests = p.split(/[，,、](?=(?:另|并|同时|还)?(?:申请|请|提请|报请|恳请))/u);
      for (const r of requests) {
        if (/^(?:[一二三四五六七八九十\d（）().、．\s]+)?(?:另|并|同时|还|拟|现|特|现特)?(?:申请|请|提请|报请|恳请)(?:予以|批准|同意|审定|核准|审批)?[^。，；]{2,}/u.test(r.trim()) &&
            !/^(?:请|恳请)(?:予以)?(?:批示|批准|审定|审批|批复|支持|审阅|同意|转报|审议)$/u.test(r.trim()))
          found.push(r);
      }
    }
  }
  return found;
}

module.exports = function checkBody(c) {
  const {doc} = c;
  const scope = c.official ? GB+'7.3.3' : LETTER;
  const body = list(doc.body,'body');
  const sequence = [], matters = new Map();
  const semantic = c.official && ['请示','报告'].includes(doc.kind);
  const basis = LAW+'第十五条（四）';
  let level = 0, count = 0;
  const closing = c.get('closing');
  const includeClosing = semantic && !absent(closing.value) &&
    field('lastBody',body.at(-1)).value !== closing.value;
  for (let i=0; i<body.length+Number(includeClosing); i++) {
    const item = body[i];
    if (['table','caption','signature','quote','annex','header','footer'].includes(item?.role)) continue;
    const row = i===body.length ? closing : field('body['+i+']',item);
    if (absent(row.value)) continue;
    if (i<body.length) {
      count++;
      if (item?.restart === true) { sequence.length = 0; level = 0; }
      if (item?.role !== 'prose') level = checkLevel(c,row,sequence,level,item?.level);
    }
    if (!semantic) continue;
    const hits = cues(row.value,doc.kind === '报告');
    if (doc.kind === '报告' && hits.length)
      c.manual('report.approval',row,'确认是否在请求审批，必要时另行请示',basis,'报告中存在请批用语，请人工判断',hits[0]);
    if (doc.kind === '请示')
      for (const hit of hits) matters.set(hit.replace(/^[一二三四五六七八九十\d（）().、．\s]+/u,''),row);
  }
  if (!count) c.required(field('body',doc.body == null ? undefined : ''),'正文',scope,'body');
  if (matters.size > 1)
    for (const row of new Set(matters.values()))
      c.manual('request.multiple',row,'确认是否属于同一事项的分项，如属独立事项再考虑分文',basis,'发现多处请求，需人工核对一文一事');
};
