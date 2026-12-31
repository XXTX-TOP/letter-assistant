// Embedded beside regionalCatalog in createRegionalEditor. No official stationery host.
function batchHkRules(spec, prefs) {
  if (spec?.group !== 'HK') return null;
  const vertical = spec.id === hkLetter.verticalId;
  const plainOnly = '只支援無徽號的通用公函，需用政府徽號或專用信箋的稿件不可在此批量輸出。';
  if (!vertical && spec.id !== hkLetter.id) throw Error(plainOnly);

  const example = {
    ...spec.init(prefs), scene:'organisation', department:'虛構甲組', reference:'DEMO/HK/007',
    organisation:'虛構乙組', salute:'乙組同仁', title:'試閱安排',
    body:'請試閱示例清單。\n如有修改，請告知甲組。', officeTitle:'示例聯絡員',
    signer:'虛構甲員', date:'2026-03-12'
  };
  // The horizontal email draft does not require a salutation, file reference or date.
  const common = ['department','body','officeTitle','signer'];
  if (vertical) common.push('reference','salute','date');
  const required = common.filter(key => !spec.fields.some(f => f.key === key && f.required));

  function validate(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v) ||
        !spec.keys.every(k => Object.hasOwn(v,k) && typeof v[k] === 'string'))
      throw Error('請按香港公函範本填妥各欄，選填欄可留空。');
    if (Object.keys(v).length !== spec.keys.length) throw Error(plainOnly);
    if (vertical && v.scene === 'emailReply') throw Error('電郵草稿只可選用橫式。');
    // Let the exact catalogue spec supply the fixed orientation and vertical settings.
    // Reuse final export checks, including alternative addressees and paragraph numbering.
    hkLetter.model(JSON.parse(spec.save(v)), true);
    if (v.scene === 'emailReply') {
      const omitted = ['english','office','reference','reply','classification','delivery','address',
        'postal','organisation','position','attachments','archive','date'].filter(k => v[k].trim());
      if (omitted.length) throw Error('電郵草稿不會列印以下欄位，請先清空或改用公函：'+
        omitted.map(k => hkLetter.fields[k]).join('、'));
      if (v.enclosed === 'brief') throw Error('電郵草稿請在正文交代附件，勿選「只註明連附件」。');
    }
  }

  function probes(v) {
    const keys = ['title','body','greeting','officeTitle','signer','copies'];
    if (v.scene === 'emailReply') keys.push('email','recipient','department','phone','fax');
    else {
      keys.push('address','postal','organisation','position','recipient','attachments','archive');
      // Vertical letterhead is in header1.xml, outside the document body probe.
      if (!vertical) keys.push('department','english','office','reference','reply','phone','fax',
        'email','classification','delivery');
    }
    // Skip the formatted date, normalised salutation punctuation and generated numbering.
    return keys.flatMap(k => v[k].split(/\r\n?|\n/).map(s => s.trim()).filter(Boolean));
  }

  // 本函檔號 is a file reference. This schema has no distinct issuance number.
  return {example, required, number:'', help:'只供無徽號通用稿，本函檔號須人工核定，直式短函正文不編段次。', validate, probes};
}
