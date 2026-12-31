// A read-only browser of host-owned records. No draft fields, file handles,
// history storage or editor globals are accessed here.
(() => {
 'use strict';
 const ns = 'http://www.w3.org/2000/svg';
 const paths = {
  new: 'M12 5v14M5 12h14',
  folder: 'M3 17V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v2M3 19l3-8h16l-3 8H3Z',
  batch: 'M4 3h16v18H4zM4 9h16M4 15h16M10 9v12',
  tabs: 'M3 7h14v13H3zM7 7V3h14v13h-4M3 11h14M8 7v4',
  smart: 'M4 4h10M4 9h7M4 14h5M4 19h8M17 7l1.6 5 4.4 1.5-4.4 1.5-1.6 5-1.6-5-4.4-1.5 4.4-1.5z',
  resume: 'm10 5-7 7 7 7M3 12h12a6 6 0 0 1 6 6v1',
  recent: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Zm0 4v5l3 2',
  history: 'M3 5v5h5M3.4 10a8.7 8.7 0 1 1 1.1 7M12 7v5l-3 2',
  favorites: 'm12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 18l-5.8 2.9 1.1-6.5-4.7-4.6 6.5-.9Z',
  all: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2-3h10M9 10h6',
  settings: 'M10 2h4l.6 2.5 2.2 1.3 2.4-.8 2 3.4-1.9 1.9v3.4l1.9 1.9-2 3.4-2.4-.8-2.2 1.3L14 22h-4l-.6-2.5-2.2-1.3-2.4.8-2-3.4 1.9-1.9v-3.4L2.8 8.4l2-3.4 2.4.8 2.2-1.3ZM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7Z',
  clear: 'M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7',
  grid: 'M4 4h6v6H4Zm10 0h6v6h-6ZM4 14h6v6H4Zm10 0h6v6h-6Z',
  list: 'M4 6h1m3 0h12M4 12h1m3 0h12M4 18h1m3 0h12',
  sort: 'M4 6h10M4 11h7m-7 5h4m9-12v16m-4-4 4 4 4-4',
  filters: 'M3 7h4m5 0h9M3 17h9m5 0h4M9.5 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Zm5 10a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 1 0 0-14Zm5 12 5 5',
  missing: 'M12 3 2 20h20L12 3Zm0 6v4m0 3v.3',
  blank: 'M5 3h9l5 5v13H5ZM14 3v5h5M9 14h6m-3-3v6',
  letter: 'M3 5h18v14H3ZM3 6l9 7 9-7',
  next: 'm9 6 6 6-6 6',
  close: 'm6 6 12 12M6 18 18 6',
  down: 'm6 9 6 6 6-6'
 };
 function el(tag, name, parent, text) {
  const node = document.createElement(tag);
  if (name) node.className = 'lc-' + name;
  if (text != null) node.textContent = text;
  if (parent) parent.append(node);
  return node;
 }
 function svg(parent, tag, attrs) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent.append(node);
  return node;
 }
 function vector(parent, viewBox, name) {
  return svg(parent,'svg',{viewBox, class:'lc-'+name, 'aria-hidden':'true', focusable:'false'});
 }
 function icon(parent, name) {
  return svg(vector(parent,'0 0 24 24','icon'),'path',{d:paths[name]});
 }
 function brand(parent) {
  // The application’s own bird and amber sun, simplified for a small mark.
  const symbol = vector(parent,'0 0 64 64','mark');
  svg(symbol,'rect',{x:1,y:1,width:62,height:62,rx:15,fill:'#1f55ce'});
  svg(symbol,'circle',{cx:47.5,cy:16,r:5,fill:'#ffcc77'});
  svg(symbol,'path',{d:'M7 27 31 33 10 46 19 36Z',fill:'#91d9ff'});
  svg(symbol,'path',{d:'M19 54 27 31 50 27Q41 42 19 54Z',fill:'#82bfff'});
  svg(symbol,'path',{d:'M9 46Q18 37 22 29Q28 16 42 9Q37 16 35 26Q45 21 57 26L48 29Q45 34 30 37Z',fill:'#fff'});
 }
 // Empty-state artwork, never shown in place of a real page preview.
 function illustration(parent) {
  const picture = vector(parent,'0 0 176 114','illustration');
  svg(picture,'ellipse',{cx:87,cy:101,rx:70,ry:6,fill:'var(--lc-line)'});
  svg(picture,'path',{d:'M35 47 84 13Q88 10 92 13L141 47V94Q141 99 136 99H40Q35 99 35 94Z',fill:'#6789ce'});
  svg(picture,'rect',{x:50,y:18,width:77,height:72,rx:4,fill:'#fff',stroke:'#bccbea',transform:'rotate(-9 88 52)'});
  svg(picture,'path',{d:'m35 47 53 32 53-32v47q0 5-5 5H40q-5 0-5-5Z',fill:'#bed6ff'});
  svg(picture,'path',{d:'M36 96 83 67q5-3 10 0l47 29q-1 3-5 3H41q-4 0-5-3Z',fill:'#dae8ff'});
  svg(picture,'path',{d:'M78 48Q87 30 101 27l-6 12q9-3 14 0l-14 8-14 8 4-8Z',fill:'#315ec5'});
  svg(picture,'circle',{cx:109,cy:26,r:4,fill:'#f2b64b'});
  svg(picture,'path',{d:'M21 41v10m-5-5h10m118-30v14m-7-7h14',stroke:'#80a3ea','stroke-width':2.5,'stroke-linecap':'round'});
 }
 function caption(node, value) {
  node.title = value;
  node.setAttribute('aria-label', value);
 }
 function fold(value) {
  return String(value || '').normalize('NFKC').toLowerCase().trim();
 }
 function stamp(value) {
  return Number.isFinite(value) && value > 0 && value <= 8.64e15 ? value : 0;
 }
 function dateFilter(period, now) {
  const start = new Date(now);
  start.setHours(0,0,0,0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  start.setDate(start.getDate() - ({today:0,week:6,month:29})[period]);
  const from=+start,until=+end;
  return row=>{
   const time = stamp(row.accessed) || stamp(row.modified);
   return time >= from && time < until;
  };
 }
 function setOptions(select, entries, chosen) {
  select.replaceChildren(...entries.map(([id, text]) => {
   const option = el('option','',null,text);
   option.value = id;
   return option;
  }));
  select.value = entries.some(([id]) => id === chosen) ? chosen : entries[0][0];
 }

 // Only these six combinations belong to the display preference. In
 // particular, never store the query, filters, document IDs or file paths.
 const viewKey = 'bfwy.document.center.view.1';
 const validView = /^(grid|list):(accessed|modified|title)$/;
 function readView() {
  try {
   const value = globalThis.localStorage.getItem(viewKey);
   if (validView.test(value)) return value.split(':');
  } catch { /* Storage can be disabled for a local file. */ }
  return ['grid','accessed'];
 }
 function saveView(mode,sort) {
  const value = mode + ':' + sort;
  if (!validView.test(value)) return;
  try { globalThis.localStorage.setItem(viewKey,value); }
  catch { /* Keep this view usable even in read-only storage. */ }
 }

 // Observe real sheet visibility. Version changes and recycled or hidden
 // tiles invalidate both the request and any late image-decoding callback.
 function previews(thumbnail, surface) {
  const records = new Map();
  let running = 0;
  function pump() {
   if (document.hidden) return;
   for (const slot of records.values()) {
    if (running >= 4) break;
    if (!slot.visible || slot.job || slot.tried) continue;
    const job = new AbortController();
    slot.job = job;
    slot.tried = true;
    running++;
    const valid = () => slot.job === job && !job.signal.aborted && slot.node.isConnected;
    Promise.resolve().then(() => {
     if (!valid()) return;
     if (surface) {
      const tile = surface(slot.row, job.signal);
      if (tile) {
       if (!valid()) { tile.width = tile.height = 0; return; }
       tile.className = 'lc-image';
       tile.setAttribute('aria-hidden','true');
       slot.surface = tile;
       slot.node.append(tile);
       slot.node.firstElementChild.hidden = true;
       return;
      }
     }
     return thumbnail(slot.row, job.signal);
    }).then(data => {
     if (!valid() || typeof data !== 'string' ||
         !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(data)) return;
     const image = el('img','image');
     image.alt = '';
     image.decoding = 'async';
     // Returning an encoded string only finishes the first half of the
     // work. Keep the slot through image decoding, including cancellation.
     return new Promise(resolve => {
      let pending = true;
      function finish(ok) {
       if (!pending) return;
       pending = false;
       image.onload = image.onerror = null;
       slot.stopDecode = null;
       try {
        if (ok && valid()) {
         slot.node.append(image);
         slot.node.firstElementChild.hidden = true;
        } else image.removeAttribute('src');
       } finally { resolve(); }
      }
      image.onload = () => finish(true);
      slot.stopDecode = image.onerror = () => finish(false);
      try { image.src = data; } catch { finish(false); }
     });
    }).catch(() => {
     // A missing or unreadable thumbnail leaves the real file type visible.
    }).finally(() => { running--; pump(); });
   }
  }
  function visibility(slot, visible) {
   if (visible === slot.visible) return;
   slot.visible = visible;
   if (!visible && slot.job) {
    slot.job.abort();
    slot.stopDecode?.();
    slot.job = null;
    slot.tried = false;
    if (slot.surface) {
     slot.surface.width = slot.surface.height = 0;
     slot.surface.remove();
     slot.surface = null;
    }
    const image = slot.node.querySelector('img');
    image?.removeAttribute('src');
    image?.remove();
    slot.node.firstElementChild.hidden = false;
   }
  }
  const observer = typeof IntersectionObserver === 'function' && typeof thumbnail === 'function'
   ? new IntersectionObserver(entries => {
      for (const entry of entries) {
       const slot = records.get(entry.target);
       if (slot) visibility(slot, entry.isIntersecting && entry.intersectionRatio > 0);
      }
      pump();
     }, {threshold:[0,0.001]}) : null;
  document.addEventListener('visibilitychange',pump);
  return {
   watch(node,row) {
    if (!observer || row.missing) return;
    records.set(node,{node,row,visible:false,tried:false,job:null});
    observer.observe(node);
   },
   remove(node) {
    const slot = records.get(node);
    if (!slot) return;
    observer.unobserve(node);
    visibility(slot,false);
    records.delete(node);
   },
   destroy() {
    document.removeEventListener('visibilitychange',pump);
    observer?.disconnect();
    observer?.takeRecords?.();
    for (const slot of records.values()) visibility(slot,false);
    records.clear();
   }
  };
 }

 globalThis.mountLetterCenter = function mountLetterCenter(root, {action, thumbnail, surface}) {
  const panel = el('section','',root);
  panel.className = 'la-center';
  panel.setAttribute('role','main');
  const tiles = new Map();
  const images = previews(thumbnail, surface);
  const labels = new Map();
  const controls = new Map();
  const bind = (node,key) => { labels.set(node,key); return node; };
  const rail = el('div','rail',panel);
  const logo = el('div','brand',rail);
  brand(logo);
  bind(el('span','app',logo),'app');
  const commands = el('div','commands',rail);
  const nav = el('nav','nav',rail);
  const foot = el('div','foot',rail);
  const screen = el('div','screen',panel);
  const page = el('div','page',screen);
  const top = el('div','top',page);
  const heading = el('h1','title',top);
  heading.tabIndex = -1;
  const status = el('div','notice',page);
  status.setAttribute('role','status');
  const bar = el('div','bar',page);
  const filters = el('div','fields',page);
  const content = el('div','content',page);
  const total = el('span','sr',content);
  total.setAttribute('aria-live','polite');
  const items = el('ul','items',content);
  const empty = el('div','empty',content);
  const dialog = el('dialog','dialog',panel);
  const tabs = new Map();
  const facets = new Map();
  let state = {rows:[], templates:[]};
  // UI labels are separate from the kind used for identity, filters and open.
  let kindLabels;
  const kindName = id => kindLabels?.get(id) || id;
  let words, collator, dateFormat, dateTime, tab = 'recent';
  let [mode,order] = readView();
  let pending = false, disposed = false, message = '', popup = null;

  function button(parent, name, glyph, key, click) {
   const b = el('button',name,parent);
   b.type = 'button';
   b.dataset.lcAction = name;
   if (glyph) icon(b,glyph);
   if (key) bind(el('span','label',b),key);
   b.addEventListener('click',click);
   return b;
  }
  function control(node,key) {
   controls.set(node,key);
   return node;
  }
  function field(node,type,name) {
   const input = el(type,name,node);
   input.dataset.lcInput = name;
   return input;
  }
  function searchField(parent,key,onInput) {
   const wrap = el('div','searchBox',parent);
   icon(wrap,'search');
   const input = field(wrap,'input',key);
   input.type = 'search';
   input.autocomplete = 'off';
   input.spellcheck = false;
   input.addEventListener('input',event => { if (!event.isComposing) onInput(); });
   input.addEventListener('compositionend',onInput);
   return input;
  }
  const create = button(commands,'new','new','newDocument',event => openDialog('templates',event.currentTarget));
  create.setAttribute('aria-haspopup','dialog');
  button(commands,'pick','folder','openFile',() => send('pick'));
  const smart=button(commands,'smart','smart','smartFormat',()=>send('smart'));
  smart.setAttribute('aria-haspopup','dialog');
  const batch=button(commands,'batch','batch','batchGenerate',()=>send('batch'));
  batch.setAttribute('aria-haspopup','dialog');
  const tabWorkspace=button(commands,'tabs','tabs','multiDocument',()=>send('tabs'));
  tabWorkspace.setAttribute('aria-haspopup','dialog');
  const resume = button(foot,'resume','resume','resume',() => send('resume'));
  button(foot,'settings','settings','settings',() => send('settings'));
  for (const key of ['recent','history','favorites','all']) {
   const b = button(nav,'tab',key,key,() => selectTab(key));
   if (key === 'all') {
    bind(el('span','compact',b),'allShort').setAttribute('aria-hidden','true');
    control(b,'all');
   }
   b.dataset.lcTab = key;
   tabs.set(key,b);
  }
  const search = searchField(top,'search',refresh);
  const toggle = button(bar,'filters','filters','filters',() => {
   filters.hidden = !filters.hidden;
   toggle.setAttribute('aria-expanded',String(!filters.hidden));
  });
  toggle.setAttribute('aria-expanded','false');
  filters.hidden = true;
  const badge = el('span','badge',toggle);
  const clear = control(button(bar,'clearHistory','clear','clearHistory',event => openDialog('clear',event.currentTarget)),'clearHistory');
  clear.setAttribute('aria-haspopup','dialog');
  const sorting = el('label','sorting',bar);
  icon(sorting,'sort');
  const sort = control(field(sorting,'select','sort'),'sort');
  icon(sorting,'down');
  sort.addEventListener('change',() => {
   if (sort.value === order) return;
   order = sort.value;
   saveView(mode,order);
   refresh();
  });
  const layouts = el('div','layouts',bar);
  const options = new Map();
  for (const layout of ['grid','list']) {
   options.set(layout,control(button(layouts,layout,layout,null,() => {
    if (mode === layout) return;
    mode = layout;
    saveView(mode,order);
    refresh();
   }),layout));
  }
  for (const key of ['project','kind','date','format']) {
   const group = el('label','filter',filters);
   bind(el('span','legend',group),key);
   const select = field(group,'select',key);
   select.addEventListener('change',refresh);
   facets.set(key,select);
  }
  button(filters,'reset',null,'reset',() => {
   for (const select of facets.values()) select.value = '';
   refresh();
  });
  const dateHint = bind(el('small','dateHint',filters),'byDate');

  function locked() {
   return pending || state.busy;
  }
  function availability() {
   const busy = !!locked();
   panel.setAttribute('aria-busy',String(busy));
   status.textContent = busy ? words.busy : message || state.notice || '';
   // Prevent a repeated dispatch, while keeping local filters and search active.
   panel.querySelectorAll('button').forEach(b => {
    if (['new','pick','resume','settings','clearHistory','clear','open','favorite','create','relocate','moreTemplates','shortcut'].includes(b.dataset.lcAction)) {
     b.disabled = busy;
    }
   });
  }
  function send(name,id) {
   if (disposed || locked()) return;
   message = '';
   function failed(err) {
    if (!disposed && err?.name !== 'AbortError') {
     message = name === 'open' ? words.openFailed : words.actionFailed;
    }
   }
   try {
    const returned = action(name,id);
    if (disposed) return;
    if (typeof returned?.then === 'function') {
     pending = true;
     Promise.resolve(returned).catch(failed).finally(() => {
      pending = false;
      if (!disposed) availability();
     });
    }
   } catch (err) { failed(err); }
   if (!disposed) availability();
  }
  function selectTab(key) {
   if (tab === key) return;
   tab = key;
   screen.scrollTop = 0;
   panel.scrollTop = 0;
   refresh();
  }
  function filterChoices(previous) {
   for (const [key, select] of facets) {
    let selected = select.value;
    let entries;
    if (key === 'date') {
     entries = ['today','week','month'].map(id => [id,words[id]]);
    } else {
     // Retain a translated kind by the stable record, not its old UI label.
     if (selected && previous.ui !== state.ui && key === 'kind') {
      const reference = previous.rows.find(r => kindKey(r) === selected);
      const current = reference && state.rows.find(r => r.id === reference.id);
      if (current) selected = kindKey(current) || selected;
     }
     const values = new Set(state.rows.map(row => key === 'kind' ? kindKey(row) : row[key]).filter(Boolean));
     const display = value => key === 'kind' ? kindName(value) : key === 'format' ? value.toUpperCase() : value;
     entries = Array.from(values,value => [value,display(value)]).sort((a,b)=>collator.compare(a[1],b[1]));
    }
    setOptions(select,[['',words.any],...entries],selected);
   }
  }
  let selectionCache;
  // A view-only key outside the file-kind alphabet. A custom kind named
  // “文件” or “File” must not follow this filter when the language changes.
  const externalFileKey = '\u001ffile';
  const kindKey = row => row.source === 'external' && row.kind === '文件' ? externalFileKey : row.kind;
  function selectedRows(labelIndex) {
   // One ordered section per snapshot. Filter refinements reuse both its
   // order and its normalized public labels, never the query or any body.
   const order=sort.value;
   if (!selectionCache || selectionCache.tab!==tab || selectionCache.order!==order || selectionCache.labelIndex!==labelIndex) {
    const recent = (a,b) => stamp(b.accessed) - stamp(a.accessed);
    const modified = (a,b) => stamp(b.modified) - stamp(a.modified);
    const name = (a,b) => collator.compare(a.title || words.untitled,b.title || words.untitled);
    let list;
    if (tab === 'history' || tab === 'recent') {
     list = state.rows.filter(row => stamp(row.accessed) > 0);
     if (tab === 'recent') list = list.sort(recent).slice(0,12);
    } else if (tab === 'favorites') list = state.rows.filter(row => row.favorite);
    else list = state.rows.slice();
    list.sort((a,b) => {
     if (order === 'title') return name(a,b) || recent(a,b);
     if (order === 'modified') return modified(a,b) || name(a,b);
     return recent(a,b) || modified(a,b) || name(a,b);
    });
    selectionCache={tab,order,list,labelIndex,labels:[]};
   }
   const {list,labels}=selectionCache;
   const query = fold(search.value);
   const criteria=[];
   for (const [key,input] of facets) {
    const value=input.value;
    if (!value) continue;
    if (key === 'date') criteria.push(dateFilter(value,Date.now()));
    else if (key === 'kind') criteria.push(row=>kindKey(row)===value);
    else criteria.push(row=>row[key]===value);
   }
   const rows = !query && !criteria.length ? list : list.filter((row,i) => {
    if (criteria.length && !criteria.every(match=>match(row))) return false;
    if (!query) return true;
    let fields=labels[i];
    if(!fields){
     fields=labels[i]=[row.title,row.project,row.kind,row.format].map(fold);
     const display=labelIndex?.get(kindKey(row));
     if(display)fields.push(fold(display));
    }
    return fields.some(text=>text.includes(query));
   });
   return {rows,scoped:list.length,count:criteria.length};
  }

  function formatOf(row) {
   return row.format ? row.format.toUpperCase() : words.unknown;
  }
  function rowDate(row) {
   const accessed = stamp(row.accessed), modified = stamp(row.modified);
   const showModified = !!modified && (sort.value === 'modified' || !accessed);
   const time = showModified ? modified : accessed;
   const label = showModified ? words.modified : row.accessOrigin === 'saved' ? words.savedAt : words.accessed;
   return time ? {
    short: label + ' ' + dateFormat.format(time),
    full: label + ' ' + dateTime.format(time)
   } : {short:words.unknownTime,full:words.unknownTime};
  }
  function addTile(row) {
   const node = el('li','item');
   node.dataset.lcRow = row.id;
   const tile = {node, row, version:row.version, missing:!!row.missing};
   const open = button(node,row.missing ? 'relocate':'open',null,null,
    () => send(tile.missing ? 'pick':'open', tile.row.id));
   const sheet = el('span','sheet',open);
   sheet.setAttribute('aria-hidden','true');
   const paper = el('span','placeholder',sheet);
   if (row.missing) icon(paper,'missing');
   const format = el('span','stamp',paper);
   const detail = el('span','detail',open);
   const title = el('bdi','file',detail);
   const project = el('bdi','projectName',detail);
   const kind = el('bdi','kindName',open);
   const time = el('span','time',open);
   const favorite = button(node,'favorite','favorites',null,() => send('favorite',tile.row.id));
   const unavailable = el('span','unavailable',open);
   unavailable.hidden = !row.missing;
   images.watch(sheet,row);
   Object.assign(tile,{open,sheet,paper,format,title,project,kind,time,favorite,unavailable});
   tiles.set(row.id,tile);
   return tile;
  }
  function updateTile(tile,row) {
   tile.row = row;
   const title = row.title || words.untitled;
   const format = formatOf(row);
   const date = rowDate(row);
   const source = row.source === 'recovery' || (row.source === 'photo' && !row.pinned) ? words.recovery :
    row.pinned ? words.manual : row.source === 'shelf' ? words.version : '';
   const kind = kindName(kindKey(row));
   const extra = [title,row.project,source,kind,format,date.full].filter(Boolean).join(' · ');
   const accessible = row.missing ? [extra,words.missingFile,words.openFile] : [words.open,extra];
   caption(tile.open,accessible.join(' · '));
   tile.title.textContent = title;
   tile.project.textContent = row.project || '';
   tile.project.hidden = !row.project;
   tile.format.textContent = format;
   tile.paper.dataset.type = ['PDF','DOCX','DOC','JSON','OFD'].includes(format) ? format : 'other';
   tile.kind.textContent = [source,kind,format].filter(Boolean).join(' · ');
   tile.time.textContent = date.short;
   tile.time.title = date.full;
   tile.unavailable.textContent = words.missing + ' · ' + words.openFile;
   tile.favorite.setAttribute('aria-pressed',String(!!row.favorite));
   caption(tile.favorite,(row.favorite ? words.removeFavorite : words.addFavorite) + ' · ' + title);
  }
  function removeTile(tile) {
   images.remove(tile.sheet);
   tile.node.remove();
   tiles.delete(tile.row.id);
  }
  function renderRows(rows) {
   // Keep surviving tiles in place. In particular, a favourite acknowledgement
   // must not lose focus, discard a ready preview or restart thumbnail work.
   const focus = document.activeElement;
   const previous = focus?.closest('[data-lc-row]');
   const position = previous && items.contains(previous) ? Array.from(items.children).indexOf(previous) : -1;
   const visible = new Set(rows.map(row => row.id));
   for (const [id, tile] of tiles) if (!visible.has(id)) removeTile(tile);
   rows.forEach((row,index) => {
    let tile = tiles.get(row.id);
    if (tile && (tile.version !== row.version || tile.missing !== !!row.missing)) {
     removeTile(tile);
     tile = null;
    }
    if (!tile) tile = addTile(row);
    updateTile(tile,row);
    const here = items.children[index];
    if (here !== tile.node) items.insertBefore(tile.node,here || null);
   });
   if (position >= 0 && document.activeElement !== focus) {
    const target = tiles.get(previous.dataset.lcRow)?.node || items.children[Math.min(position,rows.length-1)];
    const button = target?.querySelector(focus.dataset.lcAction === 'favorite' ? '.lc-favorite':'button');
    (button || tabs.get(tab)).focus({preventScroll:true});
   }
  }
  function templateButton(parent,template,shortcut) {
   const id = template ? template.id : '';
   const label = template ? template.label : words.blank;
   const buttonNode = button(parent,'create',template ? 'letter':'blank',null,() => {
    if (locked()) return;
    closeDialog();
    send('create',id);
   });
   if (shortcut) {
    buttonNode.dataset.lcAction = 'shortcut';
    buttonNode.dataset.lcShortcut = id;
   } else buttonNode.dataset.lcTemplate = id;
   const copy = el('span','templateCopy',buttonNode);
   el('bdi','templateLabel',copy,label);
   if (template?.group) el('bdi','groupLabel',copy,template.group);
   buttonNode.title = label;
   return buttonNode;
  }
  function renderEmpty(scoped) {
   empty.replaceChildren();
   const key = scoped ? 'noMatches' : {
    recent: 'emptyRecent', history: 'emptyHistory', favorites: 'emptyFavorites', all: 'emptyAll'
   }[tab];
   illustration(empty);
   el('h2','emptyTitle',empty,words[key]);
   if (scoped) {
    button(empty,'clearSearch',null,null,() => {
     search.value = '';
     for (const select of facets.values()) select.value = '';
     refresh();
     search.focus();
    }).textContent = words.reset;
   } else if (state.rows.length && tab !== 'all' && tab !== 'favorites') {
    const go = button(empty,'showAll',null,null,() => {
     selectTab('all');
     tabs.get('all').focus();
    });
    el('span','label',go,words.all);
    icon(go,'next');
   }
   if (scoped || state.rows.length || locked() || (tab !== 'recent' && tab !== 'all')) return;
   const starter = el('div','starter',empty);
   const header = el('div','starterHead',starter);
   el('h2','quick',header,words.quickStart);
   if (state.templates.length) {
    const more = button(header,'moreTemplates',null,null,event => openDialog('templates',event.currentTarget));
    more.setAttribute('aria-haspopup','dialog');
    el('span','label',more,words.moreTemplates);
    icon(more,'next');
   }
   const shortcuts = el('div','shortcuts',starter);
   templateButton(shortcuts,null,true);
   const groups = new Set();
   for (const template of state.templates) {
    if (!template.id || groups.has(template.group)) continue;
    templateButton(shortcuts,template,true);
    groups.add(template.group);
    if (groups.size === 3) break;
   }
  }
  function refresh() {
   if (disposed) return;
   const {rows,scoped,count} = selectedRows(kindLabels);
   heading.textContent = words[tab];
   for (const [id,b] of tabs) {
    if (id === tab) b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
   }
   for (const [id,b] of options) b.setAttribute('aria-pressed',String(mode === id));
   if (items.dataset.layout !== mode) {
    for (const tile of tiles.values()) removeTile(tile);
    items.dataset.layout = mode;
   }
   badge.hidden = !count;
   badge.textContent = String(count);
   clear.hidden = !(tab === 'history' || tab === 'recent') || !state.rows.some(row => stamp(row.accessed));
   total.textContent = words.count.replace('{count}',String(rows.length));
   items.setAttribute('aria-label',words[tab]);
   items.hidden = !rows.length;
   empty.hidden = !!rows.length;
   renderRows(rows);
   if (!rows.length) renderEmpty(scoped);
   else empty.replaceChildren();
   availability();
  }

  function closeDialog() {
   if (!popup) return;
   const previous = popup.trigger;
   popup = null;
   dialog.close();
   dialog.replaceChildren();
   if (!disposed) (previous.isConnected && !previous.hidden ? previous : create).focus({preventScroll:true});
  }
  function templateResults() {
   const {group,query,results} = popup;
   const term = fold(query.value);
   const rows = state.templates.filter(t => t.id && (!group.value || group.value === t.group) &&
    (!term || [t.label,t.group,t.id].some(value => fold(value).includes(term))));
   results.replaceChildren();
   if (!rows.length) el('p','noTemplates',results,words.noTemplates).setAttribute('role','status');
   for (const template of rows) templateButton(results,template,false);
   results.scrollTop = 0;
  }
  function localiseDialog(previous) {
   if (!popup) return;
   const title = popup.kind === 'clear' ? words.clearTitle : words.chooseTemplate;
   popup.heading.textContent = title;
   popup.cancel.textContent = words.cancel;
   dialog.setAttribute('aria-label',title);
   if (popup.kind === 'clear') {
    popup.message.textContent = words.clearMessage;
    dialog.setAttribute('aria-description',words.clearMessage);
    popup.confirm.textContent = words.clearConfirm;
    return;
   }
   dialog.removeAttribute('aria-description');
   const {group,query,blank} = popup;
   let current = group.value;
   if (current && previous.ui !== state.ui) {
    const reference = previous.templates.find(t => t.group === current);
    if (reference) current = state.templates.find(t => t.id === reference.id)?.group || current;
   }
   query.placeholder = words.searchTemplates;
   caption(query,words.searchTemplates);
   caption(group,words.allGroups);
   const groups = new Set(state.templates.map(t => t.group).filter(Boolean));
   setOptions(group,[['',words.allGroups],...Array.from(groups,name => [name,name])],current);
   blank.querySelector('.lc-templateLabel').textContent = words.blank;
   blank.title = words.blank;
   templateResults();
  }
  function openDialog(kind,trigger) {
   if (disposed || popup || locked()) return;
   dialog.dataset.lcDialog = kind;
   popup = {kind,trigger};
   const head = el('div','dialogHead',dialog);
   popup.heading = el('h2','dialogTitle',head);
   popup.cancel = button(head,'cancel',null,null,closeDialog);
   if (kind === 'clear') {
    popup.message = el('p','confirmText',dialog);
    popup.confirm = button(dialog,'clear',null,null,() => {
     if (locked()) return;
     closeDialog();
     send('clear');
    });
   } else {
    const tools = el('div','templateTools',dialog);
    popup.query = searchField(tools,'searchTemplates',templateResults);
    popup.group = field(tools,'select','group');
    popup.group.addEventListener('change',templateResults);
    popup.blank = templateButton(dialog,null,false);
    popup.results = el('div','templates',dialog);
   }
   localiseDialog(state);
   dialog.showModal();
   (popup.query || popup.cancel).focus({preventScroll:true});
  }
  dialog.addEventListener('cancel',event => { event.preventDefault(); closeDialog(); });
  nav.addEventListener('keydown',event => {
   const keys = Array.from(tabs.keys());
   const index = keys.indexOf(event.target.dataset.lcTab);
   if (index < 0) return;
   const key = {ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1,Home:-index,End:3-index}[event.key];
   if (key == null) return;
   event.preventDefault();
   const next = keys[(index + key + keys.length) % keys.length];
   tabs.get(next).focus();
   selectTab(next);
  });
  panel.addEventListener('keydown',event => {
   // Keep editor shortcuts from targeting a document behind this screen.
   event.stopPropagation();
   if (event.isComposing || event.keyCode === 229) return;
   if (event.key === 'Escape') {
    if (popup) {
     event.preventDefault();
     closeDialog();
    } else if (!filters.hidden && !search.value) {
     filters.hidden = true;
     toggle.setAttribute('aria-expanded','false');
     toggle.focus();
    }
    return;
   }
   if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
   const key = event.key.toLowerCase();
   if (!['f','n','o','s','p'].includes(key)) return;
   event.preventDefault();
   if (key === 'f' && popup?.kind !== 'clear') {
    const input = popup?.query || search;
    input.focus();
    input.select();
   } else if (!popup && !locked() && !event.repeat) {
    if (key === 'n') openDialog('templates',document.activeElement);
    if (key === 'o') send('pick');
   }
  });
  function update(next) {
   if (disposed) return;
   selectionCache=undefined;
   const previous = state;
   state = {...state,...next};
   const languageChanged = state.ui !== previous.ui || !words;
   if (languageChanged) words = globalThis.letterCenterStrings(state.ui);
   if(previous.templates!==state.templates||languageChanged){
    kindLabels=new Map([[externalFileKey,words.fileKind]]);
    for(const {id,label} of state.templates)if(id&&label&&label!==id){
     kindLabels.set(id,label);
    }
   }
   if (languageChanged) {
    const ui = state.ui || 'zh-Hans-CN';
    panel.lang = ui;
    panel.setAttribute('aria-label',words.center);
    nav.setAttribute('aria-label',words.documents);
    collator = new Intl.Collator(ui,{numeric:true,sensitivity:'base'});
    dateFormat = new Intl.DateTimeFormat(ui,{year:'numeric',month:'short',day:'numeric'});
    dateTime = new Intl.DateTimeFormat(ui,{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
    for (const [node,key] of labels) node.textContent = words[key];
    for (const [node,key] of controls) caption(node,words[key]);
    setOptions(sort,[['accessed',words.byAccessed],['modified',words.byModified],['title',words.byTitle]],order);
    search.placeholder = words.search;
    caption(search,words.search);
    facets.get('date').title = dateHint.textContent;
   }
   message = '';
   resume.hidden = !state.active;
   filterChoices(previous);
   localiseDialog(previous);
   refresh();
  }
  function destroy() {
   if (disposed) return;
   disposed = true;
   selectionCache=undefined;
   closeDialog();
   images.destroy();
   tiles.clear();
   panel.remove();
  }
  return {update,destroy};
 };
})();
