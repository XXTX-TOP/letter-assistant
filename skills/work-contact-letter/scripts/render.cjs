'use strict';
// The portable package is used for these projects in China, including when
// the cloud host defaults to UTC. Keep local-calendar checks consistent too.
process.env.TZ='Asia/Shanghai';
const fs=require('node:fs');
const path=require('node:path');
const {render}=require('../engine/src/engine.cjs');
async function run(){
  const [file,dir]=process.argv.slice(2);
  if (!file || !dir) throw Error('用法 node scripts/render.cjs 内容.json 新输出目录');
  if(fs.statSync(file).size>120*1024*1024)throw Error('草稿超过 120 MB');
  const input=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  if(input.date===undefined&&!['户内整改日报','项目合同'].includes(input.kind)&&!require('../engine/src/forms.js').records.has(input.kind))input.date=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  fs.mkdirSync(dir,{recursive:true});
  for(const name of ['letter.docx','draft.json'])if(fs.existsSync(path.join(dir,name)))throw Error('请使用新输出目录');
  const report=await render(input,dir,{portable:true});
  console.log(JSON.stringify(report));
}
run().catch(e=>{console.error(e.message||'请检查输入');process.exitCode=1});
