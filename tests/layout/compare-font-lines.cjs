'use strict';
// A single in-memory layout-check unit. No host, PDFs, installed fonts or network.
const assert=require('node:assert/strict');
const {compare}=require('../../src/layout-check.js');
const text='合成正文核对。设备平台维护。住户门窗。示例区𠮷。';
const fang='ABCDEF+FangSong_GB2312',extra='PingFangSC-Regular';
const font={label:'仿宋_GB2312',names:['仿宋_GB2312','FangSong_GB2312']};
const body=(text,probe)=>({text,role:'body',probe});
const line=(text,fonts=[fang])=>({text,fonts,x:40,y:120,width:360,height:16});
const box={width:595,height:842};
const join=rows=>rows.map(r=>r.text).join('');
const page=(lines,number=1)=>({...box,number,text:join(lines),lines});
const report=(...pages)=>({format:'letter-layout/v1',engine:'PDF',source:'PDFKit',includesText:true,
 pageCount:pages.length,pages});
const preview=(rows,face=font)=>({pageStyle:'none',sign:[],font:face,pages:[{...page(rows),body:join(rows)}]});
const check=(fonts,s=text,face=font)=>compare(preview([body(s)],face),report(page([line(s,fonts)])));
const result=r=>r.results[0].font;

// LA-04: a requested family and another CJK family in the same list.
const mixed=check([fang,extra]);
assert.match(mixed.warnings.join(' '),/混用.*核实/);
assert.equal(mixed.firstPage,1);
assert(mixed.pagesMatch&&mixed.fontLines===1&&mixed.substituted===0);
assert.deepEqual(mixed.fonts,[]);
assert.equal(result(mixed).mixed,1);
assert.equal(result(mixed).firstMixedRow,1);
assert.deepEqual(result(mixed).mixedNames,[extra]);
assert.doesNotMatch(mixed.warnings.join(' '),/缺字|𠮷|U\+20BB7|已替换/);
const whole=check(['LetterFang-Regular',extra]);
assert.equal(whole.substituted,1);
assert.equal(result(whole).mixed,0);
assert.deepEqual(whole.fonts,['LetterFang-Regular',extra]);
assert.equal(result(check([extra,'SimSun'],text,{label:'宋体',names:['宋体','SimSun']})).mixed,1);

const absent=check([]);
assert.equal(absent.fontLines,0);
assert.equal(absent.substituted,0);
assert(result(absent).unverified);
assert.match(absent.warnings.join(' '),/未验/);
assert(result(check(['  '])).unverified);
assert(result(check(['?'])).unverified);
assert(result(check([fang],'短句。')).unverified);
assert(result(check([fang,extra],'𠮷𠮷𠮷𠮷')).mixed===1);
assert(result(check([fang],text,{label:'未知',names:[]})).unverified);
assert(result(compare(preview([body(text)]),report({...page([]),text}))).unverified);
assert.deepEqual(check([fang,'仿宋_GB2312','FangSong_GB2312-Bold']).warnings,[]);
const latin='请查阅 A4 PDF 共 12 页。';
const normal=check([fang,'GHIJKL+TimesNewRomanPSMT'],latin);
assert.equal(result(normal).latin,1);
assert.deepEqual(normal.warnings,[]);
assert.equal(result(check([fang,'Calibri'],text)).mixed,1);
assert.deepEqual(result(check([fang,'Calibri',extra],latin)).mixedNames,[extra]);
assert.deepEqual(check([fang,'Arial-BoldMT'],'现场共 12 项。').warnings,[]);
assert.equal(result(check([fang,'UnknownFace'],latin)).mixed,1);

// An explicit font choice must not be confused with the next identical paragraph.
const chosen=compare(preview([body(text,false),body(text)]),
 report(page([line(text,[extra]),line(text)])));
assert.equal(chosen.fontLines,1);
assert.equal(result(chosen).designated,1);
assert.deepEqual(chosen.warnings,[]);
const repeated=compare(preview([{role:'other',text},body(text)]),
 report(page([line(text,[extra]),line(text,[fang,extra])])));
assert.equal(repeated.substituted,0);
assert.equal(result(repeated).mixed,1);
assert.equal(result(repeated).firstMixedRow,2);
const partial=compare(preview([body(text),body(latin)]),
 report(page([line(text),line(latin,[])])));
assert(result(partial).unverified&&partial.fontLines===1);
const folded=compare(preview([body(text),body(latin,false)]),
 report(page([line(text+latin,[fang,extra])])));
assert(result(folded).unverified&&result(folded).mixed===0);
const moved=compare(preview([body(text),body(latin)]),
 report(page([line(text.slice(0,7)),line(text.slice(7)+latin,[extra])])));
assert(moved.pagesMatch&&moved.substituted===1&&moved.results[0].breaks.different);

// Conflicting line records cannot substantiate a match even if page text agrees.
const ambiguous=compare(preview([body(text,false),body(text)]),
 report({...page([line(text)]),text:text+text}));
assert(result(ambiguous).unverified&&ambiguous.fontLines===0);
const duplicated=compare(preview([body(text)]),
 report({...page([line(text),line(text,[extra])]),text}));
assert(duplicated.pagesMatch&&result(duplicated).unverified&&!duplicated.fontLines);
const reordered=compare(preview([{role:'other',text:latin},body(text)]),
 report({...page([line(text),line(latin)]),text:latin+text}));
assert(result(reordered).unverified&&!reordered.fontLines);
const two={...preview([body(text)]),pages:[preview([body(text)]).pages[0],preview([body(latin)]).pages[0]]};
const second=compare(two,report(page([line(text)]),page([line(latin,[fang,extra])],2)));
assert.equal(second.firstPage,2);
assert(second.pagesMatch&&second.mixedFontLines===1&&second.unverifiedFontPages===0);
const incomplete=compare(two,report(page([line(text)]),page([line(latin,[])],2)));
assert(incomplete.firstPage===2&&incomplete.unverifiedFontPages===1);

// Splitting off just the signature can still suggest a trial, except for a suspect font.
const sign='示例单位',draft={...preview([body(text),{text:sign,role:'signature'}]),trial:true,sign:[sign]};
const trial=fonts=>compare(draft,report(page([line(text,fonts)]),page([line(sign)],2)));
assert(trial([fang]).trial);
assert(!trial([extra]).trial&&!trial([fang,extra]).trial&&!trial([]).trial);
// Older physical reports provide only selected rows. Complete, unique evidence
// still works when other page text such as the header or closing was omitted.
const older=compare(preview([{role:'header',text:'首页标题'},body(text),{role:'other',text:sign}]),
 report({...page([line(text)]),text:'首页标题'+text+sign}));
assert(older.fontLines===1&&!older.warnings.length&&older.pagesMatch);
const raw=compare(draft,{...report({number:1,text:text+sign}),source:'local-ranges',
 engine:'Microsoft Word',scope:'body',pagination:'physical-pages'});
assert(raw.pagesMatch&&!raw.physical&&raw.results[0].font===null&&raw.fontLines===0);
assert.deepEqual(raw.warnings,[]);
console.log('PASS layout-check line evidence (synthetic only).');
