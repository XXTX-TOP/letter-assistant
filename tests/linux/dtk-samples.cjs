'use strict';
// From the source tree, using Node only:
//   node tests/linux/dtk-samples.cjs                         # offline contract checks
//   node tests/linux/dtk-samples.cjs --write NEW_DIR         # synthetic inputs + checklist
//   node tests/linux/dtk-samples.cjs --check NEW_DIR SAVED   # two independently saved letters
// In the editor open each JSON, make NO edits and Save As under the same basename in
// SAVED. Reject or redirect the announcement without producing a letter. Check that
// the active letter is still intact. The TXT is another view of plain, not a backup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const {deflateSync} = require('node:zlib');
const {crc} = require('../../src/docx.js');
const letter = require('../../src/letter.js');
const docs = require('../../src/project.js');
const marks = require('../../src/marks.js');

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = d => JSON.stringify(d);
const copy = d => JSON.parse(json(d));
const file = name => name+'.草稿.json';

// Same one-colour RGB pattern as tests/linux/installed.cjs. Its canvas helper is
// inside an Electron-only test. Use the PNG layout of tests/word-fixtures.py
// with the shared DOCX CRC instead. No browser, binary assets or font files.
function picture(i) {
  const w=48+i*4,h=32+i;
  const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
  const chunk=(tag,data)=>{
    const payload=Buffer.concat([Buffer.from(tag),data]);
    return Buffer.concat([u32(data.length),payload,u32(~crc(payload)>>>0)]);
  };
  const rgb=Buffer.from([42*i,40,120]);
  const line=Buffer.concat([Buffer.of(0),Buffer.alloc(w*3,rgb)]);
  const png=Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([u32(w),u32(h),Buffer.of(8,2,0,0,0)])),
    chunk('IDAT',deflateSync(Buffer.alloc(line.length*h,line),{level:0})),
    chunk('IEND',Buffer.alloc(0))
  ]);
  return {url:'data:image/png;base64,'+png.toString('base64'),w,h};
}

function samples() {
  const base={
    version:1,org:'合成测试单位',branch:'示例分部',stem:'LH',agent:'甲',receiver:'乙',
    to:'合成收文单位',subject:'关于核对样本编号的函',level:'普通',salute:'auto',
    date:'2026-12-31',sync:true,signDate:'2026-12-31',numberYear:'',numberMonth:'',seq:'007',
    template:'legacy',mode:'both',footerMode:'standard',embed:false,blocks:[],
    body:'请核对样本编号 A-01。\n请于次日反馈核对结果。',closing:'特此函告。',attachment:''
  };
  const plain=letter.prepare(base).d;
  const blocks=['入口','通道','设备间','出口'].map((s,n)=>({
    kind:'photo',trade:'',drawing:'',place:'',problem:'',advice:'',
    caption:'图'+(n+1)+'　'+s+'（合成）',pics:[picture(n+1)]
  }));
  const body='一、核对范围\n　　点位 🟦 A-01  请保留原文 & <编号>。\n\n二、处理情况\n请逐项复查。\n请逐项复查。\n末段保留。';
  const at=body.indexOf('A-01'), repeat=body.lastIndexOf('逐项复查');
  const rich=letter.prepare({...base,subject:'关于复核四处点位的函',template:'august',footerMode:'high',
    level:'加急',salute:'zhi',numberYear:'2025',numberMonth:'09',seq:'018',sync:false,signDate:'2027-01-02',
    body,attachment:'现场记录\n复核清单',blocks,typography:{title:'sun',body:'fang'},
    marks:{
      subject:[[2,4,4,'003399']],body:[[0,6,1,''],[at,at+4,3,'CC0000','kai'],[repeat,repeat+4,2,'']],
      attachment:[[5,9,1,'']],closing:[[0,2,1,'003399']],
      'blocks.2.caption':[[3,6,2,'CC0000']]
    }
  }).d;
  const notice=docs.prepare({...docs.blank('公告'),title:'关于核对样本编号的公告',body:'本公告不属于工作联系函。',
    date:'2026-12-31',issuer:'合成测试单位',recordCode:'',effective:'',branding:false,embed:false,
    noticeLogos:{left:'none',right:'none'}}).d;
  return {plain,rich,notice};
}

// Use the actual text importer and image header reader. Only repository JS,
// never a draft or text input, is loaded as code. Linux uses different new-
// document defaults, so the text comparison covers only the imported fields.
function readers() {
  const scripts=['letter','word-archive','word-letter'].map(name=>
    fs.readFileSync(path.join(__dirname,'../../src',name+'.js'),'utf8'));
  return vm.runInNewContext(scripts.join('\n')+'\nwordLetter',{
    northLayout:require('../../src/layout.js'),textMarks:marks,TextDecoder
  });
}
const asText=d=>['工作联系函','主题：'+d.subject,'致：'+d.to,d.body].join('\n');
function imageBytes(pic) {
  return Buffer.from(pic.url.split(',')[1],'base64');
}

// Compare the raw parsed JSON BEFORE validation can fill defaults or normalize
// numbering. Require all keys, array order, text including whitespace, and types.
// A discrepancy prints the field path only, never the document or image data.
function equalFields(a,b,at='$') {
  if (a===b) return;
  if (!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))
    throw Error('changed '+at);
  for (const k of Object.keys(a)) {
    if (!Object.hasOwn(b,k)) throw Error('missing '+at+'.'+k);
    equalFields(a[k],b[k],at+'.'+k);
  }
  if (Object.keys(a).length!==Object.keys(b).length) throw Error('extra field at '+at);
}
function compare(expected,got) {
  equalFields(expected,got);
  if (expected.format===docs.format) return docs.normalize(copy(got),true);
  return letter.validateDraft(copy(got));
}

function checklist(set) {
  const {plain,rich,notice}=set;
  return {
    fields:Object.fromEntries(Object.entries(set).map(([k,d])=>[file(k),Object.keys(d).sort()])),
    inputs:Object.fromEntries(Object.entries(set).map(([k,d])=>[file(k),{
      sourceSHA256:sha(json(d)),bodySHA256:sha(d.body),bodyUTF16Length:d.body.length
    }])),
    letter:{version:1,format:'absent',compare:'all JSON keys and values, ordered arrays, no default filling',
      text:'plain.txt is UTF-8 import only: subject, to, body. Never replace a JSON draft with it.',
      numbers:[plain,rich].map(d=>letter.letterModel(d).no)},
    rich:{range:'[start,end) UTF-16, flags, RGB, optional font key', typography:rich.typography,
      runs:Object.entries(rich.marks).map(([key,ranges])=>({key,ranges,
        selected:ranges.map(([a,b])=>marks.lookup(rich,key).slice(a,b))})),
      blockKeys:Object.keys(rich.blocks[0]).sort(),pictureKeys:Object.keys(rich.blocks[0].pics[0]).sort(),
      pictures:rich.blocks.map(({caption,pics:[p]},n)=>({index:n,caption,w:p.w,h:p.h,sha256:sha(imageBytes(p))}))},
    nonLetter:{format:notice.format,kind:notice.kind,expected:'reject or redirect, preserve source and active draft'},
    manual:['Observe both letters and each caption on open.','Open the notice while a letter is active. Check no replacement or blank save.',
      'Save each unchanged letter to a fresh directory, close, reopen and compare again.']
  };
}

function selfCheck(set) {
  const {plain,rich,notice}=set, word=readers();
  for (const d of [plain,rich]) {
    assert.equal(d.format,undefined);
    const reopened=compare(d,JSON.parse(json(d)));
    equalFields(d,reopened);
    equalFields(d,letter.prepare({...copy(d),format:'letter-assistant/v1'}).d);
  }
  equalFields(notice,compare(notice,copy(notice)));
  assert.throws(()=>letter.validateDraft(copy(notice)));
  assert.throws(()=>letter.prepare(copy(notice)));
  const imported=word.parseText('\uFEFF'+asText(plain).replace(/\n/g,'\r\n'),false);
  for (const k of ['to','subject','body']) assert.equal(imported[k],plain[k]);
  const lossy=word.parseText(asText(rich),false);
  assert.notEqual(lossy.body,rich.body);
  assert(!lossy.blocks.length&&!lossy.marks&&!lossy.typography);
  const model=letter.letterModel(rich);
  assert.deepEqual(rich.marks.body.map(([a,b])=>rich.body.slice(a,b)),['一、核对范围','A-01','逐项复查']);
  assert.equal(rich.marks.body.at(-1)[0],rich.body.lastIndexOf('逐项复查'));
  assert.equal(model.no,'LH-2025-09-018');
  assert.equal(model.sign.at(-1),'2027年1月2日');
  assert.equal(model.attachments.length,2);
  assert.deepEqual(model.rich.blocks[2].caption,rich.marks['blocks.2.caption']);
  assert.equal(model.rich.body.filter(row=>row.length).length,3);
  const seen=new Set();
  for (const block of rich.blocks) {
    assert.equal(block.pics.length,1);
    const [pic]=block.pics,bytes=imageBytes(pic);
    const {type,w,h}=word.pictureInfo(bytes);
    assert.deepEqual([type,w,h],['png',pic.w,pic.h]);
    seen.add(sha(bytes));
  }
  assert.equal(seen.size,4);
  assert.equal(new Set(rich.blocks.map(b=>b.caption)).size,4);
  for (const mutate of [
    d=>{d.body=d.body.replace('\n\n','\n')},d=>{d.body=d.body.slice(0,-1)},
    d=>{d.seq=18},d=>{d.blocks.pop()},d=>{delete d.numberMonth},d=>{d.signDate=d.date},d=>{delete d.typography},
    d=>{d.marks.body[1][0]--},d=>{d.blocks.reverse()},d=>{d.blocks[1].caption=d.blocks[0].caption},
    d=>{d.blocks[1].pics[0].url=d.blocks[0].pics[0].url},d=>{d.blocks[0].pics[0].w++}
  ]) {
    const changed=copy(rich); mutate(changed);
    assert.throws(()=>compare(rich,changed),/^(Error: )?(changed|missing) \$/);
  }
}

function files(set) {
  return {...Object.fromEntries(Object.entries(set).map(([name,d])=>[file(name),json(d)])),
    'plain.txt':asText(set.plain),'checklist.json':JSON.stringify(checklist(set),null,2)+'\n'};
}
function checkSaved(set,input,output) {
  const inode=stat=>stat.dev+':'+stat.ino;
  const originals=new Set();
  for(const [name,data] of Object.entries(files(set))) {
    const source=path.join(input,name),stat=fs.lstatSync(source);
    assert(stat.isFile()&&fs.readFileSync(source).equals(Buffer.from(data)),'original changed: '+name);
    originals.add(inode(stat));
  }
  const returned=fs.readdirSync(output).filter(name=>/\.json$/i.test(name)).sort();
  assert(returned.length===2&&returned[0]===file('plain')&&returned[1]===file('rich'),
    'expected only plain and rich drafts in the separate output folder');
  for (const k of ['plain','rich']) {
    const saved=path.join(output,file(k)),stat=fs.lstatSync(saved);
    assert(stat.isFile()&&!originals.has(inode(stat)),'use a separate saved file for '+k);
    const data=new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(saved));
    let draft;
    try { draft=JSON.parse(data) } catch { throw Error('invalid saved JSON for '+k) }
    compare(set[k],draft);
  }
}

function main(args) {
  const set=samples();
  selfCheck(set);
  if (!args.length) return console.log('PASS offline schema, imported text, UTF-16 marks, four image/caption pairs, non-letter and loss checks. DTK not run.');
  if (args.length===2&&args[0]==='--write') {
    fs.mkdirSync(args[1],{mode:0o700});
    for (const [name,data] of Object.entries(files(set))) {
      fs.writeFileSync(path.join(args[1],name),data,{flag:'wx',mode:0o600});
    }
    return console.log('Created three synthetic JSON drafts, plain.txt and checklist.json. DTK not run.');
  }
  if (args.length===3&&args[0]==='--check') {
    checkSaved(set,args[1],args[2]);
    return console.log('PASS original files intact and both saved JSON drafts equal. Confirm DTK routing and active document separately.');
  }
  throw Error('Usage: node tests/linux/dtk-samples.cjs [--write NEW_DIR | --check INPUT_DIR SAVED_DIR]');
}

module.exports={samples,compare,checklist};
if (require.main===module) {
  try { main(process.argv.slice(2)) }
  catch (err) { console.error(err.message); process.exitCode=1 }
}
