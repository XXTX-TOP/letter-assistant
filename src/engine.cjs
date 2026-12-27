// Offline entrypoint for Project Office. The caller supplies data only, never executable template paths.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const tools = require('./letter.js');
const makeDocx = require('./docx.js');
const songFace = require('./song-face.js');
const pair = require('./paired-output.cjs');

// The paired CLI output needs the publication controls and custom
// properties that its independent Word reader verifies after saving.
let publications;
function prepare(input){
  if(input?.format!=='project-document/v1')return tools.prepare(input);
  const docs=require('./project.js');
  if(input.kind!==docs.dispatch.kind)return docs.prepare(input);
  publications||=docs.createProjectDocs(require('./dispatch-notice.js'));
  return publications.prepare(input);
}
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
async function render(input,dir,{portable=false,blankForm=false,wordFonts='draft'}={}) {
  const {d,m}=blankForm?require('./project.js').emptyForm(input):prepare(input);
  if(!['draft','full','subset','none'].includes(wordFonts))throw Error('Word 字体模式须为 draft、full、subset 或 none');
  if(wordFonts!=='draft'){
    m.embed=d.embed=wordFonts!=='none';
    if(wordFonts==='subset')m.subsetFonts=true;
  }
  const read=file=>fs.readFileSync(path.join(__dirname,file));
  const fang=d.embed&&!portable?personalFont(require('./font-library.js').get('fang')):null;
  const fixed={logo:'logo.jpg',backdrop:'assets/lift-paper.png',request:'assets/request-brand.jpg',
    record:'assets/record-brand.png',key:'assets/record-key.png',job:'assets/contract-job.jpg',
    service:'assets/contract-service.jpg',watermark:'assets/contract-watermark.jpg'};
  const art=makeDocx.artwork(m,name=>{
    const path=fixed[name];
    return path?{type:path.endsWith('.png')?'image/png':'image/jpeg',bytes:read(path)}:require('./assets/brand-vectors.json')[name];
  });
  const write=makeDocx(tools,{
    inspect:entries=>pair.inspect(entries,m,d),
    art,hasOriginalFang:()=>!!fang,
    projectWriter:m.project?require('./project-docx.js'):null,
    extra:require('./extra.json'),footerXml:read('footer.xml').toString('utf8'),
    readExtraFont:portable?undefined:row=>row.id==='fang'?fang:personalFont(row),
    readSubsetProgram:()=>read('vendor/harfbuzz-subset.wasm'),
    readFont:i=>read(i?'../fonts/Song.ttf':'../fonts/LetterFang.ttf'),
  });
  const song=d.embed&&!portable?localSong():null;
  const blob=await write(m,song);
  pair.publish(dir,Buffer.from(await blob.arrayBuffer()),Buffer.from(JSON.stringify(d)));
  return {number:m.no,date:m.assessment?m.date:d.date,signDate:d.signDate,embedded:d.embed,wordFonts:m.subsetFonts?'subset':d.embed?'full':'none',bytes:blob.size,secondFont:d.embed?(song?'SimSun':'Letter Song'):null};
}
if(require.main===module) {
  (async()=>{
    if(process.argv.length!==3)throw Error('用法 node src/engine.cjs 空目录 < 内容.json');
    const report=await render(JSON.parse(fs.readFileSync(0,'utf8')),process.argv[2],{wordFonts:process.env.LETTER_WORD_FONTS});
    console.log(JSON.stringify(report));
  })().catch(e=>{console.error(e.message || '无效的函件草稿');process.exitCode=1});
}
module.exports={prepare,render};
