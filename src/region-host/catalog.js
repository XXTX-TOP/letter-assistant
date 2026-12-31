// One state per stable template ID. Label changes never resolve templates or edit content.
function regionalCatalog({locale, business, platform, available}) {
  const templates = new Map();
  const format = 'region-document/v1';
  const limit = 2 * 1024 * 1024;
  const gb = letterGB, sg = letterEnSG, us = letterUS, tw = letterZhTW, hk = hkLetter, mo = regionalMO;
  const system = /^win/i.test(platform) ? 'windows' : /mac/i.test(platform) ? 'mac' : 'linux';
  const font = choices => choices.find(face => available(face)) || choices[0];
  const invalid = () => { throw Error('error.draft'); };
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  const exact = (obj, keys) => record(obj) && Object.keys(obj).length === keys.length &&
    keys.every(k => Object.hasOwn(obj, k));
  const field = (key, label, type = 'text', extra = {}) => ({
    key, label, type, limit:type === 'textarea' ? 50000 : 2000, ...extra
  });
  const choices = list => Object.fromEntries(list.map(v => [v, v]));
  const select = (key, label, options, extra) => field(key, label, 'select', {options, ...extra});
  const pack = files => makeDocx({}, {}).packParts(files);

  function register(item) {
    if (templates.has(item.id)) throw Error('Duplicate regional template');
    const keys = item.fields.map(f => f.key);
    if (new Set(keys).size !== keys.length) throw Error('Duplicate regional field');
    const spec = {
      paper:'A4',
      ...item,
      keys,
      init(prefs) {
        const blank = Object.fromEntries(item.fields.map(f => [f.key, f.options ? Object.keys(f.options)[0] : '']));
        return {...blank, ...item.initial?.(prefs)};
      }
    };
    templates.set(spec.id, spec);
  }

  // Keep the existing business-locales/v1 format, including unfinished second-language sections.
  const langs = Object.fromEntries(locale.supported.map(s => [s, locale.languageName(s)]));
  const businessId = kind => business.format + '/' + kind;
  const flatten = d => ({
    document:d.document, secondary:d.secondary, region:d.region, paper:d.paper, number:d.number,
    date:d.date, pageBreak:d.pageBreak ? 'on' : 'off',
    ...Object.fromEntries(['first','second'].flatMap(part =>
      Object.keys(business.fields).map(k => [part + '.' + k, d[part][k]])))
  });
  for (const kind of business.kinds) {
    const id = businessId(kind);
    const fields = [
      select('document', '@primary', langs), select('secondary', '@secondary', {'':'@none', ...langs}),
      select('region', '@rules', Object.fromEntries(locale.regionIds.map(k => [k, '@' + k]))),
      select('paper', '@paper', {auto:'@auto', A4:'A4', Letter:'Letter'}),
      select('pageBreak', '@partBreak', {off:'@same', on:'@next'}),
      field('number','@number','text',{limit:100}), field('date','@date','date'),
      ...['first','second'].flatMap(part => Object.entries(business.fields).map(([key,max]) =>
        field(part+'.'+key, '@'+key, key === 'body' ? 'textarea' : 'text',
          {part, limit:max, required:['title','body','sender'].includes(key) || kind === '函' && key === 'to'})))
    ];
    function documentOf(v) {
      const section = part => Object.fromEntries(Object.keys(business.fields).map(k => [k, v[part+'.'+k]]));
      return business.restore({format:business.format, kind, document:v.document, secondary:v.secondary,
        region:v.region, paper:v.paper, pageBreak:v.pageBreak === 'on', number:v.number, date:v.date,
        first:section('first'), second:section('second')});
    }
    register({id, group:'general', title:kind === '函' ? '@businessLetter' : '@businessNotice', fields,
      initial:p => flatten(business.create({kind, document:p.document, region:p.region, paper:p.paper})),
      save:v => JSON.stringify(documentOf(v)),
      plan:v => {
        const d = documentOf(v);
        return {...business.plan(d), issues:business.validate(d)};
      },
      word:v => business.docx(documentOf(v), {platform})
    });
  }

  for (const vertical of [false, true]) {
    const id = vertical ? hk.verticalId : hk.id;
    const fixed = {standard:id, orientation:vertical ? 'vertical' : 'horizontal'};
    if (vertical) Object.assign(fixed, {dateStyle:'han', numbering:'off', titleStyle:'bold'});
    const fields = Object.entries(hk.options).filter(([key]) => !Object.hasOwn(fixed,key))
      .map(([key, list]) => select(key, '@hk_'+key,
        Object.fromEntries(Object.entries(list).filter(([v]) => !vertical || v !== 'emailReply'))));
    for (const [key, label] of Object.entries(hk.fields)) {
      const multi = ['body','address','office','attachments','copies'].includes(key);
      fields.push(field(key, label, multi ? 'textarea' : key === 'date' ? 'date' : 'text',
        {limit:key === 'body' ? 60000 : multi ? 3000 : 200}));
    }
    const draft = v => hk.normalize({...v, ...fixed});
    register({id, group:'HK', document:'zh-Hant-HK', title:vertical ? '@hkVertical' : '@hkHorizontal', fields,
      initial:() => ({font:font(Object.keys(hk.options.font)), latin:font(Object.keys(hk.options.latin))}),
      save:v => JSON.stringify(draft(v)), plan:v => {
        const doc = draft(v);
        return {...hk.model(doc), note:hk.hints[v.scene], envelope:hk.envelope(doc)};
      },
      word:v => hk.writer(makeDocx,writeProject)(draft(v))
    });
  }

  register({id:tw.id, group:tw.region, document:tw.locale, title:tw.name,
    fields:tw.fields.map(f => field(f.key, f.label, f.type, {limit:f.max, help:f.help,
      required:f.required, options:f.options && choices(f.options)})),
    initial:() => ({...tw.init(), date:tw.today()}), save:tw.serialize,
    plan:v => {
      const {m, warnings, signatureNote} = tw.prepare(v, {face:font(tw.fonts.standard), strict:false});
      return {...m, note:[...warnings, signatureNote].join(' ')};
    },
    word:v => tw.docx(v, {face:font(tw.fonts.standard)})
  });

  for (const [id, names] of Object.entries(mo.kinds)) {
    const sample = mo.sample(id); // Only inspect the schema. Never seed a user's letter with sample values.
    const keys = Object.keys(mo.labels).filter(k => Object.hasOwn(sample,k));
    const fields = [
      select('primary','@primary',{'zh-MO':langs['zh-Hant-MO'],'pt-MO':langs['pt-MO']}),
      select('faces','@fonts',Object.fromEntries(Object.entries(mo.faces).map(([k,pair]) => [k, pair.join(' + ')])))
    ];
    for (const k of keys) {
      const pair = mo.labels[k], required = k !== 'incoming' && k !== 'received';
      if (Array.isArray(sample[k])) {
        pair.forEach((name, i) => fields.push(field(k+'.'+i,name,'textarea',
          {lang:i ? 'pt-MO':'zh-Hant-MO', twin:k, required, limit:k === 'body' ? 50000 : 2000})));
      } else {
        fields.push(field(k,pair.join(' · '), k === 'printed' ? 'month' :
          ['date','received'].includes(k) ? 'date' : 'text',{required}));
      }
    }
    const plan = v => mo.layout({kind:id, ...Object.fromEntries(keys.map(k => [k,
      Array.isArray(sample[k]) ? [v[k+'.0'],v[k+'.1']] : v[k]]))}, v.faces, v.primary);
    register({id, group:'MO', title:names.join(' · '), document:'zh-Hant-MO+pt-MO', fields,
      initial:p => ({primary:p.document === 'pt-MO' ? 'pt-MO':'zh-MO', faces:system}),
      plan, word:v => pack(mo.parts(plan(v)))
    });
  }

  for (const [id, template] of Object.entries(gb.templates)) {
    const multiline = ['returnAddress','address', ...template.sections.map(([k]) => k)];
    register({id, group:'GB', document:gb.locale, title:template.title,
      fields:gb.fields(id).map(([k,en,zh]) => field(k,[en,zh],
        k === 'date' ? 'date' : multiline.includes(k) ? 'textarea':'text',{required:true})),
      initial:() => gb.create(id).values, plan:values => ({
        blocks:gb.blocks({kind:id,values},true), face:font(gb.fonts), styles:gb.styles}),
      word:values => pack(gb.parts({kind:id,values},gb.fontFor(gb.fonts.filter(face => available(face)))))
    });
  }

  for (const [id, title] of Object.entries(sg.templates)) {
    const content = v => Object.fromEntries(sg.schema(id).map(f => [f.key,v[f.key]]));
    register({id, group:'SG', document:sg.locale, title, fields:[
      select('face','@fonts',choices(sg.fonts)), ...sg.schema(id).map(f => field(f.key, f.label, f.type,
        {required:f.required}))],
      initial:() => ({face:font(sg.fonts)}),
      plan:v => ({...sg.compose(id,content(v)), face:v.face}),
      word:v => {
        const {errors} = sg.compose(id,content(v));
        for (const f of sg.schema(id)) if (errors[f.key]) throw Error(f.label+' · '+errors[f.key]);
        return sg.docx(id,content(v), pack,v.face);
      }
    });
  }
  for (const p of us.profiles) {
    register({id:p.id, group:'US', document:us.locale, title:p.name, paper:'Letter',
      fields:p.fields.map(f => field(f.key, f.label, f.choices ? 'select' :
        f.multiline ? 'textarea' : f.key === 'date' ? 'date':'text',
      {required:f.required, options:f.choices && choices(f.choices), limit:f.key === 'body' ? 120000 : 2000})),
      plan:v => ({...us.model(p.id,v,false), note:p.note}),
      word:v => us.docx(p.id,v,pack)
    });
  }

  function check(spec, values) {
    if (!spec || !exact(values,spec.keys)) invalid();
    for (const f of spec.fields) {
      const s = values[f.key];
      if (typeof s !== 'string' || s.length > f.limit || /[\u0000-\u0008\u000b-\u001f\ud800-\udfff\ufffe\uffff]/u.test(s) ||
          (f.type !== 'textarea' && s.includes('\n')) ||
          (f.options && !Object.hasOwn(f.options,s))) invalid();
      if (s && f.type === 'month' && !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(s)) invalid();
      if (s && f.type === 'date' && (!/^[1-9]\d{3}-\d\d-\d\d$/.test(s) ||
          !Number.isFinite(Date.parse(s)) || new Date(s).toISOString().slice(0,10) !== s)) invalid();
    }
    return values;
  }

  function save(spec, values) {
    check(spec,values);
    const text = spec.save ? spec.save(values) : JSON.stringify({format, template:spec.id,
      region:spec.group, document:spec.document, paper:spec.paper, fields:values});
    if (new Blob([text]).size > limit) throw Error('error.tooLong');
    return text;
  }

  function open(text) {
    if (typeof text !== 'string' || text.length > limit || new Blob([text]).size > limit) invalid();
    text = text.replace(/^\uFEFF/u,'');
    const raw = JSON.parse(text);
    if (!record(raw)) invalid();
    let spec, values;
    if (raw.format === business.format) {
      const d = business.restore(raw);
      spec = templates.get(businessId(d.kind));
      values = flatten(d);
    } else if (raw.format === tw.format) {
      spec = templates.get(tw.id);
      values = tw.readDraft(text);
    } else if (raw.standard === hk.id || raw.standard === hk.verticalId) {
      if (!exact(raw, Object.keys(hk.blank()))) invalid();
      const normalized = hk.normalize(raw);
      spec = templates.get(normalized.standard);
      if (normalized.orientation === 'vertical' && normalized.scene === 'emailReply') invalid();
      values = Object.fromEntries(spec.keys.map(k => [k, normalized[k]]));
    } else {
      if (!exact(raw,['format','template','region','document','paper','fields']) || raw.format !== format) invalid();
      spec = templates.get(raw.template);
      if (!spec || spec.save || raw.region !== spec.group || raw.document !== spec.document || raw.paper !== spec.paper) invalid();
      values = raw.fields;
    }
    return {spec, values:check(spec,values)};
  }

  return {templates, limit, save, open, check};
}
