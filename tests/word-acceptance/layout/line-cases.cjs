'use strict';
// Pass a pristine copy of the original public checker, pinned below.
const path=require('node:path');
const fs=require('node:fs'),assert=require('node:assert/strict');
const original=fs.realpathSync(process.argv[2]);
assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync(original)).digest('hex'),
 'b5991db5c89ad8ee581345a8a41b31f4f5389dc2a7b5466f4be5f0d2f8b5fdaf');
const rows=[
  {
    "target": "仿宋_GB2312",
    "actual": [
      "LetterFang-Regular",
      "PingFangSC-Regular"
    ],
    "seen": 1,
    "substitution": 1
  },
  {
    "target": "LetterFang",
    "actual": [
      "LetterFang-Regular",
      "PingFangSC-Regular"
    ],
    "seen": 1,
    "substitution": 0
  },
  {
    "target": "仿宋_GB2312",
    "actual": [
      "FangSong_GB2312",
      "PingFangSC-Regular"
    ],
    "seen": 1,
    "substitution": 0
  },
  {
    "target": "宋体",
    "actual": [
      "SimSun",
      "PingFangSC-Regular"
    ],
    "seen": 1,
    "substitution": 0
  },
  {
    "target": "仿宋_GB2312",
    "actual": [],
    "seen": 0,
    "substitution": 0
  }
];
const text='合成正文核对。设备平台维护。住户门窗。示例区𠮷。';
const aliases={'仿宋_GB2312':'FangSong_GB2312','宋体':'SimSun'};
function replay({compare}){return rows.map(({target,actual,seen,substitution})=>{
 const page={width:595,height:842,text};
 const snapshot={pageStyle:'none',sign:[],font:{label:target,names:[target,aliases[target]||target]},
  pages:[{...page,body:text,lines:[{text,role:'body'}]}]};
 const fixture={format:'letter-layout/v1',engine:'PDF',source:'PDFKit',includesText:true,pageCount:1,
  pages:[{...page,number:1,lines:[{text,x:50,y:150,width:380,height:16,fonts:actual}]}]};
 const r=compare(snapshot,fixture);
 assert.equal(r.pagesMatch,true);assert.equal(r.fontLines,seen);assert.equal(r.substituted,substitution);
 return {target,actual,seen:r.fontLines,alternate:r.substituted,mixed:r.results[0].font.mixed??null,
  unverified:r.results[0].font.unverified??null,firstPage:r.firstPage,warnings:r.warnings};
});
}
const before=replay(require(original));
const after=replay(require('../../../src/layout-check.js'));
assert.deepEqual(before.map(r=>r.warnings.length),[1,0,0,0,0]);
assert.deepEqual(after.map(r=>r.alternate),[1,0,0,0,0]);
assert.deepEqual(after.map(r=>r.mixed),[0,1,1,1,0]);
assert.deepEqual(after.map(r=>r.unverified),[false,false,false,false,true]);
assert(after.every(r=>r.firstPage===1&&r.warnings.length===1));
console.log('PASS 5 synthetic inputs. 1 absent target, 3 mixed, 1 unverified. Host not run.');
