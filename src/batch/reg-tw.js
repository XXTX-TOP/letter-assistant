// Private to createRegionalEditor. The example is never a source of row defaults.
function batchTwRules(spec, prefs) {
  if (spec.group !== 'TW' || spec.id !== letterZhTW.id) throw Error('請選擇臺灣地區的函。');

  function validate(v) {
    const {errors} = letterZhTW.check(v);
    if (errors.length) throw Error(errors[0].message);
    // Do not infer a serial, year or issuer from the archive number or date.
    if (/^(?:待核(?:定)?|待填|待定|未核定|[-—_＿]+)$/u.test(v.number.trim()))
      throw Error('發文字號待核，請填寫本次核給的完整字號。');
  }

  function probes(v) {
    const lines = s => s.split(/\r\n?|\n/u).map(x => x.trim()).filter(Boolean);
    const paper = v.channel === '紙本函';
    const files = lines(v.attachments);
    // Multi-file labels are typeset anew. Preserve decimal filenames such as 1.5公尺圖.
    const names = files.length < 2 ? files : files.map(s =>
      s.replace(/^(?:附件)?[0-9０-９]+(?:[、：:]|[.．](?=\s))\s*/u, ''));
    // Date is converted to ROC years. File number and retention are in the first header.
    return [
      v.issuer, v.address, v.contact, ...(paper ? [v.postcode, v.destination] : []),
      v.recipient, v.number, v.speed === '限期公文' ? '' : v.speed,
      ...names, v.subject, v.explanation, v.actions.trim() ? v.actionLabel : '', v.actions,
      v.originals, v.copies, paper ? v.signature : ''
    ].flatMap(lines);
  }

  return {
    example:letterZhTW.sample(), required:[], number:'number',
    help:'手填核定發文字號並保留前導零，日期填西元 YYYY-MM-DD（函上顯示民國年），署名須核對，審批及簽章另辦。',
    validate, probes
  };
}
