(() => {
  'use strict';
  const gb = letterGB;
  const el = id=>document.getElementById(id);
  const drafts=new Map();
  const touched=new Set();
  let kind='reply', lang=0, font;
  const label=(en,zh)=>lang?zh:en;
  const current=()=>drafts.get(kind);
  const available=document.fonts && typeof FontFace!=="undefined"?gb.fonts:[];
  const status=message=>{el('status').textContent=message};
  function resolveWriter() {
    if (typeof writeLetter==='function' && writeLetter.packParts) return writeLetter.packParts;
    if (typeof northLayout==='undefined' || typeof textMarks==='undefined' || typeof makeDocx!=='function') return null;
    return makeDocx({},{}).packParts;
  }
  const writer=resolveWriter();
  function preview() {
    const paper=el('paper');
    paper.replaceChildren();
    for (const {style,text} of gb.blocks(current(),true)) {
      const [size,before,after,bold,keep,level]=gb.styles[style];
      const p=document.createElement(level===undefined?'p':'h'+(level+1));
      p.textContent=text;
      Object.assign(p.style,{fontSize:size+'pt',fontWeight:bold?'bold':'normal',margin:before+'pt 0 '+after+'pt',
        breakAfter:keep?'avoid':'auto',breakInside:keep?'avoid':'auto'});
      paper.append(p);
    }
    document.title=current().values.subject || el('title').textContent;
    el('sample').disabled=touched.has(kind);
  }
  function populate() {
    document.documentElement.lang=lang?'zh-Hans':'en-GB';
    el('title').textContent=label('UK service letters','英国服务函件');
    el('choose').textContent=label('Letter type','文种');
    el('sample').textContent=label('Fill a blank form with fictional data','用虚构示例填写空表');
    el('print').textContent=label('Print / Save PDF','打印 / 存为 PDF');
    el('word').textContent=label('Save Word','导出 Word');
    el('kind').replaceChildren(...Object.entries(gb.templates).map(([key,t])=>new Option(t.title[lang],key,false,key===kind)));
    if (!drafts.has(kind)) drafts.set(kind,gb.create(kind));
    const form=el('fields');
    form.replaceChildren();
    for(const [key,en,zh] of gb.fields(kind)) {
      const multi=gb.templates[kind].sections.some(([k])=>k===key);
      const field=document.createElement(multi||['address','returnAddress'].includes(key)?'textarea':'input');
      const title=document.createElement('label');
      field.id=title.htmlFor='field-'+key;
      title.textContent=label(en,zh);
      field.lang='en-GB';
      field.required=true;
      if(key==='date') field.type='date';
      if(multi) field.rows=4;
      field.value=current().values[key];
      field.oninput=()=>{
        touched.add(kind);
        current().values[key]=field.value;
        try { preview(); } catch(e) { status(e.message); }
      };
      form.append(title,field);
    }
    el('caption').textContent='A4 · en-GB · '+(font||'—')+' · 12 pt · '+label('Preview only. Check page breaks before sending.','预览仅供参考，发送前请核对分页。');
    el('word').disabled=!writer||!font;
    el('print').disabled=!font||typeof window.print!=='function';
    status(!font?label('A supported local font is needed. Check Arial or Liberation Sans.','缺少可用本机字体，请检查 Arial 或 Liberation Sans。'):
      !writer?label('Use the built offline edition for Word export.','请使用构建后的离线版导出 Word。'):
      el('print').disabled?label('Printing is unavailable.','当前环境不支持打印。'):
      label('Use your own details before sending. Edits last until you close or reload this page.','发送前请核实全部信息。关闭或刷新后不保留填写内容。'));
    preview();
  }
  el('kind').onchange=e=>{kind=e.target.value;populate()};
  el('language').onchange=e=>{lang=Number(e.target.value);populate()};
  el('sample').onclick=()=>{
    if (el('sample').disabled) return;
    touched.add(kind);
    current().values={...gbExamples[kind]};
    populate();
  };
  el('fields').onsubmit=e=>e.preventDefault();
  function valid() {
    if(!el('fields').reportValidity()) return false;
    try {gb.blocks(current());return true} catch(e) {status(e.message);return false}
  }
  el('print').onclick=()=>{if(valid()) window.print()};
  el('word').onclick=async()=>{
    if(!valid()) return;
    const filename='UK-'+kind+'.docx';
    const log=globalThis.letterLog?.operation?.('REGION_BUILD','web','pack');
    try {
      const blob=await writer(gb.parts(current(),font));
      log?.ok();
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob);a.download=filename;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    } catch(e) {log?.fail();status(e.message)}
  };
  // Test local faces, not document.fonts.check(), which can succeed via fallback.
  async function init() {
    for (const name of available) {
      try {
        await new FontFace('GBProbe','local("'+name+'")').load();
        font=gb.fontFor([name]);
        el('paper').style.fontFamily='"'+font+'", sans-serif';
        break;
      } catch { /* unavailable or browser has restricted font discovery */ }
    }
    populate();
  }
  el('sample').disabled=el('word').disabled=el('print').disabled=true;
  init();
})();
