'use strict';
// Lightweight isolated text and page contract. No DOM, network or Office host.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'../../src',file),'utf8');
const code=read('reading/checks.js');
const context=vm.createContext({});
const shared=['layout.js','word-review.js','smart-format/source.js','smart-format/detect.js','smart-format/engine.js'];
vm.runInContext(shared.map(read).join('\n').replace("'%%PRINT_RULES%%'",read('print-rules.json'))+'\n'+code,context);
const {scan}=context.letterChecks;
const rules=rows=>Array.from(rows,r=>r.rule);
const official={kind:'通知',policy:'official'};
const body='　　🔎重点项目, 请核查;再复查。\u2028情况如下:请确认?谢谢!\r现场， 补拍，原  样。';
const fixed='　　🔎重点项目，请核查；再复查。\u2028情况如下：请确认？谢谢！\r现场，补拍，原  样。';
const locked='原稿保护,不动';
const preserved=[
 '文号：示例〔2026〕12号','时段 08:30–10:00，复核率 90.5%，长度 1.25 米。',
 '金额：￥1,260.00；大写壹仟贰佰陆拾元整。','三月十五日,上午九时实测。',
 'https://example.invalid/示例,原文?x=3&v=a:b','qa@example.invalid, do not edit!',
 'English: keep these words, exactly as written.','图例中“照录,不得调整”','「跨行引用',
 '原文,保留','结束」','责任单位,按原合同承担违约责任。','签章：测试单位,盖章处______',locked
].join('\r\n');
const text=['关于交接安排的通知',body,'一．查验范围','(一)配电室','1、机房','(1)柜体','①、铭牌',
 '③标牌','三、资料','1.巡检安排','核查(现场)后补齐.',preserved].join('\r\n');
const protectedRanges=Object.freeze([Object.freeze({start:text.indexOf(locked),end:text.length})]);
const rows=scan(text,{kind:'通知',policy:Object.freeze({standard:'official',protectedRanges})});
const safe=rows.filter(r=>r.safe);
let last=0;
for(const r of rows){
 assert.ok(Number.isInteger(r.start)&&Number.isInteger(r.end)&&r.start>=last&&r.end>r.start&&r.end<=text.length);
 assert.equal(text.slice(r.start,r.end),r.original);
 assert.ok(['error','warning','tip'].includes(r.level)&&r.rule&&r.reason&&r.source&&r.scope);
 assert.ok(typeof r.safe==='boolean'&&(typeof r.suggestion==='string'||r.suggestion===null&&!r.safe));
 assert.ok(r.end<=text.indexOf(preserved),'protected text: '+r.rule);
 last=r.start;
}
assert.equal(safe[0].start,text.indexOf(',')); // astral character + CRLF
assert.equal(safe.length,7);
let result=text,limit=text.length;
for(const r of safe.slice().reverse()){
 assert.ok(r.end<=limit);
 result=result.slice(0,r.start)+r.suggestion+result.slice(r.end);
 limit=r.start;
}
assert.equal(result,text.replace(body,fixed));
const gap=rows.find(r=>r.rule==='space.han');
assert.equal(gap.safe,false);
assert.equal(gap.suggestion,''); // Empty replacement and no proposed edit are distinct.
assert.equal(rows.find(r=>r.rule==='punct.brackets').suggestion,'（现场）');
assert.equal(rows.find(r=>r.rule==='punct.period').safe,false);
const markers=rows.filter(r=>r.rule.endsWith('.marker'));
assert.deepEqual(Array.from(markers,r=>r.suggestion),['一、','（一）','1.','（1）','①']);
assert.ok(markers.every((r,i)=>!r.safe&&(i<4?r.source.includes('7.3.3'):r.source==='产品提示')));
assert.deepEqual(rules(rows.filter(r=>r.suggestion===null&&!r.safe)),['heading.5.sequence','heading.1.sequence','heading.3.depth']);
assert.equal(scan('文件状态：已签发\n请核对,另存。',official).length,0);
assert.equal(scan('请核对,另存。',{policy:{readOnly:true}}).length,0);
assert.equal(scan('请核对,另存。',{kind:'项目合同'}).length,0);

// Time and quoted clauses stay intact without suppressing separate prose.
const mixed='值班时间 08:30，请核对,反馈。原稿称“照录,不得修改。\r\n下一句,也要保留”。另行核对,补录。';
const outside=scan(mixed);
assert.deepEqual(Array.from(outside,r=>r.start),[mixed.indexOf(','),mixed.lastIndexOf(',')]);
assert.ok(outside.every(r=>r.safe&&r.suggestion==='，'));

// The current project uses twips. A short final page is not a configured grid.
const mm=n=>Math.round(n*1440/25.4);
const geo=Object.freeze({w:11906,h:16838,l:mm(28),t:mm(37),r:11906-mm(28)-mm(156),b:16838-mm(37)-mm(225),width:mm(156)});
const page=layout=>scan('核查事项。',{...official,layout});
assert.equal(page({geo}).length,0);
assert.equal(page({topMm:38,leftMm:27}).length,0);
assert.deepEqual(rules(page({unit:'mm',w:297,h:210})),['layout.paper']);
assert.equal(page({paper:'A4',height:1,width:2,lines:3}).length,0);
assert.equal(page({unit:'px',w:816,h:1056}).length,0);
assert.equal(page({w:2480,h:3508}).length,0);
assert.equal(page({unit:'twip',w:11900,h:16840}).length,0);
assert.equal(scan('普通函件。',{kind:'工作联系函',layout:{paper:'Letter'}}).length,0);
const mismatch=page({paper:'A5',topMm:35,leftMm:30,contentWidthMm:149,contentHeightMm:219,linesPerPage:20,charsPerLine:27});
assert.deepEqual(rules(mismatch),['layout.paper','layout.left','layout.top','layout.width','layout.height','layout.linesPerPage','layout.charsPerLine']);
assert.ok(mismatch.every(r=>r.start===0&&r.end===0&&r.original===''&&r.suggestion===null&&!r.safe&&r.source.includes('9704')));
assert.ok(mismatch.slice(-2).every(r=>r.level==='tip'));
const custom=scan('',{policy:{standard:'company',expected:{contentWidthMm:163}},layout:{geo}});
assert.deepEqual(rules(custom),['layout.width']);
assert.equal(custom[0].source,'单位设置');
assert.equal(page({unit:'mm',w:210,l:110,r:100})[0].level,'error');

// It can be loaded before the UI, with no CommonJS, host globals or browser.
const isolated=vm.runInNewContext(code+'\nglobalThis.letterChecks');
assert.deepEqual(rules(isolated.scan('请核对,另存。\n(一)复查安排')),['punct.width','heading.2.marker']);
console.log(JSON.stringify({fixture:'reading.checks',utf16:true,safe:safe.length,headingLevels:markers.length,
 protectedTextPreserved:result.endsWith(preserved),outside:Array.from(outside,r=>r.start),layout:rules(mismatch),standalone:true}));
