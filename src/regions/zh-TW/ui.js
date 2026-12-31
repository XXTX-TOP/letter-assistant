// Native hosts can supply save and print callbacks. File downloads are opt-in for a standalone preview.
const letterZhTWUI=(()=>{
  'use strict';
  const tw=typeof module!=='undefined'&&module.exports?require('./index.js'):letterZhTW;
  const pt=n=>n/20+'pt';
  function node(tag,cls,text) {
    const el=document.createElement(tag);
    if (cls) el.className=cls;
    if (text!==undefined) el.textContent=text;
    return el;
  }
  function button(label,action,cls='') {
    const b=node('button',cls,label);
    b.type='button';
    b.addEventListener('click',action);
    return b;
  }
  function paragraph(item) {
    const p=node('p','tw-p',item.text);
    p.dataset.twField=item.field;
    Object.assign(p.style,{paddingTop:pt(item.before),paddingBottom:pt(item.after),
      paddingLeft:pt(item.left),textIndent:item.indent+'em',textAlign:item.align,
      lineHeight:pt(item.line),fontSize:item.size+'pt'});
    return p;
  }
  // Only flag a measured final single character. Never trim, change tracking or rewrite a draft.
  function shortTail(p) {
    const text=p.textContent;
    if (!p.firstChild||!document.createRange) return false;
    const end=/(\p{Unified_Ideograph})(\p{Unified_Ideograph})[。！？」』）]*$/u.exec(text);
    if (!end) return false;
    const r=document.createRange(),mid=end.index+end[1].length;
    r.setStart(p.firstChild,end.index); r.setEnd(p.firstChild,mid);
    const prev=r.getBoundingClientRect().top;
    r.setStart(p.firstChild,mid);r.setEnd(p.firstChild,mid+end[2].length);
    return r.getBoundingClientRect().top-prev>8;
  }
  function sheet(m,first) {
    const page=node('section','tw-sheet'),mark=node('div','tw-bind');
    mark.setAttribute('aria-hidden','true');
    for (const s of '裝訂線') mark.append(node('span','',s));
    page.append(mark);
    if (first) {
      const info=node('div','tw-archive');
      info.style.width=pt(m.archiveWidth);
      for (const [i,text] of m.archive.entries()) {
        const row=node('div','',(i?'保存年限：':'檔　　號：')+text);
        row.dataset.twField=i?'retention':'fileNo';
        if (!i) row.style.paddingBottom=pt(m.archiveGap);
        info.append(row);
      }
      page.append(info);
    }
    page.append(node('div','tw-body'),node('div','tw-foot'));
    return page;
  }
  // Measure only within this component. The editor and the printed copy share the same page nodes.
  function paginate(host,m) {
    const probe=node('div','tw-probe');
    host.style.setProperty('--tw-east','"'+m.family+'"');
    const rows=m.items.map(paragraph);
    probe.append(...rows);
    host.append(probe);
    try {
      if (!probe.offsetWidth) return 0;
      const height=m.geo.height/15-0.75;
      const boxes=rows.map(el=>el.getBoundingClientRect().height);
      const last=rows.findIndex((p,i)=>['subject','explanation','actions'].includes(m.items[i].field)
        && boxes[i]>(m.items[i].line*1.5+m.items[i].before+m.items[i].after)/15 && shortTail(p));
      host.dataset.twTail=last>=0?m.items[last].field:'';
      const pages=[];
      let current, remaining;
      function next() {
        const page=sheet(m,pages.length===0);
        pages.push(page);
        current=page.querySelector('.tw-body');
        remaining=height;
      }
      next();
      const segmenter=typeof Intl.Segmenter==='function'&&new Intl.Segmenter('zh-TW',{granularity:'grapheme'});
      for (let i=0;i<rows.length;i++) {
        const item=m.items[i];
        let group=boxes[i];
        for (let j=i;m.items[j].keep&&j+1<rows.length&&group<=height;j++) group+=boxes[j+1];
        if ((group<=height&&group>remaining) || (item.keep&&boxes[i]+(boxes[i+1]||0)>remaining&&
            boxes[i]+(boxes[i+1]||0)<=height)) next();
        if (boxes[i]<=height) {
          if (boxes[i]>remaining) next();
          current.append(rows[i]);
          remaining-=boxes[i];
          continue;
        }
        // Very long single paragraphs must never be clipped. Split at grapheme boundaries,
        // preserving every character, the continuation indent and the final spacing.
        const chars=segmenter?Array.from(segmenter.segment(item.text),s=>s.segment):Array.from(item.text);
        let pos=0;
        const test=rows[i];
        while (pos<chars.length) {
          if (remaining<(item.line*2+(pos?0:item.before))/15) next();
          if (pos) Object.assign(test.style,{paddingTop:'0',textIndent:'0'});
          let lo=pos,hi=Math.min(chars.length,pos+4096);
          while (lo<hi) {
            const mid=Math.ceil((lo+hi)/2);
            test.textContent=chars.slice(pos,mid).join('');
            test.style.paddingBottom=mid===chars.length?pt(item.after):'0';
            if (test.getBoundingClientRect().height<=remaining) lo=mid;
            else hi=mid-1;
          }
          if (lo===pos) throw Error('版面不足，請檢查目前欄位。');
          while (lo>pos+1 && lo<chars.length && /[，、。；：！？）》」』]/.test(chars[lo])) lo--;
          const piece={...item,text:chars.slice(pos,lo).join(''),before:pos?0:item.before,
            indent:pos?0:item.indent,after:lo===chars.length?item.after:0};
          const row=paragraph(piece);
          probe.append(row);
          remaining-=row.getBoundingClientRect().height;
          current.append(row);
          pos=lo;
          if (pos<chars.length) next();
        }
      }
      pages.forEach((p,i)=>{
        p.setAttribute('aria-label','第'+(i+1)+'頁');
        p.querySelector('.tw-foot').textContent='第'+(i+1)+'頁，共'+pages.length+'頁';
      });
      host.querySelector('.tw-pages').replaceChildren(...pages);
      return pages.length;
    } finally {probe.remove();}
  }
  function target(platform) {
    if (/Mac|iPhone|iPad/i.test(platform)) return 'BiauKaiTC';
    if (/Linux/i.test(platform)) return 'TW-Kai';
    return 'DFKai-SB';
  }
  async function checkFace(face) {
    if (typeof FontFace!=='function') return tw.facePlan(null,face);
    // Explicit click only. No OS inventory, no persistent identifiers and no telemetry.
    const allowed=[face,'Times New Roman'];
    const visible=(await Promise.all(allowed.map(async name=>{
      try { await new FontFace('TWLocalCheck','local("'+name+'")').load();return name; }
      catch { return null; }
    }))).filter(Boolean);
    return tw.facePlan(visible.length?visible:null,face);
  }
  function download(name,blob) {
    const a=node('a'),url=URL.createObjectURL(blob);
    a.download=name;
    a.href=url;
    document.body.append(a);
    try {a.click();} finally {a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  }
  const sharedLocale=()=>typeof letterLocale!=='undefined'?letterLocale:null;
  // Use the host's regional identity, never its generic business-letter typography or calendar.
  function entry(ui='auto',api=sharedLocale()) {
    const profile=api?.profile?.(tw.lang,tw.region);
    if (profile && (profile.document!==tw.locale||profile.region!==tw.region||
        profile.paper!==tw.paper||profile.word?.eastAsia!==tw.lang))
      throw new RangeError('共用語言設定與公函地區不符。');
    const resolved=api?.resolve?.({ui,document:tw.lang,region:tw.region,paper:'auto'});
    const language=resolved?.ui||(ui==='auto'?tw.locale:ui);
    const label=api?.templateName?.(tw.id,language);
    // A catalog that predates this template returns the unmodified ID.
    const fallback=/^en(?:-|$)/i.test(language)?'Official letter (TW)':
      /^pt(?:-|$)/i.test(language)?'Ofício (TW)':
      /^zh-(?:Hans|CN)(?:-|$)/i.test(language)?'公函（台湾地区）':'公函（臺灣地區）';
    const catalogued=typeof label==='string'&&label.trim()!==''&&label.trim()!==tw.id;
    return Object.freeze({id:tw.id,ui:language,catalogued,label:catalogued?label:fallback,
      document:tw.locale,region:tw.region,paper:tw.paper});
  }
  function mount(root,options={}) {
    const host=node('div','tw-letter');
    host.lang=tw.lang;
    const single=options.standalone===true;
    const state=options.fields?JSON.parse(tw.serialize(options.fields)).fields:tw.init();
    const controls=new Map();
    let dirty=false,alive=true,serial=0,revision=0,draw=0,count=0;
    const bar=node('div','tw-bar'),title=node('div','tw-brand');
    const symbol=node('span','tw-symbol');
    symbol.setAttribute('aria-hidden','true');
    const name=node('h1','',options.label||'公函編輯');
    title.append(symbol,name);
    const variant=node('select','tw-variant');
    variant.setAttribute('aria-label','地區及製作方式');
    for (const mode of ['紙本函','電子發文函']) variant.add(new Option('臺灣地區 · '+mode,mode));
    variant.value=state.channel;
    const actions=node('div','tw-actions'),panel=node('div','tw-panel'),grid=node('div','tw-grid');
    const canvas=node('div','tw-canvas'),tools=node('div','tw-tools'),view=node('div','tw-view');
    const pages=node('div','tw-pages'),n=node('span','tw-count'),zoom=node('select','tw-zoom');
    zoom.setAttribute('aria-label','預覽縮放');
    for (const [k,v] of [['適合寬度','fit'],['75%','0.75'],['100%','1'],['125%','1.25']]) zoom.add(new Option(k,v));
    const tail=button('檢查孤字',()=>reveal(host.dataset.twTail),'tw-tail');
    tail.title='預覽的末行可能只有一個字。可自行調整文字或以 Word 核對。';
    tail.hidden=true;
    const status=node('div','tw-status');
    status.setAttribute('role','status');
    const diagnostics=node('div','tw-notes'),notice=node('div','tw-note');
    const face=node('select','tw-face');
    face.setAttribute('aria-label','Word 中文字型');
    for (const [value,label] of [['BiauKaiTC','Mac 標楷體・繁'],['DFKai-SB','Windows 標楷體'],['TW-Kai','Linux TW-Kai']]) {
      face.add(new Option(label,value));
    }
    face.value=target(options.platform||navigator.platform||'');
    function fontNotice() {
      notice.textContent='Word 指定 '+face.value+' 及 Times New Roman，不嵌入字型。若有替代，請重核字形與分頁。';
    }
    fontNotice();
    const verify=button('檢查字型',async()=>{
      const selected=face.value;
      const result=await checkFace(selected);
      if (!alive || selected!==face.value) return;
      const text={unknown:'環境無法確認指定字型，可能未安裝或不可見。',available:'指定字型可用，仍須核對個別字形。',
        missing:'找不到指定楷書或程式無法讀取，預覽可能替代。','latin-fallback':'無法確認 Times New Roman，數字或英文可能替代。'};
      notice.textContent=text[result.status]||'預覽使用替代字型，請再核對。';
    });
    const warnings=node('div','tw-warnings');
    const refs=node('details','tw-detail');
    refs.append(node('summary','','排版與使用範圍'),node('p','',
      '一般往來函，僅供擬稿。請勿處理機密文件。沒有機關信箋、印信或電子簽章功能。'));
    const sizes=node('p','','A4 直式，四邊各 25 mm。全銜 20 點、主文 16 點、一般欄 12 點、檔號及頁碼 10 點。');
    const sign=node('p');
    refs.append(sizes,sign,warnings);
    const fontLine=node('div','tw-font');
    fontLine.append(face,verify);
    const fonts=node('div','tw-font-block');
    fonts.append(fontLine,notice);
    const postal=node('p','tw-channel','電子函不列收件地址、郵遞區號及紙本署名。已填的資料仍會存入草稿。');
    const summary=node('div','tw-overview');
    summary.append(node('strong','','填寫公函'),node('span','','＊為必填欄位'));
    panel.append(summary,postal);
    function report(msg,error=false) {
      status.textContent=msg;
      status.classList.toggle('tw-error',error);
    }
    function edit(f) {
      state[f.key]=controls.get(f.key).value;
      revision++;dirty=true;
      if (f.key==='channel') variant.value=state.channel;
      report('已修改，尚未儲存草稿。');
      if (typeof options.onChange==='function') options.onChange({...state});
      schedule();
    }
    for (const [idx,section] of tw.sections.entries()) {
      const part=node('details','tw-part');
      const inner=node('div','tw-fields');
      part.open=idx<2;
      part.append(node('summary','',section),inner);
      for (const f of tw.fields.filter(f=>f.group===idx)) {
        const label=node('label','tw-field');
        const heading=node('span','tw-label',f.label+(f.required?' ＊':''));
        const control=node(['select','textarea'].includes(f.type)?f.type:'input');
        if (control.tagName==='INPUT') control.type=f.type;
        if (f.options) f.options.forEach(x=>control.add(new Option(x,x)));
        else {control.maxLength=f.max;control.autocomplete='off';}
        if (f.type==='textarea') control.rows=f.max>10000?4:f.key==='subject'?3:2;
        control.name=f.key;
        control.value=state[f.key];
        control.required=f.required;
        control.setAttribute('aria-label',f.label);
        control.addEventListener('input',e=>{if(!e.isComposing)edit(f);});
        control.addEventListener('compositionend',()=>{if (state[f.key]!==control.value) edit(f);});
        controls.set(f.key,control);
        label.append(heading,control);
        if (f.type==='date') {
          control.min='1912-01-01';control.max='9999-12-31';
          const setToday=button('今天',e=>{e.preventDefault();control.value=tw.today();edit(f);},'tw-today');
          label.append(setToday);
        }
        if (f.help) label.append(node('small','',f.help));
        if (['speed','channel','fileNo','retention'].includes(f.key))
          label.classList.add('tw-half');
        inner.append(label);
      }
      panel.append(part);
    }
    const api=options.localeAPI||sharedLocale();
    function setUI(ui='auto') {
      if (!alive) return;
      const info=entry(ui,api);
      // Only let the shared label refresher own a real, non-custom catalog title.
      if (!options.label&&info.catalogued) name.dataset.laTemplate=tw.id;
      else delete name.dataset.laTemplate;
      if (!options.label||options.label===tw.id) {
        name.lang=info.ui;
        name.textContent=info.label;
      }
    }
    if (api||options.ui||options.label===tw.id) setUI(options.ui);
    function scale() {
      const width=pages.firstElementChild?.offsetWidth||794;
      const fit=Math.min(1.12,Math.max(0.15,(view.clientWidth-46)/width));
      pages.style.zoom=zoom.value==='fit'?String(fit):zoom.value;
    }
    function reveal(key) {
      const control=controls.get(key);
      if (!control) return;
      control.closest('details').open=true;
      control.focus({preventScroll:true});
      control.scrollIntoView({block:'nearest'});
    }
    function refresh() {
      if (draw) {cancelAnimationFrame(draw);draw=0;}
      if (!alive) return false;
      try {
        postal.hidden=state.channel!=='電子發文函';
        for (const key of ['postcode','destination','signature']) controls.get(key).disabled=!postal.hidden;
        const out=tw.prepare(state,{face:face.value,strict:false});
        count=paginate(host,out.m);
        if (!count) throw Error('預覽區尚未顯示。');
        sign.textContent=out.signatureNote;
        const notes=out.warnings.filter(text=>count>1||!text.startsWith('紙本如超過'));
        warnings.replaceChildren(...notes.map(text=>node('p','',text)));
        n.textContent=count+' 頁';
        tail.hidden=!host.dataset.twTail;
        scale();
        return true;
      } catch (e) {
        count=0;tail.hidden=true;n.textContent='無法預覽';
        pages.replaceChildren();
        report(e.message,true);
        return false;
      }
    }
    function schedule() {
      if (!draw&&alive) draw=requestAnimationFrame(refresh);
    }
    function complete() {
      const {errors}=tw.check(state);
      if (!errors.length) return true;
      reveal(errors[0].field);
      report(errors[0].message,true);
      return false;
    }
    function change(data,unsaved=false) {
      const d=JSON.parse(tw.serialize(data)).fields;
      Object.assign(state,d);
      for (const [k,c] of controls) c.value=state[k];
      variant.value=d.channel;
      revision++;dirty=unsaved;
      view.scrollTop=panel.scrollTop=0;
      if (typeof options.onChange==='function') options.onChange({...state});
      schedule();
    }
    async function replace(data,feedback,unsaved=false,at=revision) {
      const confirmEdit=options.confirmReplace||(single?()=>window.confirm('目前修改尚未儲存，確定要換稿嗎？'):null);
      if (!alive||at!==revision) return report('讀取期間已修改內容，保留目前草稿。',true);
      if (dirty && !(confirmEdit && await confirmEdit())) return report('已保留目前草稿。');
      if (!alive||at!==revision) return;
      change(data,unsaved);
      report(feedback);
    }
    const input=node('input');
    input.type='file';input.accept='.json,application/json';input.hidden=true;
    input.addEventListener('change',async()=>{
      const file=input.files[0],at=revision;
      input.value='';
      if (!file) return;
      try {
        if (file.size>300000) throw Error('草稿超過300 KB，未載入。');
        const data=tw.readDraft(await file.text());
        await replace(data,'已開啟草稿。',false,at);
      } catch (e) {report(e instanceof SyntaxError?'無法讀取這份公函草稿。':e.message,true);}
    });
    const saveFile=options.onSave||(single?download:null),printPages=options.onPrint||(single?()=>window.print():null);
    async function output(kind) {
      const at=revision,job=++serial;
      let log;
      try {
        if (kind!=='draft' && !complete()) return;
        if (kind==='pdf') {
          if (!printPages) throw Error('目前環境不支援列印，請先儲存 Word。');
          if (document.fonts) await document.fonts.ready;
          if (!alive||at!==revision||job!==serial||!refresh()) return;
          report('請選 A4、100% 及無邊界，關閉瀏覽器頁首及頁尾，再另存 PDF。');
          await printPages(pages,{paper:tw.paper,count});
          return;
        }
        if (!saveFile) throw Error('目前環境未連接儲存功能。');
        const word=kind==='docx',filename='公函-'+(state.date||'草稿')+(word?'.docx':'.tw-letter.json');
        if (word) log=globalThis.letterLog?.operation?.('REGION_BUILD','web','pack');
        const file=word?await tw.docx({...state},{face:face.value}):
          new Blob([tw.serialize(state)],{type:'application/json;charset=utf-8'});
        log?.ok();
        if (!alive||at!==revision||job!==serial) return;
        const result=await saveFile(filename,file);
        if (!alive||at!==revision||job!==serial) return;
        if (result===false) return report('已取消，內容保留。');
        // Only a native host can acknowledge a successful write. Browser downloads can be cancelled.
        if (!word&&result===true) dirty=false;
        report(result===true?'已儲存 '+filename:'已請求下載 '+filename+'，請確認檔案已存妥。');
      } catch (e) {log?.fail();report(e.message||'無法輸出，請先保留草稿。',true);}
    }
    const word=button('匯出 Word',()=>output('docx'),'tw-primary');
    const pdf=button('列印 / PDF',()=>output('pdf'));
    const draft=button('儲存草稿',()=>output('draft'));
    word.disabled=!tw.wordAvailable()||!saveFile;
    pdf.disabled=!printPages;
    draft.disabled=!saveFile;
    const gaps=[];
    if (!tw.wordAvailable()) gaps.push('缺少共用 Word 引擎');
    if (!saveFile) gaps.push('未接上儲存功能');
    if (!printPages) gaps.push('未接上列印功能');
    if (gaps.length) diagnostics.append(node('p','tw-error',gaps.join('、')+'。'));
    actions.append(button('新稿',()=>replace(tw.init(),'已建立空白公函。')),
      button('載入範例',()=>replace(tw.sample(),'這是虛構範例，請勿直接發文。',true)),
      button('開啟草稿',()=>input.click()),input,draft,pdf,word);
    variant.addEventListener('change',()=>{
      controls.get('channel').value=variant.value;
      edit({key:'channel'});
    });
    face.addEventListener('change',()=>{serial++;fontNotice();schedule();});
    zoom.addEventListener('change',scale);
    pages.addEventListener('click',e=>{
      if (!window.getSelection()?.isCollapsed) return;
      const key=e.target.closest('[data-tw-field]')?.dataset.twField;
      if (key) reveal(key);
    });
    bar.append(title,variant,actions);
    diagnostics.append(status);
    panel.append(fonts,refs);
    const titleLine=node('div','tw-document');
    titleLine.append(node('strong','','版面預覽'),node('span','','A4 直式'),n);
    tools.append(titleLine,tail,node('span','tw-hint','點選內文可回到對應欄位'),zoom);
    view.append(pages);
    canvas.append(tools,view);
    grid.append(panel,canvas);
    host.append(bar,grid,diagnostics);
    root.replaceChildren(host);
    const resize=typeof ResizeObserver==='function'?new ResizeObserver(()=>{
      if (!count&&view.offsetWidth) schedule();else scale();
    }):null;
    resize?.observe(view);
    window.addEventListener('resize',scale);
    const beforePrint=()=>{if (single && draw && !matchMedia('print').matches) refresh();};
    const protect=e=>{if (single&&dirty) {e.preventDefault();e.returnValue='';}};
    if (single) {
      window.addEventListener('beforeprint',beforePrint);
      window.addEventListener('beforeunload',protect);
    }
    report('本機擬稿，不會傳送資料。可載入範例或填寫空白函。');
    refresh();
    document.fonts?.ready.then(schedule);
    return Object.freeze({get:()=>({...state}),isDirty:()=>dirty,
      set:data=>change(data),refresh,setUI,
      dispose(){
        alive=false;serial++;
        if (draw) cancelAnimationFrame(draw);
        resize?.disconnect();window.removeEventListener('resize',scale);
        if (single) {window.removeEventListener('beforeprint',beforePrint);window.removeEventListener('beforeunload',protect);}
        host.remove();
      }});
  }
  return Object.freeze({entry,mount,paginate});
})();
if (typeof module!=='undefined'&&module.exports) module.exports=letterZhTWUI;
