// Compare the actual inert desktop tables to the full, standalone resources.
// CI only runs the full comparison, which does not depend on a user's locale.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const root=path.join(__dirname,'../..');

module.exports=function check(file){
 require('./host-tables.cjs');
 const html=fs.readFileSync(file,'utf8'),blocks=new Map(),reads=[];
 for(const item of html.matchAll(/<script type="application\/json" id="(laI18n-[A-Za-z0-9-]+)">([^<]*)<\/script>/gu)){
  assert(!blocks.has(item[1]),'duplicate '+item[1]);
  blocks.set(item[1],item[2]);
 }
 const source=html.split('<script id="laAppLocale">')[1].split('\nconst letterLocaleCoverage=')[0];
 const program=source+'\nreturn {ui:letterLocale,data:letterLocaleResources};})();';
 const document={getElementById(id){
  assert(blocks.has(id),'unexpected resource '+id);
  reads.push(id);return {textContent:blocks.get(id)};
 }};
 const {ui,data}=vm.runInNewContext(program,{document,Intl},{timeout:5000});
 assert.deepEqual(reads,[]);
 assert.equal(ui.text('zh-CN','menu.save'),'保存草稿');
 assert.equal(ui.templateName('工作联系函','zh-CN'),'工作联系函');
 assert.equal(ui.templateName('unknown/path','zh-CN','fallback'),'fallback');
 assert.equal(ui.templateName('tw-letter','zh-CN','fallback'),'台湾地区公函');
 assert.equal(ui.templateName('HK/official-correspondence/3.2021-01/zh-Hant/vertical','zh-CN'),'香港政府公函（直式）');
 assert.equal(ui.templateName('missing/letter','zh-CN','自定义标题'),'自定义标题');
 assert.deepEqual(reads,['laI18n-common-keys','laI18n-common-cn','laI18n-catalog-keys']);
 const startKeys=JSON.parse(blocks.get('laI18n-common-keys'));
 assert.ok(startKeys.length<=24&&startKeys.includes('menu.save')&&startKeys.includes('surface.scope'));
 assert.ok(startKeys.includes('template.tw-letter'));
 const labelsOnly=data.chromeKeys(true);
 assert.equal(typeof labelsOnly.get,'undefined');
 assert.equal(reads.at(-1),'laI18n-chrome');
 assert.ok(!reads.includes('laI18n-chrome-ids')&&!reads.includes('laI18n-other-cn'));
 const baseline=JSON.parse(execFileSync('python3',['-IB','-X','utf8','-c',String.raw`
import json, runpy
from pathlib import Path
here=Path("src/app-locale")
def load(p):
    return json.loads(p.read_text(encoding="utf8"))
labels={**load(here/"labels.json"),**load(here/"journal.json")}
data=runpy.run_path("src/locale/bundle.py")["locale_data"](True,extra_messages=labels)
print(json.dumps(data, ensure_ascii=False).replace("%%VERSION%%",load(Path(".codex-plugin/plugin.json"))["version"]))
`],{cwd:root,encoding:'utf8',maxBuffer:2**21}));
 const chrome=data.chromeKeys(),journal=data.journalKeys(),expected=new Map();
 for(const [key,row] of Object.entries(baseline.messages)){
  if(key.startsWith('journal.'))assert.equal(journal.get(row[0]),key);
  if(/^(?:app|menu|field|editor|layout|format|library|file|project|header|panel|hint|settings|surface)\./u.test(key)
     &&!row[0].includes('{')&&!expected.has(row[0]))expected.set(row[0],key);
 }
 assert.deepEqual(Array.from(chrome.keys()),Array.from(expected.keys()));
 assert.deepEqual(Array.from(labelsOnly),Array.from(expected.keys()));
 for(const [label,id] of expected)assert.equal(chrome.get(label),id);
 let n=0;
 for(const tag of ui.supported){
  const c=baseline.profiles.columns.indexOf(baseline.profiles.locales[tag].ui);
  assert(c>=0);
  for(const table of ['catalog','messages'])for(const [key,row] of Object.entries(baseline[table])){
   const expect=baseline.variants[tag]?.[table]?.[key]||row[c]||row[0];
   const actual=table==='catalog'?ui.templateName(key,tag):ui.text(tag,key);
   assert.equal(actual,expect,tag+' '+key);n++;
   if(table==='messages'&&key.startsWith('template.')&&!Object.hasOwn(baseline.catalog,key.slice(9))){
    assert.equal(ui.templateName(key.slice(9),tag,'fallback'),expect,tag+' lookup '+key);
   }
  }
  assert.equal(ui.templateName('__proto__',tag,'safe'),'safe');
  assert.equal(ui.text(tag,'not.a.key'),'not.a.key');
 }
 assert.equal(ui.text('xx','menu.save'),'保存草稿');
 assert.equal(ui.text('en-US','menu.save'),'Save draft');
 assert.equal(ui.text('zh-CN','menu.save'),'保存草稿');
 console.log('PASS',n,'desktop language and catalogue lookups; lazy reads, explicit overrides and fallback');
};
