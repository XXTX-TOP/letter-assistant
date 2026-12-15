'use strict';

const {context,field,list,hash,PRESERVE} = require('./common');
const checkFields = require('./fields');
const checkBody = require('./body');
const checkAnnexes = require('./annexes');
const checkPages = require('./pages');

function compareExpected(c) {
  const expected = c.doc.expected;
  if (expected == null) return;
  for (const [key,value] of Object.entries(expected.fields || {})) {
    const current = c.get(key);
    const original = field(key,value);
    if (!original.seen || !current.seen)
      c.unknown('original.unread',current,'取得两版对应字段再比较',PRESERVE,'缺少一侧字段');
    else if (current.raw !== original.raw)
      c.difference('original.changed',current,original.raw,PRESERVE,'受保护字段与对照记录不同');
  }
  if (expected.body != null) {
    const before = list(expected.body,'expected.body'), after = list(c.doc.body,'body');
    if (after.length !== before.length)
      c.difference('original.bodyCount',field('body',String(after.length)),String(before.length),PRESERVE,'正文段落数量有变化');
    for (const [i,row] of after.entries()) {
      if (i>=before.length) break;
      const at = field('body['+i+']',row);
      const was = field('body['+i+']',before[i]);
      if (!at.seen || !was.seen)
        c.unknown('original.bodyUnknown',at,'重新读取正文后对照',PRESERVE,'段落缺少可核对的文字');
      else if (at.raw!==was.raw)
        c.difference('original.body',at,was.raw,PRESERVE,'正文内容或顺序变化');
    }
  }
  if (expected.annexes != null) {
    const before = list(expected.annexes,'expected.annexes');
    const after = list(c.doc.annexes?.listed,'annexes.listed');
    if (before.length !== after.length)
      c.difference('original.annexCount',field('annexes.listed',String(after.length)),String(before.length),PRESERVE,'原稿附件说明条目数变化');
    before.forEach((entry,i)=>{
      if (i >= after.length) return;
      const wanted = field('expected.annexes['+i+']',entry);
      const now = field('annexes.listed['+i+']',after[i]);
      if (wanted.raw !== now.raw)
        c.difference('original.annex',now,wanted.raw,PRESERVE,'原稿附件说明内容或顺序变化');
    });
  }
  if (expected.onlyDate !== true) return;
  const date = c.get('date');
  const old = field('oldDate',expected.oldDate);
  if (!old.seen || !field('date',expected.fields?.date).seen || !date.seen || old.raw === field('date',expected.fields?.date).raw)
    c.unknown('original.dateTarget',date,'提供原日期和不同的拟改日期',PRESERVE,'缺少明确的单独改期目标');
  const record = c.doc.comparison;
  // A changed date alone is not evidence that all other bytes/formatting survived.
  if (!record || !hash(c.doc.docxSHA256) || !hash(expected.sourceSHA256) ||
      record.beforeSHA256 !== expected.sourceSHA256 || record.afterSHA256 !== c.doc.docxSHA256 ||
      record.from !== old.raw || record.to !== date.raw || record.beforeSHA256===record.afterSHA256 ||
      record.checked !== 'document-xml-and-other-parts')
    c.unknown('original.package',date,'对照原件与重开稿的正文 XML、媒体、关系和其余部件',PRESERVE,'缺少同一对文件的完整差异记录');
  else if (record.onlyDate !== true)
    c.difference('original.extraChange',date,'保留原稿，复核额外改动',PRESERVE,'除落款日期外还有其他变化');
}

function inspect(doc,{pagination = true} = {}) {
  const c = context(doc);
  checkFields(c);
  checkBody(c);
  checkAnnexes(c);
  compareExpected(c);
  const evidence = pagination ? checkPages(c) : {source:'not-requested',count:null};
  const counts = {difference:0,manual:0,unverified:0};
  for (const item of c.issues) counts[item.level]++;
  const status = counts.difference ? 'differences' : counts.manual ? 'review' :
    counts.unverified ? 'incomplete' : 'no-findings';
  return {schema:'la01-preflight/1',profile:doc.profile,kind:doc.kind,readOnly:true,
    status,counts,evidence,issues:c.issues};
}

module.exports = {inspect};
