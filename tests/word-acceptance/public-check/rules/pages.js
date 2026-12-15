'use strict';
const {GB,LETTER,field,list,hash,integer,compact,PRESERVE} = require('./common');

const pagination = '本次逐页核对约定 · 同一文档、同一版式引擎';
const sealBasis = GB+'7.3.5.1、7.3.5.5（人工核对章位）';

function footerPlan(c) {
  const plan = c.doc.footer;
  if (!plan || c.doc.footerPolicy === 'custom') return;
  const slot = field('footer',JSON.stringify(plan));
  const main = plan.footers?.default;
  const basis = c.official ? GB+'7.5（常规页码）' : LETTER+' · 第几页共几页';
  const required = c.official ? ['PAGE'] : ['PAGE','NUMPAGES'];
  if (!required.every(key=>main?.fields?.includes(key)))
    c.difference('footer.fields',slot,required.join('、'),basis,'缺少动态页码域，域存在也不能证明实际页数',main?.fields?.join('、') || '未见默认页脚域');
  if (!c.official) return;
  const even = plan.footers?.even;
  const standard = (p,side)=>p?.align?.length===1 && p.align[0]===side;
  if (!plan.evenAndOdd || !standard(main,'right') || !standard(even,'left') || !even?.fields?.includes('PAGE'))
    c.manual('footer.parity',slot,'核对奇偶页切换及单页靠右、双页靠左的页码',basis,'当前页脚定义未体现常规奇偶页布局',
      '默认 '+(main?.align?.join('/')||'未知')+'，偶数页 '+(even?.align?.join('/')||'未单设'));
  const sizes = [...new Set([...(main?.halfPoints||[]),...(even?.halfPoints||[])])];
  if (!sizes.length) c.unknown('footer.sizeUnknown',slot,'核对样式继承后的实际字号',basis,'未见页脚直接字号');
  else if (sizes.length !== 1 || sizes[0] !== 28)
    c.manual('footer.size',slot,'核对四号页码（常用 14 磅）',basis,'页脚存在其他字号，需复核实际数字样式',sizes.map(v=>v/2+' 磅').join('、'));
}

function checkLabels(c,e,valid) {
  if (c.doc.footerPolicy === 'custom') return;
  const basis = c.official ? GB+'7.5（普通版式）' : LETTER;
  const labels = list(e.labels,'evidence.labels');
  const seen = new Set();
  for (const [i, label] of labels.entries()) {
    const page = label.page;
    if (!valid(page) || seen.has(page)) {
      c.unknown('pages.labelIndex',field('evidence.labels['+i+']',String(page)),'按物理页逐页核对',pagination,'页码位置无效或重复');
      continue;
    }
    seen.add(page);
    const expected = c.official ? '— '+page+' —' : '第 '+page+' 页 共 '+e.count+' 页';
    const slot = field('evidence.labels['+i+']',label);
    if (label.exempt === true && !slot.value) continue;
    if (!slot.seen) c.unknown('pages.labelUnknown',slot,'读取本页页码',pagination,'没有该页的文字记录');
    else if (compact(slot.value)!==compact(expected))
      c.difference('pages.label',slot,expected,basis,'渲染页码与页序或总页数不符');
    if (c.official && label.align && label.align !== (page%2?'right':'left'))
      c.manual('pages.alignment',slot,page%2?'居右空一字':'居左空一字',basis,'核对页码在该页的位置',label.align);
  }
  if (seen.size !== e.count)
    c.unknown('pages.labelsPartial',field('evidence.labels',seen.size+'/'+e.count),'逐页读取显示的页码或适用的例外',pagination,'仅有页数不能证明每页的页码文字');
}

function checkSign(c,e,valid) {
  const sign = e.signature;
  const known = r=>r && valid(r.from) && valid(r.to) && r.to >= r.from;
  const range = (name,x)=>field(name,{paragraph:x?.paragraph,page:valid(x?.from)?x.from:undefined,
    text:known(x)?'第 '+x.from+' 至 '+x.to+' 页':'页段未核'});
  const loc = range('evidence.signature',sign);
  if (!known(sign))
    c.unknown('signature.unknown',loc,'读取署名首行至日期末行的页段',pagination,'缺少可核实的落款位置');
  else if (sign.from !== sign.to)
    c.difference('signature.split',loc,'核实署名和日期同页后重新复排',PRESERVE,'落款跨页');
  else if (valid(e.lastContentPage) && sign.from > e.lastContentPage)
    c.manual('signature.isolated',loc,'复核末段、附件说明和落款能否同页',pagination,'落款与末段或附件说明分离');
  if (!c.official || !c.doc.sealed) return;
  const seals = list(e.seals,'evidence.seals');
  const count = Math.max(1,c.doc.issuers?.length || 0);
  if (seals.length !== count)
    c.unknown('seal.inventory',field('evidence.seals',String(seals.length)),'逐一核对 '+count+' 个机关的署名和印章位置',sealBasis,'章位记录不完整或与署名数量不符');
  for (const [i,s] of seals.entries()) {
    const at = range('evidence.seals['+i+']',s);
    if (!known(s) || !known(sign)) c.unknown('seal.pages',at,'核对盖章、署名和日期的页段',sealBasis,'无法确认是否跨页');
    else if (s.from !== s.to || s.from !== sign.from || s.to !== sign.to)
      c.difference('seal.split',at,'核对章位与落款，调整留白后复排',sealBasis,'章位、署名和日期没有完整落在同一页');
    else
      c.manual('seal.position',at,'核对印章与署名、日期的覆盖关系及印章间距',sealBasis,'同页不足以证明盖章位置正确');
  }
}

function checkFlow(c,e,valid) {
  const spans = list(e.flow,'evidence.flow');
  let previous;
  for (const [i,b] of spans.entries()) {
    if (!integer(b.paragraph) || !valid(b.from) || !valid(b.to) || b.from>b.to ||
        (previous && (b.paragraph <= previous.paragraph || b.from < previous.to))) {
      c.unknown('pages.flow',field('evidence.flow['+i+']'),'核对本次逐段页段原始记录',pagination,'段落或页段顺序异常，未继续比较相邻段');
      break;
    }
    if (i===0 && c.official && b.from>1)
      c.difference('body.firstPage',field('body',{text:b.text,paragraph:b.paragraph,page:b.from}),'核查首页正文和主送位置',GB+'7.3.3','正文起始段未在首页显示');
    if (previous?.keepNext && previous.to < b.from && previous.paragraph+1 === b.paragraph)
      c.difference('pages.keepNext',field('body',{text:previous.text,paragraph:previous.paragraph,page:previous.to}),
        '让该段与第 '+b.paragraph+' 段的起始内容同页后复排','原稿段落属性 w:keepNext','带与下段同页属性的段落留在页尾');
    previous=b;
  }
  const photos = list(e.photos,'evidence.photos');
  if ((c.doc.photos?.length || 0) !== photos.length)
    c.unknown('pages.photosPartial',field('evidence.photos',String(photos.length)),'逐图读取页码并核对图注',pagination,'文内图片与分页记录数量不一致');
  for (const [i,row] of photos.entries()) {
    const at = field('photos['+i+']',{paragraph:c.doc.photos?.[i]?.paragraph,text:'图片第 '+row.image+' 页，图注第 '+row.caption+' 页'});
    if (!valid(row.image) || !valid(row.caption))
      c.unknown('pages.photoUnknown',at,'读取图片和图注的实际页码',pagination,'无法核实图文是否同页');
    else if (row.image !== row.caption)
      c.difference('pages.photoSplit',at,'核实该图片与相应图注的同页关系',pagination,'图片与图注分离');
  }
}

function comparePages(c,e) {
  if (c.doc.expected?.onlyDate!==true) return;
  const base = e.before;
  const at = field('evidence.before',base?.source);
  if (!base || base.source!==e.source || base.version!==e.version || !integer(base.count) ||
      !hash(base.docxSHA256) || base.docxSHA256!==c.doc.expected.sourceSHA256 || !hash(base.pdfSHA256) ||
      base.docxSHA256===e.docxSHA256) {
    c.unknown('pages.previous',at,'核对修改前后的文件摘要、排版引擎和版本',pagination,'未取得同一引擎的原稿页段，未跨引擎对比');
    return;
  }
  if (base.count!==e.count)
    c.difference('pages.countChanged',field('evidence.count',String(e.count)),String(base.count),PRESERVE,'只改日期后页数变化');
  const position = (span,count)=>span && integer(span.from) && integer(span.to) &&
    span.from<=span.to && span.to<=count ? span.from+'–'+span.to : null;
  const oldSign = position(base.signature,base.count), sign = position(e.signature,e.count);
  if (!oldSign) c.unknown('pages.previousSignature',at,'读取原件落款页段',pagination,'未核对原稿落款位置');
  else if (sign && sign!==oldSign)
    c.difference('pages.signatureMoved',field('evidence.signature',sign),oldSign,PRESERVE,'改期前后落款所处页段不同');
  const old = list(base.photos,'evidence.before.photos'), now = list(e.photos,'evidence.photos');
  if (old.length!==now.length || old.some(p=> !integer(p.image)||!integer(p.caption)||p.image>base.count||p.caption>base.count))
    c.unknown('pages.previousPhotos',at,'复核两版图片和图注的页段',pagination,'原稿图文位置不全或数量不同');
  else now.forEach((p,i)=>{
    if (p.image!==old[i].image || p.caption!==old[i].caption)
      c.difference('pages.photoMoved',field('evidence.photos['+i+']',p.image+' / '+p.caption),
        old[i].image+' / '+old[i].caption,PRESERVE,'改期前后图片或图注页码变化');
  });
  return base.count;
}

module.exports = function checkPages(c) {
  footerPlan(c);
  const e = c.doc.evidence;
  const loc = field('evidence',e?.source);
  const synthetic = e?.source === 'simulated';
  const supported = ['preview','word-pdf','wps-pdf','simulated'].includes(e?.source);
  if (!supported || !integer(e.count) || !synthetic &&
    (!hash(e.docxSHA256) || e.docxSHA256!==c.doc.docxSHA256 || !hash(e.pdfSHA256))) {
    c.unknown('pages.unbound',loc,'提供与本稿摘要一致的渲染记录及页数',pagination,'页证缺失、来源未知或文件不符，未作分页判断');
    return {source:'unknown',count:null};
  }
  const valid = n=>integer(n) && n<=e.count;
  checkSign(c,e,valid);
  checkLabels(c,e,valid);
  checkFlow(c,e,valid);
  // Page labels are supplied evidence, not proof of a live host or an installed add-in.
  const beforeCount = comparePages(c,e);
  return {source:e.source,count:e.count,version:e.version??null,beforeCount:beforeCount??null};
};
