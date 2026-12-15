'use strict';
const {GB,LETTER,field,list,absent,compact,hash,PRESERVE} = require('./common');

function listedName(c, item, i, many, basis) {
  const row = field('annexes.listed['+i+']',item);
  const prefix = /^附件\s*[：:]\s*/u.exec(row.value);
  const rest = row.value.slice(prefix?.[0].length || 0);
  // For a single annex, keep leading numbers in its title. A multi-item
  // list can start with a year immediately after the sequence ("1.2026年…").
  const seq = many ? /^([0-9０-９]{1,5})([.．、])\s*/u.exec(rest) : null;
  const title = rest.slice(seq?.[0].length || 0).trim();
  const suggested = (i===0?'附件：':'')+(many?(i+1)+(c.official?'.':'、'):'');
  if (absent(title)) {
    c.difference('annex.empty',row,'核对第 '+(i+1)+' 项附件名称',basis,'附件说明缺少名称');
    return '';
  }
  const wanted = suggested+title;
  if (many && (!seq || seq[1] !== String(i+1)))
    c.difference('annex.sequence',row,wanted,basis,'附件顺序号缺失、重复或不连续');
  else if (i===0 ? !prefix || !prefix[0].startsWith('附件：') : !!prefix)
    c.difference('annex.label',row,wanted,basis,'核对附件说明标签与全角冒号');
  else if (many && seq[2] !== (c.official?'.':'、'))
    c.manual('annex.marker',row,wanted,basis,'附件序号的分隔符与所选样式示例不同');
  if (c.official && /[。．.、，；,;：:！？!?]$/u.test(title))
    c.difference('annex.punctuation',row,wanted.slice(0,-1),basis,'附件名称末尾多出标点');
  return title;
}

function checkList(c) {
  const a = c.doc.annexes;
  const basis = c.official ? GB+'7.3.4、7.3.7' : LETTER+' · 对照实际随附清单';
  if (a?.listed == null) {
    c.unknown('annex.listUnknown',field('annexes.listed'),'读取附件说明或确认无附件',basis,'没有读取附件说明区');
    return;
  }
  const rows = list(a.listed,'annexes.listed');
  const names = rows.map((item,i)=>listedName(c,item,i,rows.length>1,basis));
  const files = list(a.actual,'annexes.actual');
  const complete = a.complete === true && a.actual != null;
  const here = field('annexes.actual',files.map(f=>f.text).join('、'));
  if (!complete) {
    c.unknown('annex.inventory',here,'取得全部随附目录后再核对名称和顺序',basis,'目录不完整，未把未取得的附件判为缺失',a.actual == null ? '未提供独立目录' : files.length+' 项可见');
  } else if (files.length !== rows.length) {
    c.difference('annex.count',here,'与说明列出的 '+rows.length+' 项逐个核对',basis,'说明与实际目录数量不同',files.length+' 项');
  }
  files.forEach((file,i)=>{
    const here = field('annexes.actual['+i+']',file);
    const n = file.sequence;
    if (c.official && rows.length>1 && n == null)
      c.unknown('annex.serialUnknown',here,'读取附件首页顺序号',basis,'未读到可核对的附件顺序号');
    if (complete && n != null && n !== i+1)
      c.difference('annex.order',here,String(i+1),basis,'附件首页顺序号与交付次序不一致',String(n));
    const index = complete ? i : Number.isSafeInteger(n) ? n-1 : -1;
    if (absent(here.value))
      c.unknown('annex.titleUnknown',here,'核实原件标题',basis,'请提供实际标题，文件名不作为标题');
    else if (names[index] && compact(here.value) !== compact(names[index]))
      c.difference('annex.name',here,names[index],basis,'实际附件标题与说明中的同序标题不同');
    if (c.official && file.detached === true) {
      const number = field('annexes.actual['+i+'].number',file.number);
      if (c.required(number,'分装附件文号',basis,'annex.number') && c.get('number').value &&
          number.value !== c.get('number').value)
        c.difference('annex.number',number,c.get('number').value,basis,'单独装订的附件文号与公文不同');
    }
  });
}

function checkPhotos(c) {
  const {photos,expected} = c.doc;
  const basis = PRESERVE+' · 按文内引用顺序逐项核对图片摘要和相邻图注';
  const rows = list(photos,'photos');
  const original = list(expected?.photos,'expected.photos');
  if (!rows.length && !original.length) return;
  if (photos == null || expected?.photos == null) {
    c.unknown('photo.reference',field('photos'),'取得原稿和本次图片引用清单后复核',basis,'缺少一侧图片清单，图序未核');
    return;
  }
  if (rows.length !== original.length)
    c.difference('photo.count',field('photos',String(rows.length)),String(original.length),basis,'附图总数变化');
  rows.forEach((pic,i)=>{
    const ref = original[i];
    if (!ref) return;
    const pos = 'photos['+i+']';
    const at = field(pos,{paragraph:pic.paragraph,text:pic.sha256});
    if (!hash(pic.sha256) || !hash(ref.sha256))
      c.unknown('photo.digest',at,'读取原始图片内容摘要',basis,'缺少有效的 SHA-256，不能仅凭文件名确定图序');
    else if (pic.sha256 !== ref.sha256)
      c.difference('photo.image',at,ref.sha256,basis,'第 '+(i+1)+' 幅图片的内容或顺序发生变化');
    const label = field(pos+'.caption',{paragraph:pic.captionParagraph,text:pic.caption});
    if (!label.seen || typeof ref.caption !== 'string')
      c.unknown('photo.captionUnknown',label,'确认图注与图片的对应关系',basis,'未确定图注位置');
    else if (pic.caption !== ref.caption)
      c.difference('photo.caption',label,ref.caption,basis,'同一位置的图注变化');
  });
}

module.exports = function checkAnnexes(c) {
  checkList(c);
  checkPhotos(c);
};
