'use strict';
const {cases,review} = require('./cases');

const $ = id=>document.getElementById(id);
const labels = {difference:'差异',manual:'人工确认',unverified:'待核'};
const fields = {number:'文号',issueDate:'发文时间',date:'落款日期',recipient:'主送',
  title:'标题',issuer:'发文单位',closing:'结语',signers:'签发人',footer:'页脚',body:'正文',
  'annexes.listed':'附件说明','annexes.actual':'实附目录',photos:'附图','evidence.labels':'页码',
  evidence:'分页记录','evidence.signature':'落款页段','evidence.seals':'章位'};
const node=(name,text,cls)=>{
  const element = document.createElement(name);
  element.textContent=text;
  if (cls) element.className=cls;
  return element;
};
function pair(parent,label,value) {
  parent.append(node('dt',label),node('dd',value===''?'（空白）':value));
}
function position(loc) {
  const key = loc.field.split('[')[0];
  const n = /\[(\d+)\]/u.exec(loc.field);
  const where = [fields[key]||key];
  if (loc.page) where.push('第 '+loc.page+' 页');
  if (loc.paragraph) where.push('第 '+loc.paragraph+' 段');
  if (loc.line) where.push('第 '+loc.line+' 行');
  if (n && !loc.paragraph && !loc.page) where.push('第 '+(Number(n[1])+1)+' 项');
  return where.join(' · ');
}
function renderItem(issue) {
  const article = node('article','');
  const head = node('div','','rowtitle');
  head.append(node('strong',labels[issue.level],issue.level),
    node('span',position(issue.location)),node('code',issue.code));
  const detail = node('dl','');
  pair(detail,'现值',issue.current);
  pair(detail,'建议',issue.suggested);
  pair(detail,'依据',issue.basis);
  article.append(head,node('p',issue.message,'msg'),detail);
  return article;
}
function evidenceText({beforeCount,count,source,version}) {
  if (source==='unknown') return '没有可用于本稿的渲染记录';
  if (source==='not-requested') return '本次仅检查字段';
  const platform={'word-pdf':'Word for Mac 留存 PDF','wps-pdf':'WPS 留存 PDF',
    simulated:'模拟页段',preview:'应用网页预览'}[source];
  return [platform,version,(beforeCount ? beforeCount+' → ' : '')+count+' 页'].filter(Boolean).join(' · ');
}
function reference(dom,href,label) {
  dom.hidden=!href;
  dom.removeAttribute('href');
  if (href) {dom.href=href;dom.textContent=label;}
}
function summary(doc,result) {
  const lines = node('dl','');
  const read = v=>typeof v==='string'?v:v?.text;
  const f=doc.fields;
  for (const key of ['number','recipient','issueDate','date']) {
    if (f[key]) pair(lines,key==='date' && doc.profile==='official'?'成文日期':fields[key],
      key==='date' && doc.expected?.oldDate?doc.expected.oldDate+' → '+read(f.date):read(f[key]));
  }
  if (doc.issuers) pair(lines,'签发记录',doc.issuers.map(d=>d.name+' '+d.signedAt).join('，'));
  if (doc.photos?.length) {
    const positions=doc.evidence?.photos;
    pair(lines,'图序与图注',doc.photos.map((p,i)=>(positions ? '第 '+positions[i].image+' 页  ' : '')+
      p.caption+'  ·  '+p.sha256.slice(0,10)).join('\n'));
  }
  if (doc.comparison?.onlyDate) pair(lines,'部件对照','主文档仅落款日期改变，其余 '+doc.comparison.unchangedParts+' 个部件一致。');
  if (doc.evidence?.signature && result.evidence.count) {
    const range = doc.evidence.signature;
    pair(lines,'落款页段',range.from===range.to?'第 '+range.from+' 页':'第 '+range.from+' 至 '+range.to+' 页');
  }
  $('record').replaceChildren(node('p',evidenceText(result.evidence),'msg'),lines);
}
let selected='request', variant=false;
const tabs = new Map();
function show() {
  const {doc,result}=review(selected,variant);
  const meta=cases[selected];
  const title=doc.profile==='official'?'国标参照':'公司函模板';
  $('meta').textContent=title+'   /   '+(variant?'模拟对照':meta.source)+'   /   只读';
  $('title').textContent=meta.title;
  $('summary').textContent=variant?meta.hint:meta.note;
  $('toggle').textContent=variant?'还原样例':meta.action;
  $('toggle').setAttribute('aria-pressed',String(variant));
  for (const [key,button] of tabs) button.setAttribute('aria-pressed',String(key===selected));
  reference($('file'),!variant && meta.href,meta.before?'改后 PDF':meta.href?.endsWith('pdf')?'预览 PDF':'导出样稿');
  reference($('before'),!variant && meta.before,'改前 PDF');
  summary(doc,result);
  $('stats').replaceChildren();
  const list=[];
  for (const [level,label] of Object.entries(labels)) {
    const count=node('span','',level);
    count.append(node('strong',String(result.counts[level])),label);
    $('stats').append(count);
    list.push(...result.issues.filter(x=>x.level===level).map(renderItem));
  }
  if (!list.length) list.push(node('article','所核项目未发现差异。'));
  $('issues').replaceChildren(...list);
  $('json').textContent=JSON.stringify(result,null,2);
}
for (const [index,key] of Object.keys(cases).entries()) {
  const item=node('button','');
  item.dataset.case=key;
  item.append(node('span',String(index+1).padStart(2,'0')),cases[key].name);
  item.addEventListener('click',()=>{selected=key;variant=false;show();});
  tabs.set(key,item);
  $('cases').append(item);
}
$('toggle').addEventListener('click',()=>{variant=!variant;show();});
show();
