// Offline entrypoint for Project Office. The caller supplies data only, never executable template paths.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const tools = require('./letter.js');
const makeDocx = require('./docx.js');
const songFace = require('./song-face.js');
const pair = require('./paired-output.cjs');

const prepare=input=>input?.format==='project-document/v1'?require('./project.js').prepare(input):tools.prepare(input);
function personalFont(row){
  if(!row||!require('./font-library.js').editable(row))return null;
  const support=process.platform==='darwin'?path.join(os.homedir(),'Library/Application Support'):
    process.platform==='win32'?process.env.LOCALAPPDATA:path.join(os.homedir(),'.local/share');
  if(!support)return null;
  const file=path.join(support,'com.xxtx.letter-assistant','Fonts.noindex',row.sha);
  try{
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.size!==row.bytes)return null;
    const bytes=fs.readFileSync(file);
    if(require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==row.sha)return null;
    return row.source==='simsun.ttc'?songFace(new Uint8Array(bytes),row.part):new Uint8Array(bytes);
  }catch{return null}
}
function localSong() {
  const candidates = [
    '/Applications/Microsoft Word.app/Contents/Resources/DFonts/Simsun.ttc',
    path.join(os.homedir(),'Library/Fonts/simsun.ttc'), '/Library/Fonts/simsun.ttc'
  ];
  if (process.platform==='win32') candidates.unshift(path.join(process.env.WINDIR || 'C:/Windows','Fonts/simsun.ttc'));
  for (const file of candidates) {
    try {
      if (fs.statSync(file).size<=50000000) return songFace(new Uint8Array(fs.readFileSync(file)));
    } catch { /* Absent or embedding not permitted. Try the next font. */ }
  }
  return null;
}
async function render(input,dir,{portable=false,blankForm=false}={}) {
  const {d,m}=blankForm?require('./project.js').emptyForm(input):prepare(input);
  const read=file=>fs.readFileSync(path.join(__dirname,file));
  const fang=d.embed&&!portable?personalFont(require('./font-library.js').get('fang')):null;
  const write=makeDocx(tools,{
    inspect:entries=>pair.inspect(entries,m),
    hasOriginalFang:()=>!!fang,
    brandVectors:require('./assets/brand-vectors.json'),
    liftPaper:()=>'data:image/png;base64,'+read('assets/lift-paper.png').toString('base64'),
    projectWriter:m.project?require('./project-docx.js'):null,
    contractImages:m.contract?Object.fromEntries(['service','job','watermark'].filter(k=>k==='watermark'?m.header.watermark:m.header.branding&&(k==='service')===(m.contract==='service')).map(k=>[k,'data:image/jpeg;base64,'+read('assets/contract-'+k+'.jpg').toString('base64')])):null,
    requestLogo:(m.request||m.formCode||m.interview||m.assessment)&&m.header.branding?'data:image/jpeg;base64,'+read('assets/request-brand.jpg').toString('base64'):null,
    recordLogos:m.record?['brand','key'].map(key=>'data:image/png;base64,'+read('assets/record-'+key+'.png').toString('base64')):null,
    logo:'data:image/jpeg;base64,'+read('logo.jpg').toString('base64'),
    extra:require('./extra.json'),footerXml:read('footer.xml').toString('utf8'),
    readExtraFont:portable?undefined:row=>row.id==='fang'?fang:personalFont(row),
    readFont:i=>new Uint8Array(read(i?'../fonts/Song.ttf':'../fonts/LetterFang.ttf')),
  });
  const song=d.embed&&!portable?localSong():null;
  const blob=await write(m,song);
  pair.publish(dir,Buffer.from(await blob.arrayBuffer()),Buffer.from(JSON.stringify(d)));
  return {number:m.no,date:m.assessment?m.date:d.date,signDate:d.signDate,embedded:d.embed,secondFont:d.embed?(song?'SimSun':'Letter Song'):null};
}
if(require.main===module) {
  (async()=>{
    if(process.argv.length!==3)throw Error('用法 node src/engine.cjs 空目录 < 内容.json');
    const report=await render(JSON.parse(fs.readFileSync(0,'utf8')),process.argv[2]);
    console.log(JSON.stringify(report));
  })().catch(e=>{console.error(e.message || '无效的函件草稿');process.exitCode=1});
}
module.exports={prepare,render};
