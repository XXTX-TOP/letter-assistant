'use strict';

// Read-only adapter for the existing {d,m} returned by src/engine.cjs.prepare.
// Use formatted output, not the raw date widget or unsuffixed attachment names.
// Model indices are not Word paragraph numbers. Locations stay field-based.
function fromPrepared({d,m}, metadata = {}) {
  if (!d || !m) throw new TypeError('需要原排版引擎的 {d,m}');
  let doc;
  if (m.project) {
    if (d.standard !== 'official' || !Array.isArray(m.items) || m.record)
      throw new TypeError('当前公文适配仅支持选择国标参照的普通正文');
    const all = name=>m.items.filter(item=>item.field===name && item.type==='p');
    const one = name=>all(name)[0]?.text ?? '';
    const sign = one('issuer').split('\n');
    const date = d.showDate ? sign.pop() : '';
    doc = {
      profile:'official',kind:d.kind,
      fields:{number:one('number'),recipient:one('to'),date,title:one('title'),
        issuer:sign.join('\n'),closing:one('closing')},
      body:all('body').map(block=>({text:block.text,role:block.role})),
      annexes:{listed:all('attachments').map(item=>item.text)},
      footerPolicy:d.pageStyle==='dash' && d.layout!=='letter'?'standard':'custom'
    };
  } else {
    if (!Array.isArray(m.sign) || !Array.isArray(m.rows) || !Array.isArray(m.body))
      throw new TypeError('仅接受标准公司工作联系函模型');
    doc = {
      profile:'company',kind:'工作联系函',singleRow:!m.two,
      fields:{number:m.no,issueDate:m.stamp,date:m.sign.at(-1),issuer:m.sign.slice(0,-1).join('\n'),
        recipient:m.rows.find(row=>row[0]==='收文部门')?.[1] ?? '',greeting:m.greeting,
        title:m.subject,closing:m.closing},
      body:m.body.slice(),annexes:{listed:m.attachments.slice()}
    };
  }
  // Normalize() fills company defaults before prepare() returns. Only report an
  // inherited department if the caller supplied the original unnormalized draft.
  const source = metadata.source;
  if (doc.profile==='official' && source?.standard==='official' && source.kind===d.kind &&
      source.issuer?.trim() && source.issuer===d.issuer &&
      !Object.prototype.hasOwnProperty.call(source,'dept') && d.dept?.trim() &&
      doc.fields.issuer.split('\n').includes(d.dept.trim())) {
    doc.issuerWithoutDefault = source.issuer;
  }
  // Additional records come from the operator or an independently verified inventory.
  for (const key of ['issuers','signers','joint','direction','sealed','expected','numberOptional','recipientOptional'])
    if (metadata[key] != null) doc[key] = metadata[key];
  if (metadata.actual != null) {
    doc.annexes.actual = metadata.actual;
    doc.annexes.complete = metadata.complete === true;
  }
  return doc;
}

module.exports = {fromPrepared};
