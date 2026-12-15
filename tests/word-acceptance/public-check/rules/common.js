'use strict';

// Small, plain data objects only. Never take a Word handle or a writable file.
const GB = 'GB/T 9704—2012 ';
const LAW = '《党政机关公文处理工作条例》';
const LETTER = '公司工作联系函模板 · src/letter.js letterModel';
const PRESERVE = '本次原稿对照约定';
const token = /^(?:[_＿…—.·\s]+|待填(?:写)?|未填|【[^】]*待填[^】]*】|\{\{[^}]+\}\})$/u;
const absent = value => !value || token.test(value);
const integer = value => Number.isSafeInteger(value) && value > 0;
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);
const broken = value => /[\r\n\f\v\u2028\u2029]/u.test(value);
const compact = value => value.replace(/[ \u3000\t]/gu, '');
const text = v => typeof v === 'string' ? v : v?.text;
const pad = (n, w = 2) => String(n).padStart(w, '0');

function field(name, input) {
  const value = text(input);
  if (value != null && typeof value !== 'string') throw new TypeError(name + ' 需要字符串');
  const at = {field: name};
  for (const key of ['paragraph','line','page','endParagraph']) {
    if (input?.[key] == null) continue;
    if (!integer(input[key])) throw new RangeError(name + '.' + key + ' 应从 1 起计');
    at[key] = input[key];
  }
  if (at.endParagraph && (!at.paragraph || at.endParagraph < at.paragraph))
    throw new RangeError(name + ' 的段落范围无效');
  // Keep hard returns even at boundaries. trim() here would hide a broken identifier.
  const raw = value ?? '';
  return {at, raw, value:raw.replace(/^[ \u3000\t]+|[ \u3000\t]+$/gu, ''),
    seen:input === '' || typeof value === 'string',
    split:broken(raw) || (at.endParagraph ?? 0) > (at.paragraph ?? 0)};
}

function list(input, name) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new TypeError(name + ' 应为数组');
  return input;
}

function context(doc) {
  if (!doc || !['official', 'company'].includes(doc.profile) ||
      typeof doc.kind !== 'string' || !doc.kind.trim())
    throw new TypeError('请明确选择 profile（official 或 company）并提供 kind 文种');
  if (doc.profile === 'company' && doc.kind !== '工作联系函')
    throw new TypeError('公司专用规则目前只核对工作联系函');
  const official = doc.profile === 'official';
  const issues = [];
  const upward = official && (doc.direction === 'up' || ['请示','报告'].includes(doc.kind));
  const get = key => field(key, doc.fields?.[key]);
  const note = (level, code, target, suggested, basis, message, current) => {
    const location = {...target.at};
    issues.push({code,level,location,current:current ?? (target.seen ? target.raw : '未提供'),
      suggested,basis,message});
  };
  const difference = (...args) => note('difference', ...args);
  const manual = (...args) => note('manual', ...args);
  const unknown = (...args) => note('unverified', ...args);
  function required(target, label, basis, code, optional = false) {
    if (!target.seen) {
      unknown(code+'.unknown', target, '读取' + label + '后复核', basis, '未取得' + label + '字段');
      return false;
    }
    if (!absent(target.value)) return true;
    if (!optional) difference(code+'.missing', target, '按原始记录补充' + label, basis, label + '为空或仅有占位符');
    return false;
  }
  return {doc,official,upward,issues,get,difference,manual,unknown,required};
}

module.exports = {GB,LAW,LETTER,PRESERVE,absent,integer,hash,compact,text,pad,field,list,context};
