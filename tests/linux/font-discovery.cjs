'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {scan,parse,matches,catalog,systemSong}=require('../../packaging/linux/fonts.cjs');
(async()=>{
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'letter-fonts-'));
 try{
  const data=path.join(home,'data'),cache=path.join(home,'cache'),dir=path.join(data,'fonts','中文目录','二级');
  await fs.mkdir(dir,{recursive:true});await fs.mkdir(cache);
  process.env.HOME=home;process.env.XDG_DATA_HOME=data;process.env.XDG_CACHE_HOME=cache;
  const conf=path.join(home,'fonts.conf');
  // Isolate Fontconfig completely: do not inspect the runner's personal fonts.
  await fs.writeFile(conf,'<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>'+path.join(data,'fonts')+'</dir><cachedir>'+cache+'</cachedir></fontconfig>');
  process.env.FONTCONFIG_FILE=conf;
  const text='SimSun,宋体\tSimSun\t'+path.join(dir,'示例.ttf')+'\t0\n';
  assert.equal(parse(text).length,1);assert.ok(matches(parse(text)[0],['宋体']));
  assert.ok(!matches(parse(text)[0],['SimSun-Extra']));assert.equal(parse('Other\tOther\trelative.ttf\t0\n').length,0);
  assert.ok(!(await scan()).some(f=>matches(f,['SimSun','宋体'])));
  const target=path.join(dir,'示例.ttf');
  // The fixture is an openly licensed local test font, not SimSun or a user font.
  // Rename solely in this disposable directory to exercise exact names.
  execFileSync(process.env.FONT_TEST_PYTHON||'python3',[path.join(__dirname,'font-fixture.py'),
   process.env.FONT_TEST_SOURCE||'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',target]);
  execFileSync('/usr/bin/fc-cache',['-f']);
  const faces=await scan(),match=faces.find(f=>f.file===target);
  assert.ok(match,'nested user font not totally discovered');
  assert.ok(matches(match,['SimSun']));assert.ok(matches(match,['宋体']));
  const bytes=await fs.readFile(target),sha=createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual(await systemSong(faces),bytes);
  const row={id:'sunTtf',cn:'宋体',en:'SimSun',bytes:bytes.length,sha};
  assert.deepEqual((await catalog(faces,[row])).get(sha),bytes);
  assert.equal((await catalog(faces,[{...row,sha:'0'.repeat(64)}])).size,0);
  await fs.unlink(target);execFileSync('/usr/bin/fc-cache',['-f']);
  assert.equal(await systemSong(await scan()),null,'deleted font still found');
  console.log('PASS Fontconfig exact CN/EN/PostScript matching, nested Unicode path, file identity, install/remove refresh');
 }finally{await fs.rm(home,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
