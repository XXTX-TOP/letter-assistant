#!/usr/bin/env node
'use strict';
const {cases,review} = require('./cases');
const [name,...args] = process.argv.slice(2);
if (!Object.prototype.hasOwnProperty.call(cases,name) || args.some(k=>!['--variant','--input','--strict'].includes(k))) {
  console.error('用法 node review.cjs '+Object.keys(cases).join('|')+' [--variant] [--input] [--strict]');
  process.exitCode=1;
} else {
  const {result,doc} = review(name,args.includes('--variant'));
  console.log(JSON.stringify(args.includes('--input')?doc:result,null,2));
  if (args.includes('--strict') && result.issues.length) process.exitCode=2;
}
