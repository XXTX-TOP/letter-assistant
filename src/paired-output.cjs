'use strict';
// Node-only output path. A consumer must never see a completed Word with a
// stale or missing draft. Publish the whole verified directory in one rename.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {esc,levels}=require('./letter.js');

function requireValue(ok,field){
  if(!ok)throw Error('成品复核失败，请核对'+field);
}

// This gate consumes only the writer's own XML, never arbitrary imported XML.
// Compare ordered paragraphs, including table cells. Run boundaries used for
// bold or red text must not affect comparison. Independent saved-file checks
// in scripts/verify.py use a namespace-aware parser.
function inspect(entries,m){
  const files=new Map(entries),xml=files.get('word/document.xml');
  requireValue(files.size===entries.length&&xml&&xml.endsWith('</w:document>')&&files.has('_rels/.rels'),'Word 部件');
  if(m.project&&!m.assessment&&m.kind!=='户内整改日报')return;
  const paragraphs=xml.matchAll(/<w:p>([\s\S]*?)<\/w:p>/g);
  function expect(value,field,pictures=0){
    const next=paragraphs.next();
    requireValue(!next.done,field);
    if(!m.project)requireValue((next.value[1].match(/<a:blip /g)||[]).length===pictures,'图片位置（'+field+'）');
    const tokens=next.value[1].matchAll(/<w:t [^>]*>([^<]*)<\/w:t>|<w:(br|tab)\/>/g);
    let actual='';
    for(const [,text,sep]of tokens)actual+=sep?(sep==='br'?'\n':'\t'):text;
    requireValue(actual===esc(value),field);
  }
  if(m.assessment){
    requireValue((xml.match(/<w:tbl>/g)||[]).length===2,'考核单存根和回执');
    const head=files.get('word/header1.xml')||'';
    requireValue(head.includes(esc('文件编号：'+m.header.code))&&head.includes(esc('生效时间：'+m.header.effective)),'考核单页眉');
    for(const block of m.items){
      if(block.type==='p')expect(block.text,'双联标题、日期和签批');
      else for(const row of block.rows)for(const cell of row.cells)for(const line of cell.paras)expect(line.text,'双联表格内容');
    }
    requireValue(paragraphs.next().done,'双联表末尾多余内容');
    return;
  }
  if(m.project){
    for(const block of m.items){
      if(block.type==='p')expect(block.text,'日报正文与统计');
      else{
        requireValue(block.rateGrid&&block.type==='grid','单位工种表');
        for(const row of block.rows)for(const cell of row)expect(cell,'单位工种表格和小计');
        expect('','表格间距');
      }
    }
    requireValue(paragraphs.next().done,'日报末尾多余内容');
    return;
  }
  expect('','标识位置',1);
  expect('工作联系函','标题');
  const level=levels.map(l=>(l===m.level?'☑':'□')+l+' ').join('');
  expect('文件编号:'+m.no+'\t紧急程度：'+level+'\t发文时间'+m.stamp,'编号、紧急程度和发文日期');
  for(const row of m.rows)for(const cell of row)for(const line of cell.split('\n'))expect(line,'收发文表格');
  expect(m.subjectLines.join('\n'),'主题');
  expect(m.greeting,'主送');
  for(const line of m.body)expect(line,'正文顺序');
  const blips=xml.matchAll(/<a:blip r:embed="rId(\d+)"/g);
  // A correctly named part is not enough. Word follows the relationship,
  // so check its target even when the package still has both original images.
  const links=files.get('word/_rels/document.xml.rels')||'';
  const ids=links.match(/ Id="[^"]+"/g)||[];
  requireValue(new Set(ids).size===ids.length,'重复的部件关系');
  function image(id,ext){
    const target='media/image'+id+'.'+ext;
    requireValue(links.includes('<Relationship Id="rId'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="'+target+'"/>'),'图片关系');
    return files.get('word/'+target);
  }
  requireValue(blips.next().value?.[1]==='4'&&image('4','jpeg'),'页首标识');
  for(const b of m.blocks){
    const photo='  '.repeat(Math.max(0,b.pics.length-1));
    for(const pic of b.pics){
      const id=blips.next().value?.[1],ext=pic.url.startsWith('data:image/png;')?'png':'jpeg';
      const data=image(id,ext);
      requireValue(data&&createHash('sha256').update(data).digest().equals(
        createHash('sha256').update(pic.url.slice(pic.url.indexOf(',')+1),'base64').digest()),'图片内容和顺序');
    }
    if(b.kind==='photo'){
      expect(photo,'照片',b.pics.length);
      if(b.caption)expect(b.caption,'图注');
    }else{
      for(const value of ['','专业：',b.trade,'图纸名称：',b.drawing,'图纸点位',b.place])expect(value,'点位表');
      if(b.pics.length)expect(photo,'点位表',b.pics.length);
      expect('问题：'+b.problem,'点位问题');
      expect('建议：'+b.advice,'点位建议');
    }
  }
  if(m.closing)expect(m.closing,'结语');
  for(const line of m.attachments)expect(line,'附件顺序');
  expect(m.sign.join('\n'),'落款和日期');
  requireValue(paragraphs.next().done&&blips.next().done,'文末多余内容');
}

function emptyTarget(dir){
  const current=fs.lstatSync(dir,{throwIfNoEntry:false});
  if(!current)return false;
  if(!current.isDirectory()||fs.readdirSync(dir).length)throw Error('请使用新输出目录，原有文件已保留');
  return true;
}
function write(file,data){
  const fd=fs.openSync(file,'wx',0o600);
  try{fs.writeFileSync(fd,data);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
// Reopen both staged files after the last write. Compare in bounded chunks
// so the readback does not duplicate large images or entire font buffers.
function compare(file,bytes,buf){
  const fd=fs.openSync(file,'r');
  try{
    requireValue(fs.fstatSync(fd).size===bytes.length,path.basename(file));
    for(let at=0;at<bytes.length;){
      const n=fs.readSync(fd,buf,0,Math.min(bytes.length-at,buf.length),null);
      requireValue(n>0&&buf.subarray(0,n).equals(bytes.subarray(at,at+n)),path.basename(file));
      at+=n;
    }
  }finally{fs.closeSync(fd)}
}
function publish(dir,word,draft){
  const out=path.resolve(dir),parent=path.dirname(out);
  if(out===parent||out===process.cwd())throw Error('请指定新的输出子目录');
  fs.mkdirSync(parent,{recursive:true});
  emptyTarget(out);
  const stage=fs.mkdtempSync(path.join(parent,'.letter-pair-'));
  const a=path.join(stage,'letter.docx'),b=path.join(stage,'draft.json');
  let removedEmpty=false,done=false;
  try{
    write(a,word);
    write(b,draft);
    const buf=Buffer.allocUnsafe(128*1024);
    compare(a,word,buf);
    compare(b,draft,buf);
    // POSIX replaces an empty directory atomically. Windows requires an
    // absent destination. Never remove or overwrite an existing file.
    if(emptyTarget(out)&&process.platform==='win32'){
      fs.rmdirSync(out);
      removedEmpty=true;
    }
    fs.renameSync(stage,out);
    done=true;
  }finally{
    if(!done){
      for(const name of [a,b])try{fs.unlinkSync(name)}catch{}
      try{fs.rmdirSync(stage)}catch{}
      if(removedEmpty)try{fs.mkdirSync(out,{mode:0o700})}catch{}
    }
  }
}
module.exports={inspect,publish};
