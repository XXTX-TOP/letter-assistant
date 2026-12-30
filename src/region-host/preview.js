// All text is rendered as text nodes, including after a file import.
function regionNode(tag, parent, text, cls) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  if (parent) parent.append(node);
  return node;
}

function regionalFontProbe() {
  const cache = new Map();
  let epoch;
  // A face can be replaced without changing FontFaceSet.size or ready.
  // Inspect only this document's faces. Keep cached probes for unchanged edits.
  function syncFaces() {
    const faces = document.fonts;
    if (!faces) return;
    let changed = !epoch || epoch.faces !== faces || epoch.ready !== faces.ready ||
      epoch.status !== faces.status || faces.status === 'loading';
    let i = 0;
    if (!changed) {
      faces.forEach?.(face => {
        if (epoch.members[i] !== face || epoch.members[i + 1] !== face.status) changed = true;
        i += 2;
      });
      if (!changed && i === epoch.members.length) return;
    }
    cache.clear();
    const members = [];
    faces.forEach?.(face => members.push(face, face.status));
    epoch = {faces, ready:faces.ready, status:faces.status, members};
  }
  // Only called with names from the bundled font lists. No device inventory or network request.
  return (name, text = 'Wi 8.') => {
    const key = name + '/' + text;
    syncFaces();
    if (cache.has(key)) return cache.get(key);
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return false;
    const sample = /[\u3400-\u9fff]/u.test(text) ? text : text + ' 中文繁體';
    const found = ['monospace','sans-serif','serif'].some(base => {
      context.font = '42px '+base;
      const a = context.measureText(sample);
      context.font = '42px "'+name+'",'+base;
      const b = context.measureText(sample);
      return ['width','actualBoundingBoxAscent','actualBoundingBoxDescent'].some(k => Math.abs(a[k]-b[k]) > 0.05);
    });
    cache.set(key,found);
    return found;
  };
}

function regionalPreview(pages, {business, available}) {
  const el = regionNode, pt = n => (n || 0)/20+'pt';
  const families = (...names) => names.map(n => '"'+n+'"').join(', ') + ', serif';
  function paper(lang, geo) {
    const page = el('article', pages, undefined, 'paper');
    page.lang = lang;
    if (geo) {
      Object.assign(page.style, {width:pt(geo.w), minHeight:pt(geo.h),
        padding:[geo.t,geo.r,geo.b,geo.l].map(pt).join(' ')});
    }
    return page;
  }
  function paragraph(parent, item, vertical = false) {
    const p = el('p',parent,item.text);
    const align = {both:'justify',left:'start',right:'end',center:'center'};
    Object.assign(p.style, {fontSize:item.size+'pt', lineHeight:pt(item.line), textIndent:(item.indent || 0)+'em',
      paddingBlock:pt(item.before)+' '+pt(item.after), paddingInlineStart:pt(item.left),
      textAlign:align[item.align] || 'start', fontWeight:item.bold ? 'bold' : 'normal',
      textDecoration:item.underline ? 'underline' : 'none', breakAfter:item.keep ? 'avoid':'auto'});
    if (vertical) p.style.writingMode = 'vertical-rl';
  }
  function renderMacau(model) {
    for (const {rows,marks} of model.pages) {
      const page = paper('zh-Hant-MO');
      page.style.fontFamily = families(...model.fonts.slice().reverse());
      page.classList.add('macau');
      for (const [x,y] of marks) {
        const mark = el('i',page);
        Object.assign(mark.style,{left:x+'mm',top:y+'mm',width:(y?2:0.2)+'mm',height:(y?0.2:2)+'mm'});
      }
      for (const r of rows) for (const c of r.cells) {
        const cell = el('div',page,c.lines.join('\n'),'cell');
        cell.lang = c.lang === 1 ? 'pt-MO':'zh-Hant-MO';
        Object.assign(cell.style,{left:c.x+'mm',top:r.y+'mm',width:c.w+'mm',height:r.h+'mm',
          fontSize:c.pt+'pt',lineHeight:c.step+'mm',fontWeight:c.bold ? 'bold':'normal',
          justifyContent:c.top ? 'start':'center',textAlign:c.center ? 'center':c.right ? 'right':'left'});
        if (c.box) cell.style.border = '.5pt solid';
        if (c.sides || c.side === 'left') cell.style.borderLeft = '.5pt solid';
        if (c.sides || c.side === 'right') cell.style.borderRight = '.5pt solid';
      }
    }
  }

  function renderHK(m) {
    const page = paper('zh-Hant-HK',m.geo);
    page.style.fontFamily = families(m.latin,m.family);
    let content = page;
    if (m.vertical) {
      const h = m.mast, mast = el('div',page,undefined,'mast');
      mast.style.setProperty('--mast',pt(m.geo.t-1248));
      for (const text of h.top) el('div',mast,text);
      const first = el('section',mast), second = el('section',mast);
      el('div', first, h.left.join('\n'));
      el('span', first); // No government emblem or remote stationery.
      el('div', first, h.right.join('\n'));
      el('div', second, h.refs.join('\n'));
      el('div', second, h.contacts.join('\n'));
      page.style.height = pt(m.geo.h);
      content = el('div',page,undefined,'vertical');
    }
    for (const item of m.items) paragraph(content,item,m.vertical);
  }

  function renderEnglish(spec, m) {
    const page = paper(spec.document,m.page);
    page.style.fontFamily = families(m.face);
    if (spec.group === 'US') {
      page.style.fontSize = m.size+'pt';
      for (const row of m.rows) {
        const line = el('div',page);
        Object.assign(line.style,{minHeight:'1.15em',lineHeight:row.double ? '2.3':'1.15',
          marginBottom:(row.after ?? 1)*1.2+'em',fontWeight:row.bold ? 'bold':'normal',
          marginLeft:row.sign ? '50%':'0',textAlign:row.center ? 'center':'left'});
        if (row.right) el('span',line,row.right).style.float='right';
        if (row.label) {
          line.style.display='grid';
          line.style.gridTemplateColumns=(spec.id === 'fhwa-memo' ? 108:90)+'pt 1fr';
          el('span',line,row.label+':');
        }
        if (row.purpose) {
          el('span',line,'Subject: ');
          el('strong',line,row.purpose+': ').style.textDecoration='underline';
        }
        el('span',line,row.text);
      }
      return;
    }
    page.style.padding = spec.group === 'GB' ? '20mm 22mm':'22mm';
    page.style.lineHeight = spec.group === 'GB' ? '1.2':'1.3';
    for (const b of m.blocks) {
      const [size, before, after, bold, keep] = m.styles ? m.styles[b.style] : [b.size, 0, b.gap, b.bold, b.keep];
      Object.assign(el('p', page, b.text).style,{fontSize:size+'pt', fontWeight:bold ? 'bold':'normal',
        textAlign:b.centre ? 'center':'left',margin:before+'pt 0 '+after+'pt',breakAfter:keep ? 'avoid':'auto'});
    }
  }

  function fit() {
    const child = pages.firstElementChild;
    if (!child || !child.offsetWidth) return;
    pages.style.zoom = String(Math.min(1, Math.max(0.2, (pages.parentElement.clientWidth-36)/child.offsetWidth)));
  }
  function show(spec, values, model) {
    pages.style.zoom = '1';
    pages.replaceChildren();
    const faces = new Set();
    let pageType = spec.paper;
    switch (spec.group) {
      case 'MO':
        renderMacau(model);
        break;
      case 'TW': {
        const holder = el('div',pages,undefined,'tw-letter');
        holder.lang = spec.document;
        el('div',holder,undefined,'tw-pages');
        if (!letterZhTWUI.paginate(holder,model)) throw Error('status.invalid');
        faces.add(model.family);
        break;
      }
      case 'HK':
        renderHK(model);
        faces.add(model.family).add(model.latin);
        break;
      case 'general': {
        let page;
        for (const {profile,items} of model.sections) {
          pageType = profile.paper;
          if (!page || items[0].pageBefore) page = paper(profile.document,model.geo);
          const area = el('section',page), {latin,east} = business.typefaces(profile);
          area.lang = profile.document;
          area.style.fontFamily = families(latin,east);
          faces.add(latin);
          if (profile.cjk) faces.add(east);
          for (const item of items) paragraph(area,item);
        }
        break;
      }
      default:
        renderEnglish(spec,model);
        faces.add(model.face);
    }
    const absent = spec.group === 'MO' ? regionalMO.missing(values.faces,available) :
      Array.from(faces).filter(name => !available(name));
    const overflow = [...pages.querySelectorAll('.vertical,.cell,.mast')].some(box =>
      box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1);
    fit();
    return {absent, overflow, pageType};
  }
  return {show,fit};
}
