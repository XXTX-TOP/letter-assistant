#!/usr/bin/env node
'use strict';

// One synthetic input via stdin. No saving, no Office API, no extra packages.
const fs = require('node:fs');
const {inspect} = require('./index');
const args = process.argv.slice(2);
try {
  if (args.some(arg=>!['--fields-only','--strict'].includes(arg)))
    throw Error('用法 node check.cjs [--fields-only] [--strict] < 合成输入.json');
  const json = fs.readFileSync(0,'utf8').replace(/^\uFEFF/u,'');
  if (Buffer.byteLength(json)>2_000_000) throw Error('仅支持不超过 2 MB 的合成记录');
  const report = inspect(JSON.parse(json),{pagination:!args.includes('--fields-only')});
  console.log(JSON.stringify(report,null,2));
  if (args.includes('--strict') && report.issues.length) process.exitCode=2;
} catch (error) {
  console.error(error instanceof SyntaxError ? '输入不是有效的 JSON' : error.message);
  process.exitCode=1;
}
