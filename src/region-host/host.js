function mountRegionalEditor(button) {
  const byId = id => document.getElementById(id);
  const el = regionNode, locale = window.letterLocale, business = window.letterLocaleDocument;
  const app = window.letterAppLocale;
  if (!locale || !business || !app) throw Error('Load the locale host before regional documents');
  const prefs = () => app.get();
  let words = regionalLabels(locale,prefs().ui);
  const t = (key,values) => words.t(key,values);

  // The modal stays mounted while hidden. Neither a language change nor returning
  // to the ordinary editor overwrites an unfinished regional document.
  const dialog = el('dialog',document.body);
  dialog.id = 'laRegionalDialog';
  Object.assign(dialog.style,{width:'min(96vw,1480px)',height:'94vh',maxWidth:'96vw',maxHeight:'94vh',
    border:'1px solid var(--line)',borderRadius:'14px',padding:'0',overflow:'hidden',margin:'auto',
    background:'var(--pane)',boxShadow:'var(--drop)'});
  const mount = el('div',dialog);
  const root = mount.attachShadow({mode:'open'});
  root.append(document.importNode(byId('laRegionShell').content,true));
  const get = id => root.getElementById('laR-'+id);
  const picker = get('template'), file = get('openFile'), fields = get('fields'), note = get('notes');
  const result = get('feedback'), inspection = get('inspection'), pages = get('pages');
  const available = regionalFontProbe();
  const catalog = regionalCatalog({locale,business,platform:navigator.platform,available});
  const preview = regionalPreview(pages,{business,available});
  const drafts = new Map(), controls = new Map(), groups = new Map(), options = new Map();
  let current = null, busy = false, marked = false, revision = 0, pending = 0, readId = 0;
  let intent = null, lastField = null, prior = null;

  const isOpen = () => dialog.open;
  const hasUnsaved = () => marked || Array.from(drafts.values()).some(d => d.edits.size);
  function announce() {
    document.dispatchEvent(new CustomEvent('la-region-visibility',{detail:{open:isOpen(),dirty:hasUnsaved()}}));
  }
  function feedback(message = '', error = false) {
    result.textContent = message;
    result.dataset.error = String(error);
  }
  function progress(b) {
    busy = b;
    for (const control of root.querySelectorAll('[data-action]')) control.disabled = b;
    picker.disabled = b;
    root.querySelector('.window').setAttribute('aria-busy',String(b));
  }
  function updateStatus() {
    const unsaved = hasUnsaved();
    const text = t('entry') + (unsaved ? ' •':'');
    if (button.textContent !== text) button.textContent = text;
    button.title = unsaved ? t('status.changed') : t('entry');
    get('unsaved').textContent = current?.edits.size ? t('status.changed') : '';
    for (const [id, option] of options) {
      const label = words.title(catalog.templates.get(id)) + (drafts.get(id)?.edits.size ? ' •':'');
      if (option.textContent !== label) option.textContent = label;
    }
  }
  function readLanguage(state = prefs()) {
    const {ui} = state;
    words = regionalLabels(locale,ui);
    mount.lang = ui;
    button.lang = ui;
    dialog.setAttribute('aria-label',t('entry'));
    for (const node of root.querySelectorAll('[data-label]')) node.textContent = t(node.dataset.label);
    for (const [key,group] of groups) group.label = t(key);
    if (current) {
      get('title').textContent = words.title(current.spec);
      for (const {field,label,input} of controls.values()) {
        label.textContent = words.label(field.label) + (field.required ? ' *':'');
        if (field.options) for (const option of input.options) {
          option.textContent = words.label(field.options[option.value]);
        }
      }
      window.letterLocaleUI.updateLabels(root,ui);
      updateDocument();
    }
    updateStatus();
  }

  for (const spec of catalog.templates.values()) {
    if (!groups.has(spec.group)) groups.set(spec.group,el('optgroup',picker));
    const option = el('option',groups.get(spec.group));
    option.value = spec.id;
    options.set(spec.id,option);
  }
  function updateDocument() {
    const {spec,values} = current;
    const general = spec.group === 'general';
    const lang = general ? values.document : spec.document;
    const languages = spec.group === 'MO' ? (values.primary === 'pt-MO' ?
      ['pt-MO','zh-Hant-MO']:['zh-Hant-MO','pt-MO']) : [lang, general && values.secondary].filter(Boolean);
    get('language').textContent = languages.map(locale.languageName).join(' · ');
    get('size').textContent = general ? locale.profile(lang,values.region,values.paper).paper : spec.paper;
    if (general) {
      const hasSecond = values.secondary || Object.keys(business.fields).some(k => values['second.'+k]);
      fields.querySelector('[data-label="second"]').hidden = !hasSecond;
      for (const {field,input,wrap} of controls.values()) {
        if (field.part === 'second') {
          wrap.hidden = !hasSecond;
          input.lang = values.secondary || lang;
        } else if (field.part === 'first') input.lang = lang;
        if (field.key === 'pageBreak') wrap.hidden = !hasSecond;
      }
    }
    if (spec.group === 'MO') {
      for (const {field,wrap} of controls.values()) {
        if (field.twin) wrap.style.order = String(field.lang === languages[0] ? 0:1);
      }
    }
  }

  function fieldControl(parent,field) {
    const wrap = el('label',parent);
    const label = el('span',wrap);
    const input = el(field.options ? 'select' : field.type === 'textarea' ? 'textarea':'input',wrap);
    input.name = field.key;
    input.autocomplete = 'off';
    input.spellcheck = false;
    if (field.options) {
      for (const key of Object.keys(field.options)) el('option',input,'').value = key;
    } else {
      if (field.type === 'textarea') input.rows = /(?:^|\.)body(?:\.|$)/u.test(field.key) ? 8:3;
      else input.type = field.type;
      input.maxLength = field.limit;
      input.lang = field.lang || current.spec.document || current.values.document;
    }
    if (field.required) input.required = true;
    if (field.help) el('small',wrap,field.help);
    input.value = current.values[field.key];
    const ownsField = () => controls.get(field.key)?.input === input;
    input.addEventListener('focus',() => { if (ownsField()) lastField = input; });
    const update = () => {
      // A marked value can be temporarily visible in the text control. Only
      // the committed string belongs to the document and its preview.
      if (!ownsField()) return;
      if (marked || current.values[field.key] === input.value) return;
      const prior = current.edits.size;
      current.values[field.key] = input.value;
      if (current.saved[field.key] === input.value) current.edits.delete(field.key);
      else current.edits.add(field.key);
      revision++;
      if (!busy) feedback();
      if (field.options) updateDocument();
      schedule();
      if (!!prior !== !!current.edits.size) {
        updateStatus();
        announce();
      }
    };
    input.addEventListener('input',update);
    input.addEventListener('change',update);
    controls.set(field.key,{field,label,input,wrap,update});
  }

  function select(spec, values) {
    if (!spec) return;
    if (!drafts.has(spec.id) || values) {
      const seed = values || spec.init(prefs());
      drafts.set(spec.id,{spec,values:seed,saved:{...seed},edits:new Set()});
    }
    current = drafts.get(spec.id);
    revision++;
    picker.value = spec.id;
    lastField = null;
    marked = false;
    controls.clear();
    fields.replaceChildren();
    let part, twin, row;
    for (const f of spec.fields) {
      if (f.part && part !== f.part) {
        part = f.part;
        el('h3',fields).dataset.label = part;
      }
      if (f.twin && twin !== f.twin) {
        twin = f.twin;
        row = el('div',fields,undefined,'twins');
      }
      fieldControl(f.twin ? row:fields,f);
    }
    get('title').dataset.laTemplate = spec.id;
    root.querySelector('.editor').scrollTop = 0;
    root.querySelector('.work').scrollTop = 0;
    pages.parentElement.scrollTop = 0;
    readLanguage();
    feedback();
    schedule();
    announce();
  }

  function errorText(err) {
    const key = err.field && (err.section ? err.section+'.'+err.field : err.field);
    const field = controls.get(key)?.label.textContent || t('field.content');
    const msg = err.code || err.message;
    if (typeof msg !== 'string') return t('status.invalid');
    return msg.startsWith('error.') || msg.startsWith('status.') ?
      t(msg,{field,name:'Word'}) : msg;
  }

  function render() {
    if (pending) cancelAnimationFrame(pending);
    pending = 0;
    if (!isOpen() || !current || marked) return null;
    const {spec,values} = current;
    note.textContent = '';
    try {
      const m = spec.plan(values), view = preview.show(spec,values,m);
      const envelope = m.envelope;
      note.textContent = [m.note,envelope && t('envelope')+'\n'+envelope].filter(Boolean).join('\n\n');
      const messages = [];
      if (view.overflow) messages.push(t('overflow'));
      if (view.absent.length) messages.push(t('status.glyphUnknown')+' '+view.absent.join(' · '));
      if (m.issues?.length) messages.push(errorText(m.issues[0]));
      inspection.dataset.error = String(messages.length > 0);
      inspection.textContent = messages.join('\n');
      return view;
    } catch(err) {
      // Never leave a previously rendered page in place when a different draft fails.
      pages.replaceChildren();
      inspection.dataset.error = 'true';
      inspection.textContent = errorText(err);
      return null;
    }
  }
  function schedule() {
    if (!pending && isOpen()) pending = requestAnimationFrame(render);
  }

  function allowReplace(spec) {
    return !drafts.get(spec.id)?.edits.size || window.confirm(words.title(spec)+'\n'+t('prompt.replace'));
  }
  function changed(at) {
    return !isOpen() || at !== revision || marked;
  }
  // A file selected from the centre must pass the same limits, decoder and
  // replacement prompt as a file selected from inside the regional editor.
  // Keep the centre visible until we have a complete, current draft.
  function openDraft(selected, valid) {
    if (isOpen() || busy || marked || typeof valid !== 'function' || !valid()) return false;
    return readFile(selected, {id:++readId,at:revision,valid});
  }
  async function readFile(selected, ticket) {
    if (!selected || !ticket || ticket.id !== readId) return false;
    const external = !!ticket.valid;
    const stale = () => ticket.id !== readId || busy || (external ?
      isOpen() || marked || revision !== ticket.at || !ticket.valid() : changed(ticket.at));
    const cancel = reason => {
      log?.cancel(reason);
      if (external) selected.onRegionCancel?.(reason);
      return false;
    };
    const log = globalThis.letterLog?.operation?.('REGION_OPEN','web','read');
    try {
      if (selected.size > catalog.limit) throw Error('error.tooLarge');
      const text = new TextDecoder('utf-8',{fatal:true}).decode(await selected.arrayBuffer());
      if (ticket.id !== readId) return cancel('changed');
      log?.at('parse');
      const {spec,values} = catalog.open(text);
      if (stale()) {
        if (!external && isOpen()) feedback(t('error.changed'),true);
        return cancel('changed');
      }
      if (!allowReplace(spec)) return cancel('declined');
      if (stale()) return cancel('changed');
      log?.at('restore');
      if (external) {
        if (!open({spec,values})) return cancel('changed');
      } else select(spec,values);
      log?.ok();
      feedback(t('status.loaded'));
      return true;
    } catch(err) {
      if (ticket.id !== readId || (!external && !isOpen())) return cancel('changed');
      log?.fail();
      const message = t(err.message === 'error.tooLarge' ? 'error.tooLarge':'error.draft');
      if (!external) feedback(message,true);
      else if (!window.letterDocumentCenter?.state().home && typeof notify === 'function') notify(message);
      return false;
    }
  }

  async function output(kind) {
    const item = current, {spec} = item, values = {...item.values}, at = revision;
    const writing = kind === 'save';
    const log = globalThis.letterLog?.operation?.(writing ? 'REGION_SAVE' : 'REGION_WORD','web','verify');
    const stem = spec.id === hkLetter.id ? 'HK-horizontal' : spec.id === hkLetter.verticalId ? 'HK-vertical' :
      spec.group === 'general' ? (spec.id.endsWith('函') ? 'business-letter':'business-notice') :
      spec.group+'-'+spec.id;
    progress(true);
    feedback(t('status.checking'));
    try {
      const text = catalog.save(spec,values);
      let blob;
      if (writing) {
        blob = new Blob([text],{type:'application/json'});
      } else {
        if (document.fonts) await document.fonts.ready;
        if (changed(at)) return stale();
        const view = render();
        if (!view || view.overflow) throw Error(inspection.textContent || 'status.invalid');
        if (view.absent.length) {
          if (spec.group === 'MO') throw Error('字型未確認 / Fontes não confirmadas · '+view.absent.join(', '));
          if (!window.confirm(t('fontWarning')+'\n'+view.absent.join(', '))) {
            log?.cancel('declined');
            feedback(t('stopped')); return false;
          }
        }
        if (changed(at)) return stale();
        log?.at('pack');
        blob = await spec.word(values);
        if (!(blob instanceof Blob) || !blob.size) throw Error('error.docx');
      }
      if (changed(at)) return stale();
      log?.at('save');
      const ok = await download(blob,stem+(writing ? '.region.json':'.docx'));
      // saveInChunks validates the native commit and readback. Browser download
      // requests and the legacy bridge cannot prove that a file was written.
      if (ok === true && writing && drafts.get(spec.id) === item) {
        // The confirmed file contains the submitted snapshot, even after an undo
        // during the write. Compare live fields against it without touching the inputs.
        item.saved = values;
        item.edits = new Set(spec.keys.filter(key => item.values[key] !== values[key]));
        updateStatus();
        announce();
      }
      if (changed(at)) return stale();
      if (ok === true) log?.ok('complete');
      else if (ok === false) log?.cancel('unconfirmed');
      else log?.ok('requested');
      feedback(ok === true ? t('saved') : ok === false ? t('stopped') : t('status.download'),ok === false);
      return ok === true;
    } catch(err) {
      log?.fail();
      feedback(errorText(err),true);
      return false;
    } finally {progress(false);}
    function stale() {
      log?.cancel('changed');
      feedback(t('error.exportChanged'),true);
      return false;
    }
  }

  function close() {
    if (!isOpen()) return;
    if (pending) cancelAnimationFrame(pending);
    pending = 0;
    readId++;
    revision++;
    // The browser may collapse a textarea selection while dialog.close()
    // returns focus. Snapshot the live range here, not when the modal opened.
    const restore = prior?.isConnected && prior !== document.body ? prior : button;
    const range = typeof restore.setSelectionRange === 'function' &&
      Number.isInteger(restore.selectionStart) && Number.isInteger(restore.selectionEnd) ?
      [restore.selectionStart,restore.selectionEnd,restore.selectionDirection] : null;
    const text = range && restore.value;
    const scroll = range && [restore.scrollLeft,restore.scrollTop];
    prior = null;
    dialog.close();
    button.setAttribute('aria-expanded','false');
    updateStatus();
    announce();
    if (restore !== button && !restore.isConnected) return button.focus({preventScroll:true});
    restore.focus({preventScroll:true});
    if (range && document.activeElement === restore && restore.value === text) {
      restore.setSelectionRange(...range);
      [restore.scrollLeft,restore.scrollTop] = scroll;
    }
  }
  async function action(kind) {
    if (!isOpen() || busy || !current) return false;
    if (marked) {feedback(t('compose'));return false;}
    if (kind === 'close') {close();return true;}
    if (kind === 'print') {feedback(t('wordPrint'));return false;}
    if (kind === 'open') {
      intent = {id:++readId,at:revision};
      file.value = '';
      file.click();
      return true;
    }
    if (kind === 'new') {
      if (current.edits.size && !window.confirm(t('discard'))) return false;
      const spec = current.spec;
      select(spec,spec.init(prefs()));
      return true;
    }
    if (kind === 'save' || kind === 'export') return output(kind);
    return false;
  }

  function focus() {
    if (isOpen()) (lastField || picker).focus({preventScroll:true});
  }
  function open(draft) {
    if (isOpen()) return !draft;
    if ((typeof wordSession !== 'undefined' && wordSession.busy) ||
        (typeof filing !== 'undefined' && filing.printing) ||
        document.querySelector('dialog[open]') ||
        (typeof previewSync !== 'undefined' &&
          (previewSync.imePending || previewSync.composing(document.activeElement)))) return false;
    prior = document.activeElement;
    dialog.showModal();
    button.setAttribute('aria-expanded','true');
    if (draft) select(draft.spec,draft.values);
    else if (!current) {
      const entries = Array.from(catalog.templates.values());
      select(entries.find(s => s.group === prefs().region) || entries[0]);
    } else {
      schedule();
      announce();
    }
    focus();
    return true;
  }

  file.addEventListener('change',() => {
    const ticket = intent;
    intent = null;
    void readFile(file.files?.[0],ticket);
  });
  picker.addEventListener('change',() => {
    if (busy || marked) {picker.value = current.spec.id; return;}
    select(catalog.templates.get(picker.value));
  });
  for (const control of root.querySelectorAll('[data-action]')) {
    control.addEventListener('click',() => { void action(control.dataset.action); });
  }
  fields.addEventListener('compositionstart',() => {marked = true;});
  fields.addEventListener('compositionend',event => {
    marked = false;
    controls.get(event.target?.name)?.update();
    schedule();
  });
  dialog.addEventListener('cancel',event => {event.preventDefault();void action('close');});
  // Document-wide shortcuts belong to the ordinary draft. Stop them at the
  // dialog boundary. Keep native text editing (IME, undo and paste) intact.
  for (const name of ['input','change','compositionstart','compositionend','click','keydown','keyup','paste','drop']) {
    root.addEventListener(name,event => event.stopPropagation());
  }
  window.addEventListener('keydown',event => {
    if (!isOpen() || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (!['s','p','o','n','k'].includes(key)) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    if (event.isComposing || marked || key === 'k') return;
    void action(({s:'save',p:'print',o:'open',n:'new'})[key]);
  },true);
  window.addEventListener('beforeunload',event => {
    if (hasUnsaved() || busy) {event.preventDefault();event.returnValue='';}
  });
  document.addEventListener('la-locale-change',event => {readLanguage(event.detail);schedule();});
  if (window.ResizeObserver) new ResizeObserver(() => {
    if (isOpen()) preview.fit();
  }).observe(pages.parentElement);
  else window.addEventListener('resize',() => {if (isOpen()) preview.fit();});
  readLanguage();
  function batchTemplates() {
    // A batch cannot borrow the live form, preview or unsaved values.
    // The adapter receives the registered models, not the draft registry.
    return letterBatchRegional.register(catalog, words, prefs(),
      target => regionalPreview(target, {business, available}), {
        general:batchGeneralRules, HK:batchHkRules, MO:batchMoRules, TW:batchTwRules,
        GB:batchGbRules, SG:batchSgRules, US:batchUsRules
      });
  }
  return Object.freeze({isOpen,hasUnsaved,action,open,openDraft,focus,batchTemplates});
}
