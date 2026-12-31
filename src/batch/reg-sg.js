// Loaded beside regionalCatalog inside createRegionalEditor.
function batchSgRules(spec, prefs) {
  if (spec.group !== 'SG' || !Object.hasOwn(letterEnSG.templates, spec.id)) return null;

  const example = {...spec.init(prefs), ...letterEnSG.sample(spec.id)};
  if (spec.id === 'certificate') example.name = 'Sample participant';
  const help = {
    letter: '邮编请按文本填写六位数字并保留前导零，Reference 仅作参考。',
    notification: '签发日期填 YYYY-MM-DD，When 按实际通知填写日期和时段文字。',
    certificate: '参与日期和签发日期均填 YYYY-MM-DD，参与日期不得晚于签发日期。'
  }[spec.id];

  const fonts = spec.fields.find(f => f.key === 'face').options;
  function validate(v) {
    if (!Object.hasOwn(fonts, v.face)) throw Error('请填写新加坡模板支持的字体选项。');
    const {errors} = spec.plan(v);
    for (const f of spec.fields) {
      if (!errors[f.key]) continue;
      if (f.key === 'postcode') throw Error('新加坡邮编须为六位数字，请保留前导零。');
      if (f.type === 'date') throw Error(f.label + ' 请填写有效日期（YYYY-MM-DD）。');
      throw Error(f.label + ' · ' + errors[f.key]);
    }
    if (spec.id === 'certificate' && v.event.trim() > v.issued.trim()) {
      throw Error('参与日期不得晚于签发日期。');
    }
  }

  // Date fields are spelt out in Word. The notification's "when" is literal text.
  const printed = spec.fields.filter(f => f.key !== 'face' && f.type !== 'date');
  function probes(v) {
    return printed.flatMap(f => v[f.key].split(/\r\n?|[\n\u2028\u2029]/u))
      .map(line => line.trim()).filter(Boolean);
  }

  // Reference is optional and does not identify an outgoing document number.
  return {example, required:['face'], number:'', help, validate, probes};
}
