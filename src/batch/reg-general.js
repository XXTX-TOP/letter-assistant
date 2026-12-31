// Private to createRegionalEditor, next to regionalCatalog. No draft defaults
// or sample values are applied to an imported row.
function batchGeneralRules(spec, prefs) {
  if (spec.group !== 'general') return null;
  const letter = spec.id === 'business-locales/v1/函';
  if (!letter && spec.id !== 'business-locales/v1/通知') throw Error('未识别的通用业务模板。');

  // The demonstration sheet uses the document language, never the UI language.
  function sample(lang) {
    if (lang.startsWith('en-')) return {
      title:letter ? 'Request to check the sample plan' : 'Sample plan inspection',
      to:letter ? 'Example team A' : '',
      body:'Please check the lighting points on the sample plan.\nMark any discrepancies.',
      closing:'Thank you.', sender:'Example team B'
    };
    if (lang === 'pt-MO') return {
      title:letter ? 'Pedido de verificação da planta de exemplo' : 'Aviso de verificação da planta de exemplo',
      to:letter ? 'Equipa de exemplo A' : '',
      body:'Verifique os pontos de iluminação na planta de exemplo.\nAssinale as diferenças.',
      closing:'Agradecemos a colaboração.', sender:'Equipa de exemplo B'
    };
    if (lang.startsWith('zh-Hant-')) return {
      title:letter ? '關於核對示意圖的函' : '關於核對示意圖的通知',
      to:letter ? '示例甲組' : '', body:'請核對示意圖上的照明點位。\n如有差異，請在圖中標註。',
      closing:'感謝配合。', sender:'示例乙組'
    };
    return {
      title:letter ? '关于核对示意图的函' : '关于核对示意图的通知',
      to:letter ? '示例甲组' : '', body:'请核对示意图上的照明点位。\n如有差异，请在图中标注。',
      closing:'感谢配合。', sender:'示例乙组'
    };
  }

  const document = prefs.document;
  const secondary = !letter ? '' : document === 'pt-MO' ? 'zh-Hant-MO' :
    document.startsWith('en-') ? 'zh-Hans-CN' : 'en-GB';
  const first = sample(document), second = secondary ? sample(secondary) : null;
  const controls = {document, secondary, region:prefs.region, paper:prefs.paper,
    pageBreak:'off', number:'', date:'2024-02-29'};
  const example = Object.fromEntries(spec.keys.map(key => {
    if (key.startsWith('first.')) return [key, first[key.slice(6)]];
    if (key.startsWith('second.')) return [key, second ? second[key.slice(7)] : ''];
    return [key, controls[key]];
  }));

  function validate(v) {
    // The original plan uses business.validate: required fields belong only
    // to active sections. In particular a notice need not have an addressee.
    let issue;
    try {
      issue = spec.plan(v).issues[0];
    } catch (error) {
      if (error.message === 'error.invalidDate') throw Error('请核对成文日期，使用有效的 YYYY-MM-DD。');
      throw Error('请核对文稿语言、地区、纸张、成文日期及各栏文字。');
    }
    if (!issue) return;
    const part = issue.section === 'second' ? '第二语言' : '主语言';
    const names = {title:'标题', to:'收文对象', body:'正文', sender:'署名单位'};
    switch (issue.code) {
      case 'error.hidden': throw Error('单语稿的第二语言栏仍有内容，请选择第二语言或核实后清空这些栏。');
      case 'error.duplicate': throw Error('第二语言不能与主语言相同。');
      case 'error.required': throw Error('请填写'+part+'的'+names[issue.field]+'。');
      case 'error.invalidDate': throw Error('请填写有效的成文日期。');
      case 'error.rtl': throw Error('当前模板不支持从右向左排版，请核对原文。');
      default: throw Error('请核对文字长度和不支持的字符。');
    }
  }
  function probes(v) {
    const lines = [];
    for (const field of spec.fields) {
      if (field.key !== 'number' && field.part !== 'first' && !(field.part === 'second' && v.secondary)) continue;
      for (const line of v[field.key].split('\n')) if (line.trim()) lines.push(line);
    }
    return lines;
  }

  return {
    example,
    // The host must leave second.* out of unconditional required columns.
    required:['document','region','paper','pageBreak','date'],
    number:'', // "Reference" is not proof of an outgoing dispatch number.
    help:letter ? '单语请空出第二语言各栏，双语须分别填写标题、收文对象、正文和署名。' :
      '单语请空出第二语言各栏，双语须分别填写标题、正文和署名，收文对象可留空。',
    validate, probes
  };
}
