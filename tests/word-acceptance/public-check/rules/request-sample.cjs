'use strict';
// Exercise only the original rendering entrypoint on a synthetic request.
// The ideal rule fixture has signers. Never add those to actual output by hand.
const path = require('node:path');
const fs = require('node:fs');
const {request} = require('./examples');
const {fromPrepared} = require('./prepared');
const {inspect} = require('./index');

function draft() {
  const sample = request();
  return {
    format:'project-document/v1',kind:'请示',standard:'official',layout:'red',
    number:sample.fields.number.text,masthead:'示例资料处文件',
    title:sample.fields.title.text,to:sample.fields.recipient.text.slice(0,-1),
    body:sample.body.map(p=>p.text).join('\n'),issuer:sample.fields.issuer.text,dept:'',
    date:'2026-02-08',showDate:true,closing:'妥否，请批示。',
    attachments:sample.annexes.actual.map(p=>p.text).join('\n'),
    weekday:false,branding:false,embed:false,pageStyle:'dash'
  };
}

async function capture(out) {
  if (!out || fs.existsSync(out)) throw Error('请指定尚不存在的独立样稿目录');
  const engine = require('../../../../src/engine.cjs');
  const input = draft();
  const {dept, ...omitted} = input;
  const guard = inspect(fromPrepared(engine.prepare(omitted),{source:omitted}),{pagination:false});
  const model = fromPrepared(engine.prepare(input),{source:input});
  if (model.fields.issuer!==input.issuer) throw Error('发文机关与原稿不符');
  const report = inspect(model,{pagination:false});
  const result = await engine.render(input,path.resolve(out),{portable:true,wordFonts:'none'});
  if (result.embedded || result.wordFonts !== 'none') throw Error('不应嵌入字库');
  console.log(JSON.stringify({bytes:result.bytes,number:result.number,
    omittedDeptReview:guard.issues.some(r=>r.code==='issuer.inherited'),
    fields:model.fields,observed:report.issues.map(r=>r.code)},null,2));
}

if (require.main === module) capture(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports = {draft};
