'use strict';
// One schema for the desktop application, the Windows native adapter and tools.
process.env.TZ='Asia/Shanghai';
const fs=require('node:fs'),path=require('node:path');
const bundled=path.resolve(__dirname,'../engine/src/template-preset.js');
const sourceDir=fs.existsSync(bundled)?path.dirname(bundled):path.resolve(__dirname,'../../../src');
const preset=require(path.join(sourceDir,'template-preset.js'));
const docs=require(path.join(sourceDir,'project.js'));
function describe(name){
 const raw=preset.fresh(name),info=docs.catalog.items.get(name);
 const result={name,group:info.group,layout:docs.catalog.layouts[info.layout]||info.layout,guide:info.guide,
  keepWording:!!preset.allowsText(raw)};
 if(raw.sheet){
  const def=require(path.join(sourceDir,'forms.js')).records.get(name);
  result.fields=def.labels;
  if(def.columns)result.columns=def.columns;
  if(def.photo)result.photos=true;
  if(def.assessment)result.copies=['存根','回执'];
 }
 if(raw.daily){
  const report=require(path.join(sourceDir,'daily.js'));
  result.fields=Object.assign({},...report.sections.map(row=>row[1]));
  result.ratios=report.ratios.map(([key,total,closed,label])=>({key,label,closed,total}));
  result.balances=report.balances.map(([key,total,closed,_,label])=>({key,label,total,closed}));
  result.workRates=Object.keys(report.workRate());
 }
 if(raw.contract){
  const c=require(path.join(sourceDir,'contract.js'));
  result.variants=Object.fromEntries(c.variants.map(k=>[k,c.types[k].name]));
 }
 return result;
}
function read(file){
 if(!file||fs.statSync(file).size>120*1024*1024)throw Error('请输入 120 MB 以内的草稿或模板。');
 return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
}
function publish(data,file){
 if(!file||!file.endsWith('.json'))throw Error('输出文件名须以 .json 结尾。');
 const folder=fs.mkdtempSync(path.join(path.dirname(path.resolve(file)),'.preset-'));
 const tmp=path.join(folder,'new');
 try{
  const bytes=JSON.stringify(data,null,2);
  if(Buffer.byteLength(bytes)>2097152)throw Error('模板过大，请精简固定文字。');
  fs.writeFileSync(tmp,bytes,{mode:0o600,flag:'wx'});
  if(fs.readFileSync(tmp,'utf8')!==bytes)throw Error('模板写入后复核失败。');
  fs.linkSync(tmp,file);
 }finally{
  if(fs.existsSync(tmp))fs.unlinkSync(tmp);
  fs.rmdirSync(folder);
 }
}
function run(){
 const [task,source,file,name,...args]=process.argv.slice(2);
 if(task==='list'&&!file&&(!source||source==='--details')){
  const names=preset.allKinds();console.log(JSON.stringify(source?names.map(describe):names));return;
 }
 if(task==='describe'&&source&&!file){console.log(JSON.stringify(describe(source),null,2));return}
 if(task==='make'&&name&&args.every(k=>['--organization','--wording','--no-rows'].includes(k))){
  const data=preset.create(read(source),name,{rows:!args.includes('--no-rows'),organization:args.includes('--organization'),wording:args.includes('--wording')});
  preset.start(data);publish(data,file);return;
 }
 if(task==='new'&&source&&file&&!name){publish(preset.fresh(source),file);return}
 if(task==='open'&&source&&file&&!name){publish(preset.start(read(source)),file);return}
 throw Error('用法　list [--details]  /  describe 文种  /  new 文种 新草稿.json  /  make 草稿.json 输出.模板.json 名称 [--organization] [--wording] [--no-rows]  /  open 文件.模板.json 新草稿.json');
}
try{run()}catch(e){console.error(e.code==='EEXIST'?'输出已存在，请另起文件名。':e.message);process.exitCode=1}
