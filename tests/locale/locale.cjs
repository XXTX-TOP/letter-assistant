'use strict';
// A data and API check. No system fonts, UI session, network or production drafts.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path');
const dir=path.resolve(__dirname,'../../src/locale');
const l=require(dir),docs=require(dir+'/document.js'),ui=require(dir+'/controls.js'),cov=require(dir+'/coverage.js');
const catalog=require(dir+'/../catalog.js');
const db=Object.fromEntries(['messages','catalog','variants','examples','profiles'].map(k=>[k,require(dir+'/'+k+'.json')]));
const read=name=>fs.readFileSync(path.join(dir,name),'utf8');
const code=(f,e)=>assert.throws(f,err=>err.code===e||err.message===e);
const langs=['zh-Hans-CN','zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','en-GB','en-US','en-SG','pt-MO'];
assert.deepEqual(l.supported,langs);
assert.deepEqual(l.regionIds,['CN','HK','MO','TW','GB','US','SG']);
assert.equal(l.detect(['und','de-CH','zh_TW']),'zh-Hant-TW');
assert.equal(l.detect(['en-AU','en-US']),'en-GB');
assert.equal(l.detect(['ar','en-Arab','zh-Latn','zh-Hant-HK']),'zh-Hant-HK');
assert.equal(l.detect(['zh-Hant','en-SG']),'zh-Hant-TW');
assert.equal(l.detect(['pt-PT']),'pt-MO');
assert.equal(l.detect([]),'zh-Hans-CN');
assert.equal(l.normalize('ZH_mo'),'zh-Hant-MO');
assert.equal(l.normalize('zh-Hant-HK-u-ca-chinese'),'zh-Hant-HK');
assert.equal(l.normalize('en-Latn-US'),'en-US');
assert.equal(l.normalize('zh-TW'),'zh-Hant-TW');
assert.equal(l.normalize('zh-HK'),'zh-Hant-HK');
for(const value of [null,17,{},'toString','__proto__','a-a','iw','pt-XX','xx-x','en-AU','zh-XX','zh-Hans-HK','zh-'.repeat(62)])
 assert.equal(l.normalize(value),null);
assert.deepEqual(l.resolve({ui:'pt-MO',document:'zh-TW',region:'US'},['en-GB']),
 {ui:'pt-MO',document:'zh-Hant-TW',region:'US',paper:'Letter',issues:[],dir:'ltr'});
assert.deepEqual(l.resolve({document:'auto'},['en-HK']),
 {ui:'en-GB',document:'en-GB',region:'HK',paper:'A4',issues:['uiFallback','documentFallback'],dir:'ltr'});
assert.deepEqual(l.resolve({ui:'ru-RU',document:'ar',region:'ZZ',paper:'legal'}).issues,
 ['uiFallback','rtl','region','paper']);
assert.equal(l.resolve({ui:'auto'},['en-US']).document,'zh-Hans-CN');
assert.equal(l.resolve({document:'auto'},['zh-SG']).region,'SG');
assert.equal(l.profile('en-US','GB').paper,'A4');
assert.equal(l.profile('zh-HK','US','A4').word.eastAsia,'zh-HK');
assert.equal(l.profile('en-US','US').geo.w,12240);
assert.equal(l.profile('en-US','US').geo.h,15840);
assert.equal(l.profile('pt-MO').geo.w,11906);
assert.equal(l.profile('pt-MO').geo.h,16838);
assert.equal(l.profile('zh-TW').punctuation.quotes.join(''),'「」');
assert.equal(l.profile('pt-MO').punctuation.quotes.join(''),'«»');
assert.notEqual(l.profile('en-US').punctuation.quotes[0],l.profile('en-GB').punctuation.quotes[0]);
code(()=>l.profile('ar-EG'),'error.rtl');
code(()=>l.profile('zh-TW','ZZ'),'error.unsupported');
code(()=>l.profile('en-US','US','invalid'),'error.unsupported');
assert.equal(l.formatDate('2024-02-29','en-US'),'February 29, 2024');
assert.equal(l.formatDate('2024-02-29','en-GB'),'29 February 2024');
assert.equal(l.formatDate('2024-02-29','pt-MO'),'29 de fevereiro de 2024');
assert.match(l.formatDate('2024-02-29','zh-MO'),/2024年2月29日/u);
for(const day of ['0000-12-12','2025-02-29','2026-2-2','2026-13-28','2026-04-31','2026-07-01T00:00:00Z',new Date()])
 code(()=>l.formatDate(day,'zh-HK'),'error.invalidDate');
assert.match(l.formatNumber(12345.6,'pt-MO'),/^12\s345,6$/u);
assert.equal(l.formatNumber(0,'en-GB'),'0');
assert.equal(l.formatNumber(null,'en-GB'),'');
assert.equal(l.formatNumber('','en-GB'),'');
assert.notEqual(l.formatNumber(1e-17,'pt-MO'),'0');
for(const n of ['1',Infinity,NaN,Number.MAX_SAFE_INTEGER+1])code(()=>l.formatNumber(n,'en-GB'),'number.invalid');
const titles=['Item 10','Item 2'];
if(l.capabilities('en-SG').sort)assert.deepEqual(l.sort(titles,'en-SG'),['Item 2','Item 10']);
assert.equal(titles[0],'Item 10');
if(l.capabilities('en-US').segment)assert.deepEqual(l.segment('Unit 4.','en-US'),{unit:'word',items:['Unit','4']});
const ids=[...catalog.groups.keys(),...catalog.items.keys()];
assert.equal(new Set(ids).size,ids.length);
assert.deepEqual(new Set(Object.keys(db.catalog)),new Set(ids),'Track the live catalogue on upgrade');
const tokens=s=>Array.from(s.matchAll(/\{[A-Za-z]+\}/gu),m=>m[0]).sort();
for(const [name,table] of Object.entries({catalog:db.catalog,messages:db.messages})){
 for(const [key,row] of Object.entries(table)){
  assert.equal(row.length,db.profiles.columns.length,key);
  for(const v of row){
   assert.equal(typeof v,'string');assert.ok(v.trim(),key);
   assert.deepEqual(tokens(v),tokens(row[0]),key);
  }
 }
 for(const [tag,overrides] of Object.entries(db.variants)){
  assert.ok(langs.includes(tag));
  for(const [key,v] of Object.entries(overrides[name])){
   assert.ok(Object.hasOwn(table,key),key);assert.deepEqual(tokens(v),tokens(table[key][0]),key);
  }
 }
}
for(const [,key] of read('editor.html').matchAll(/data-la-(?:label|text|placeholder)="([^"]+)"/gu))assert.ok(Object.hasOwn(db.messages,key),key);
for(const file of ['editor.js','controls.js','document.js']){
 for(const [,key] of read(file).matchAll(/'((?:app|menu|field|settings|status|prompt|help|hint|error)\.[A-Za-z]+)'/gu))
  assert.ok(Object.hasOwn(db.messages,key),key);
}
for(const tag of langs){
 const rows=ui.entries(ids,tag);
 assert.deepEqual(rows.map(r=>r.id),ids,'Keep old draft keys');
 assert.equal(new Set(rows.map(r=>r.label)).size,ids.length,tag);
 assert.equal(l.normalize(tag),tag);
 assert.ok(l.languageName(tag));
 assert.equal(l.text(tag,'future.unavailable'),'future.unavailable');
 assert.equal(l.templateName('custom-id',tag),'custom-id');
 assert.equal(l.text(tag,'error.required',{field:'$&'}).includes('$&'),true);
 assert.ok(Object.hasOwn(db.examples,tag));
}
assert.equal(l.templateName('电梯保养通知','en-GB'),'Lift maintenance notice');
assert.equal(l.templateName('电梯保养通知','en-US'),'Elevator maintenance notice');
assert.equal(ui.entries(ids,'zh-HK','升降機保養')[0].id,'电梯保养通知');
assert.equal(ui.entries(ids,'en-SG','工作联系函')[0].id,'工作联系函');
assert.ok(!ui.entries(ids,'en-US','<button>').length);
const limited=vm.createContext({Intl:undefined,letterLocaleResources:db});
const fallback=vm.runInContext(read('index.js')+'\n;letterLocale',limited);
assert.equal(fallback.normalize('zh_tw'),'zh-Hant-TW');
assert.equal(fallback.formatNumber(12345.6,'pt-MO'),'12\u00a0345,6');
assert.equal(fallback.formatDate('2024-03-31','en-GB'),'31 March 2024');
assert.equal(fallback.formatDate('2024-03-31','en-US'),'March 31, 2024');
assert.equal(fallback.formatDate('2024-03-31','pt-MO'),'31 de março de 2024');
assert.equal(fallback.formatDate('2024-03-31','zh-TW'),'2024年3月31日');
assert.equal(fallback.segment('𭉝字','zh-HK').items.length,2);
assert.equal(fallback.segment('𭉝字','zh-HK').unit,'codePoint');
assert.equal(fallback.capabilities('zh-HK').segment,false);
const d=docs.create({document:'zh-MO',secondary:'pt-MO',region:'MO',date:'2026-12-28',pageBreak:true},true);
const snapshot=JSON.stringify(d);
const plan=docs.checked(d);
assert.equal(JSON.stringify(d),snapshot);
assert.equal(plan.sections[0].profile.word.eastAsia,'zh-MO');
assert.equal(plan.sections[1].profile.word.western,'pt-MO');
assert.equal(plan.sections[1].items[0].pageBefore,true);
assert.equal(plan.sections[0].items.find(p=>p.field==='body').indent,2);
assert.equal(plan.sections[1].items.find(p=>p.field==='body').indent,0);
assert.equal(docs.typefaces(l.profile('zh-HK'),'Win32').east,'MingLiU_HKSCS');
assert.equal(docs.typefaces(l.profile('zh-TW'),'Linux x86_64').east,'Noto Serif CJK TC');
assert.equal(docs.typefaces(l.profile('zh-CN'),'MacIntel').east,'Songti SC');
assert.notEqual(docs.typefaces(l.profile('zh-TW'),'darwin').east,'Songti SC');
const untrusted='  A&B <w:lang w:val="en-US"/> 𭉝 㗩 𫬷\n\n空白  e\u0301';
d.first.body=untrusted;
assert.equal(docs.checked(d).sections[0].items.filter(p=>p.field==='body').map(p=>p.text).join('\n'),untrusted);
assert.equal(docs.restore(JSON.stringify(d)).first.body,untrusted);
assert.equal(docs.restore({...d,document:'en-SG',region:'US'}).first.body,untrusted);
assert.equal(docs.restore(d).second.body,d.second.body);
const pending={...d,secondary:''};
assert.equal(docs.restore(pending).second.title,d.second.title);
code(()=>docs.checked(pending),'error.hidden');
code(()=>docs.checked({...d,first:{...d.first,body:' '}}),'error.required');
code(()=>docs.checked({...d,date:''}),'error.invalidDate');
code(()=>docs.checked({...d,secondary:d.document}),'error.duplicate');
for(const marker of ['\u2067','\u200f','\u061c'])code(()=>docs.checked({...d,number:marker+'ABC'}),'error.rtl');
code(()=>docs.checked({...d,first:{...d.first,title:'\u200b\u200c'}}),'error.required');
code(()=>docs.checked({...d,first:{...d.first,body:'مرحبا'}}),'error.rtl');
code(()=>docs.checked({...d,second:{...d.second,body:'\ud800'}}),'error.character');
code(()=>docs.checked({...d,first:{...d.first,title:'x'.repeat(241)}}),'error.tooLong');
for(const value of [{...d,photo:'extra'},{...d,document:'fr'},{...d,first:{...d.first,image:'extra'}},{...d,format:'future'}])
 code(()=>docs.restore(value),'error.draft');
const notice=docs.create({kind:'通知',document:'en-SG'},true);
notice.first.to='';
assert.deepEqual(docs.validate(notice),[]);
assert.equal(docs.validate({...notice,kind:'函'})[0].field,'to');
const {font,collection}=require('./font-fixtures.cjs');
for(const f of [12,13]){
 const glyph=cov.fromFont(font(f));
 assert.equal(cov.inspect('𫬷𫬷',glyph).state,'mapped');
 assert.equal(cov.inspect('𫬷𭉝',glyph).missing[0],'U+2D25D');
 assert.equal(cov.inspect('𫬷\uFE00',glyph).state,'partial');
 assert.equal(cov.inspect('𫬷\uFE00',glyph).count,2);
}
assert.equal(cov.inspect('㗩',cov.fromFont(font(4))).state,'mapped');
assert.equal(cov.inspect('㗩𭉝',cov.fromFont(font(4))).state,'missing');
assert.equal(cov.inspect('𭉝').state,'unknown');
assert.equal(cov.inspect('',()=>true).state,'unknown');
for(const data of [font(12).subarray(0,60),font(2),Buffer.from('ttcf'),Buffer.alloc(10)])
 code(()=>cov.fromFont(data),'error.font');
for(const version of [1,2]){
 const data=collection(version),file=cov.open(data);
 assert.deepEqual(file.names,['Basic Han','Plane Two']);
 code(()=>file.select(),'error.font');
 code(()=>cov.fromFont(data),'error.font');
 code(()=>file.select(2),'error.font');
 assert.equal(file.select(0)(0x35e9),true);
 assert.equal(file.select(0)(0x2bb37),false);
 assert.equal(file.select(1)(0x2bb37),true);
 assert.equal(file.select(1)(0x35e9),false);
 assert.deepEqual(cov.inspect('㗩𫬷',file.select(1)).missing,['U+35E9']);
}
const malformed=collection();malformed.writeUInt32BE(0xfffffffe,16);
code(()=>cov.open(malformed),'error.font');
const outOfOrder=font(12);
outOfOrder.writeUInt32BE(0x1,84);
code(()=>cov.fromFont(outOfOrder),'error.font');
if(process.argv.includes('--reference-fonts')){
 // Shipped, redistributable fixtures in the base checkout only. Do not inspect system/user font directories.
 const expected={Song:['U+2BB37','U+2D25D'],LetterFang:['U+35E9','U+2BB37','U+2D25D','U+96FB']};
 for(const [name,missing] of Object.entries(expected)){
  const font=cov.open(fs.readFileSync(path.resolve(dir,'../../fonts',name+'.ttf')));
  const result=cov.inspect('㗩𫬷𭉝電梯ãç',font.select());
  assert.deepEqual(result.missing,missing,name);
  console.log(JSON.stringify({fixture:name,...result}));
 }
}
const only=vm.runInContext(read('document.js')+'\n;letterLocaleDocument',limited);
assert.ok(only.create({document:'zh-HK'}).date);
assert.rejects(only.docx(JSON.parse(snapshot)),err=>err.code==='error.dependency').then(()=>{
 console.log(JSON.stringify({locales:langs.length,templates:catalog.items.size,groups:catalog.groups.size,
  labels:Object.keys(db.messages).length,offlineIntl:true,frame:'standalone',cmap:[4,12,13],collections:[1,2],result:'PASS'}));
}).catch(e=>{console.error(e);process.exitCode=1});
