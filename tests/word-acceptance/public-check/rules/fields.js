'use strict';
const {GB,LAW,LETTER,PRESERVE,field,list,absent,compact,pad} = require('./common');

const gbNumber = GB + '7.2.5、' + LAW + '第九条（五）';
const gbDate = GB + '7.3.5.4、' + LAW + '第九条（十二）';
const signerRule = GB + '7.2.6、' + LAW + '第九条（六）、第二十二条';

function dateValue(y, m, d) {
  if (y < 1 || m < 1 || m > 12 || d < 1) return;
  const leap = y%4 === 0 && (y%100 !== 0 || y%400 === 0);
  if (d > [0,31,leap ? 29 : 28,31,30,31,30,31,31,30,31,30,31][m]) return;
  return {iso:pad(y,4)+'-'+pad(m)+'-'+pad(d),cn:pad(y,4)+'年'+m+'月'+d+'日'};
}

function parseDate(s) {
  const raw = compact(s).normalize('NFKC');
  const parts = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/u.exec(raw) ||
    /^(\d{4})([./-])(\d{1,2})\2(\d{1,2})$/u.exec(raw);
  if (!parts) return;
  const [year,month,day] = parts.length === 4 ? parts.slice(1) : [parts[1],parts[3],parts[4]];
  return dateValue(+year,+month,+day);
}

function number(c) {
  const f = c.get('number'), basis = c.official ? gbNumber : LETTER;
  if (!c.required(f, '文号', basis, 'number', c.doc.numberOptional === true)) return;
  if (f.split) {
    c.difference('number.break',f,'核对原号并保持在一个连续字段内',PRESERVE,'文号含手动换行或跨段');
    return;
  }
  if (!c.official) {
    // The company stem is configurable and can itself contain '-' or '/'.
    const match = /^(.+)-((?:19|[2-9]\d)\d{2})-(0[1-9]|1[0-2])-(\d{3})$/u.exec(f.value);
    if (!match || absent(match[1]) || /___/u.test(match[1]))
      c.difference('number.company',f,'按登记簿核对「前缀-四位年份-两位月份-三位流水号」',basis,'未匹配公司函编号');
    // Number year/month, issue date and sign date can be different.
    return;
  }
  const match = /^([^〔〕【】\[\]（）()\s]+)[〔【\[(（](\d{4})[〕】\])）]第?(\d+)号?$/u
    .exec(compact(f.value.normalize('NFKC')));
  if (!match || /^0+$/u.test(match[3]) || match[2] === '0000' || absent(match[1]) || /^[0-9]+$/u.test(match[1])) {
    c.difference('number.official',f,'按登记簿核对机关代字、六角括号内的四位年份和顺序号，例如“示发〔2026〕7号”',basis,'文号缺项或无法可靠拆分');
    return;
  }
  const [,stem,year,seq] = match;
  const suffix = '〔'+year+'〕'+seq.replace(/^0+/u,'')+'号';
  if (f.value !== stem+suffix)
    c.difference('number.format',f,stem+suffix,basis,'使用六角括号，顺序号不加“第”、不补零');
  return {stem,suffix};
}

function date(c, key) {
  const f = c.get(key), issue = key === 'issueDate';
  const label = issue ? '发文时间' : c.official ? '成文日期' : '落款日期';
  const basis = c.official ? gbDate : LETTER;
  if (!c.required(f,label,basis,key)) return;
  if (f.split) {
    c.difference(key+'.break',f,'按记录核对完整日期，避免在日期中断行',PRESERVE,label+'含手动换行或跨段');
    return;
  }
  const parsed = parseDate(f.value);
  if (!parsed) {
    c.difference(key+'.calendar',f,'核对原始日期及当月天数',basis,label+'不是可确认的公历日期');
    return;
  }
  const expected = issue ? parsed.cn.replace(/[年月]/gu,'.').slice(0,-1) : parsed.cn;
  if (compact(f.value) !== expected)
    c.difference(key+'.format',f,expected,basis,label+'与所选版式的日期写法不同');
  return parsed;
}

function companyTo(s) {
  return s.replace(/^致[：:]\s*/u,'').replace(/[：:]$/u,'').trim();
}

function recipient(c) {
  const to = c.get('recipient');
  if (!c.official) {
    const hello = c.get('greeting');
    const single = c.doc.singleRow === true;
    const hasTo = !single && c.required(to,'收文部门',LETTER,'recipient');
    if (!c.required(hello,'称呼',LETTER,'greeting')) return;
    const name = companyTo(hello.value);
    if (absent(name)) c.difference('greeting.empty',hello,'填写完整收文单位名称',LETTER,'称呼中缺少单位');
    else if (hasTo && name !== companyTo(to.value))
      c.difference('recipient.mismatch',hello,to.value,LETTER,'称呼与收文部门不一致，请核对原件');
    else if (hello.value !== '致：'+name && hello.value !== name+'：')
      c.difference('greeting.format',hello,single ? '致：'+name : name+'：',LETTER,'请核对称呼的全角冒号');
    return;
  }
  const moved = c.doc.fields?.recipient?.placement === 'distribution';
  const basis = GB + (moved ? '7.4.2' : '7.3.2');
  const optional = c.doc.recipientOptional === true || ['公告','通告','公报'].includes(c.doc.kind);
  if (!c.required(to,'主送机关',basis,'recipient',optional && !c.upward)) return;
  const name = to.value.replace(/^主送[：:]\s*/u,'').replace(/[：:。.\s]+$/u,'').trim();
  if (absent(name)) {
    c.difference('recipient.empty',to,'核实主送机关名称',basis,'主送仅有标签或标点');
    return;
  }
  const correct = moved ? '主送：'+name+'。' : name+'：';
  if (to.value !== correct) c.difference('recipient.format',to,correct,basis,moved ? '版记主送使用全角冒号和句号' : '最后一个主送机关后用全角冒号');
  if (c.upward && /[、，,；;]/u.test(name.replace(/（[^（）]*）/gu,'')))
    c.manual('recipient.multiple',to,'确认是否主送一个上级机关，其他单位是否列为抄送',LAW+'第十五条（一）','疑有多个主送机关，需人工核实名称与行文关系');
}

function signers(c, no, issued) {
  const {doc} = c;
  const agencies = list(doc.issuers,'issuers');
  const names = list(doc.signers,'signers');
  const joint = agencies.length > 1 || doc.joint === true;
  if (joint) {
    const lead = agencies.filter(a=>a.lead === true);
    if (agencies.length < 2 || lead.length !== 1 || absent(lead[0].code))
      c.unknown('joint.lead',field('issuers',agencies.map(a=>a.name).join('、')),'确认主办机关及其发文字号',gbNumber,'缺少唯一的主办机关代字');
    else if (no && no.stem !== lead[0].code)
      c.difference('joint.number',c.get('number'),lead[0].code+no.suffix+'（序号须向主办机关核实）',gbNumber,'文号与主办机关代字不符');
    const issuer = c.get('issuer');
    if (issuer.seen && issuer.value.includes('\n') && agencies.length>1 && agencies.every(a=>a.name) &&
        issuer.value.split(/\r?\n/u).map(s=>s.trim()).join('、') !== agencies.map(a=>a.name).join('、'))
      c.manual('joint.issuerOrder',issuer,agencies.map(a=>a.name).join('、'),GB+'7.3.5.1、7.3.5.2','核实联合署名与发文机关顺序');
    const dates = agencies.map(a=>typeof a.signedAt === 'string' && parseDate(a.signedAt)?.iso);
    if (dates.length < 2 || !dates.every(Boolean)) {
      c.unknown('joint.date',c.get('date'),'核对各机关最后签发记录',gbDate,'签发记录不全，未推定联合成文日期');
    } else if (issued) {
      const last = parseDate(dates.sort().at(-1));
      if (issued.iso !== last.iso)
        c.difference('joint.date',c.get('date'),last.cn,gbDate,'与提供的最晚签发日期不一致');
    }
  }
  if (!c.upward) return;
  if (doc.signers == null) {
    c.unknown('signer.unknown',field('signers'),'读取签发人栏并与签发记录对照',signerRule,'未读取签发人栏');
    return;
  }
  if (!names.length) {
    c.difference('signer.missing',field('signers',''),'按签发记录标注签发人',signerRule,'上行文缺少签发人');
    return;
  }
  const expected = agencies.map(a=>a.name);
  if (joint && expected.length && names.length !== expected.length)
    c.manual('joint.count',field('signers',names.map(a=>a.text).join('、')),expected.join('、'),signerRule,'逐个核对签发人与发文机关的对应关系');
  names.forEach((s,i) => {
    const slot = field('signers['+i+']',s);
    if (!c.required(slot,'签发人姓名',signerRule,'signer')) return;
    if (joint && (!s.agency || !expected[i]))
      c.unknown('joint.signerAgency',slot,'核实签发人对应的发文机关',signerRule,'未取得完整的签发人和机关对应关系');
    else if (joint && s.agency !== expected[i])
      c.difference('joint.order',slot,expected[i]+'的签发人',signerRule,'签发人顺序与发文机关顺序不一致',s.agency+' · '+slot.value);
  });
}

module.exports = function checkFields(c) {
  const no = number(c);
  const issued = date(c,'date');
  recipient(c);
  if (c.official) {
    if (c.doc.issuerWithoutDefault)
      c.manual('issuer.inherited',c.get('issuer'),c.doc.issuerWithoutDefault,
        '原始输入与 src/project.js normalize 的默认值对照',
        '原稿未指定部门，排版模型带入了默认部门，请核实完整落款');
    signers(c,no,issued);
  } else date(c,'issueDate');
};
