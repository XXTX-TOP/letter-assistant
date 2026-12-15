'use strict';

const recordings = require('./recordings.json');
const {inspect} = require('./index');
const example = require('./examples');

// The CLI, private reviewer and hosted runner invoke the same scenarios.
// Variants have no access to the original file. Never reuse a real page map
// or complete-package comparison after an in-memory field edit.
const cases = {
  request:{
    name:'普通请示', title:'从导出的请示查缺项', source:'DOCX 结构',
    note:'模型没有提供签发人栏。重开这份 12 段样稿后确认未见该栏，两个附件序号也值得复核。',
    href:'request/letter.docx',
    action:'看独立规则参考稿', hint:'模拟补全签发人、附件说明和随附目录，仅演示字段规则。',
    change:()=>example.request()
  },
  joint:{
    name:'联合上行',title:'主办机关与最后签发日',source:'模拟字段',
    note:'两个发文机关，主送一个上级机关。最晚签发日期由两份记录确定，与名单最后一项无关。',
    build:example.joint,action:'试错用文号和日期',hint:'切换为协办机关代字，把签发人顺序颠倒，成文日期改为较早日期，并增加一个主送。',
    change:d=>{
      d.fields.number.text='示协请〔2026〕7号';
      d.fields.date.text='2026年2月6日';
      d.fields.recipient.text='示例主管局、另一示例局：';
      d.signers.reverse();
    }
  },
  seal:{
    name:'盖章跨页',title:'署名、章位与日期同页检查',source:'模拟页段',
    note:'署名和章位在第 1 页，日期在第 2 页。只提供模拟坐标，没有真实印章、签署记录或宿主复排。',
    build:example.seal,action:'试算合到一页',hint:'合到一页后仍应人工核对覆盖范围与章位。此处没有生成或移动印章。',
    change:d=>{d.evidence.signature.to=1;d.evidence.count=1;d.evidence.labels.pop();}
  },
  long:{
    name:'公区四图长函',title:'三页长函的图序与图注',source:'应用预览',
    note:'首图另有公司标志，不计入四幅附图。第 2 页为入口和中庭，第 3 页为连廊和出口。未提供另发的附件清单。',
    href:'reference/long/long-preview.pdf',action:'试交换两图并改图注',
    hint:'只交换前两幅图的内容摘要，再更改第 3 幅的图注。模拟输入不沿用原预览的页码。',
    change:d=>{const [a,b,c]=d.photos;[a.sha256,b.sha256]=[b.sha256,a.sha256];c.caption='图 3  错误图注';}
  },
  date:{
    name:'只改日期',title:'四图函改期前后对照',source:'Word 留存 PDF',
    note:'原稿落款从 12 月 15 日改到 16 日。11 月文号、12 月 2 日发文时间、其他正文及图片均单独保护。未在 Word 内挂载加载项。',
    href:'reference/word-pdf/four-edited.pdf',before:'reference/word-pdf/four-original.pdf',
    action:'试误改文号和主题',hint:'同时改动文号和主题，原有完整包比对记录随即失效。',
    change:d=>{d.fields.number.text='LAB-2026-12-008';d.fields.title.text='主题：另一项复核';}
  },
  notice:{
    name:'两页通知',title:'检查落单标题和页码',source:'应用预览',
    note:'第 11 段设有与下段同页属性，预览中后文却从下一页开始。页脚定义和逐页显示分别核对。',
    href:'reference/notice/notice-preview.pdf',action:'试用不匹配的页证',
    hint:'模拟一份来源文件摘要不匹配的记录。只保留结构检查，不用旧页数判断新版式。',
    change:d=>{d.evidence.docxSHA256='0'.repeat(64);}
  },
  one:{
    name:'一页普通函',title:'单页改期与手动换行',source:'Word 留存 PDF',
    note:'只改落款日期，核对正文、标志、文号及完整部件。保存的 Word 复排记录显示改前、改后各 1 页。',
    href:'reference/word-pdf/one-edited.pdf',before:'reference/word-pdf/one-original.pdf',
    action:'试在字段中换行',hint:'在文号和日期内分别插入手动换行，不能把断开的两段静默拼回原值。',
    change:d=>{d.fields.number.text='LAB-2026-\n11-007';d.fields.date.text='2026年12月\n16日';}
  },
  report:{
    name:'报告与请示',title:'只提醒，保留原文',source:'模拟字段',
    note:'报告里出现了请批措辞。需要人判断行文意图，程序不会代替签发人作决定。',
    build:example.report,action:'试一文多项请示',hint:'两处申请内容可能需要分开行文。属于同一事项的细分步骤时也可以保留。',
    change:()=>{const d=example.request();d.body[1].text='申请补印图册。';d.body[3].text='另请批准更换档案柜。';return d;}
  }
};

function review(name, variant = false) {
  if (!Object.prototype.hasOwnProperty.call(cases,name)) throw Error('请选择列出的合成场景');
  const current = cases[name];
  let doc = current.build ? current.build() : JSON.parse(JSON.stringify(recordings[name]));
  if (variant) {
    doc = current.change(doc) ?? doc;
    if (name !== 'seal' && name !== 'notice') {
      delete doc.evidence;
      delete doc.docxSHA256;
      delete doc.comparison;
    }
  }
  const pagination = name==='seal' || name==='notice' || (!current.build && !variant);
  const result = inspect(doc,{pagination});
  return {name,variant,doc,result};
}

module.exports = {cases,review};
