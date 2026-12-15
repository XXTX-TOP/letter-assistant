'use strict';
// The portable package is used for these projects in China, including when
// the cloud host defaults to UTC. Keep local-calendar checks consistent too.
process.env.TZ='Asia/Shanghai';
const fs=require('node:fs');
const path=require('node:path');
const src=path.resolve(__dirname,fs.existsSync(path.resolve(__dirname,'../engine/src/engine.cjs'))?'../engine/src':'../../../src');
const {render}=require(path.join(src,'engine.cjs'));
async function run(){
  const [file,dir,flag]=process.argv.slice(2);
  if(process.argv.length>5||flag&&!/^--fonts=(full|none|subset)$/.test(flag))throw Error('可选参数 --fonts=full、--fonts=subset 或 --fonts=none');
  if (!file || !dir) throw Error('用法 node scripts/render.cjs 内容.json 新输出目录');
  if(fs.statSync(file).size>120*1024*1024)throw Error('草稿超过 120 MB');
  const input=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  if(input.format==='project-template/v1')throw Error('请先用 preset.cjs open 从模板新建草稿，填好本次内容后再生成 Word。');
  if(input.date===undefined&&!['户内整改日报','项目合同'].includes(input.kind)&&!require(path.join(src,'forms.js')).records.has(input.kind))input.date=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const report=await render(input,dir,{portable:true,wordFonts:flag?.slice(8)});
  console.log(JSON.stringify(report));
}
run().catch(e=>{console.error(e.message||'请检查输入');process.exitCode=1});
