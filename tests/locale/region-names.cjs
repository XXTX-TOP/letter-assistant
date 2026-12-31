'use strict';
// Run with no arguments for CommonJS. Pass a --host bundle path to also check its browser entry.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const catalog=require('../../src/catalog.js');
const base=[...catalog.groups.keys(),...catalog.items.keys()];
const hk='HK/official-correspondence/3.2021-01/zh-Hant/';
const ids=['tw-letter',hk+'horizontal',hk+'vertical'];
const labels={
 'zh-Hans-CN':['台湾地区公函','香港政府公函（横式）','香港政府公函（直式）'],
 'zh-Hant-HK':['台灣地區公函','香港政府公函（橫式）','香港政府公函（直式）'],
 'zh-Hant-TW':['臺灣地區公函','香港政府公函（橫式）','香港政府公函（直式）'],
 'en-GB':['Official letter (Taiwan)','Hong Kong Government letter (horizontal)','Hong Kong Government letter (vertical)'],
 'pt-MO':['Ofício (Taiwan)','Ofício do Governo de Hong Kong (horizontal)','Ofício do Governo de Hong Kong (vertical)']
};
labels['zh-Hant-MO']=labels['zh-Hant-HK'];
labels['en-US']=labels['en-SG']=labels['en-GB'];

function verify(l,ui,mode){
 const names=ids.map(id=>({dataset:Object.freeze({laTemplate:id}),textContent:id}));
 const root={querySelectorAll:key=>key==='[data-la-template]'?names:[]};
 for(const tag of l.supported){
  const expected=labels[tag];
  assert.deepEqual(ids.map(id=>l.templateName(id,tag)),expected,mode+' '+tag);
  ui.updateLabels(root,tag);
  assert.deepEqual(names.map(el=>el.textContent),expected);
  assert.deepEqual(names.map(el=>el.dataset.laTemplate),ids);
  assert.deepEqual(Array.from(ui.entries(base,tag),x=>x.id),base,'Do not auto-register regional adapters');
  const all=[...base,...ids];
  for(const [n,id] of ids.entries()){
   for(const query of [id,expected[n]]){
    assert.deepEqual(Array.from(ui.entries(all,tag,query),x=>x.id),[id],query);
   }
  }
  for(const unknown of ['custom-id','tw-letter/v1','template.tw-letter',hk+'other','__proto__','constructor'])
   assert.equal(l.templateName(unknown,tag),unknown);
 }
 assert.equal(l.templateName(ids[0],'zh-TW'),labels['zh-Hant-TW'][0]);
 assert.equal(l.templateName(ids[1],'zh_HK'),labels['zh-Hant-HK'][1]);
 assert.equal(l.templateName(ids[2],'en-AU'),labels['en-GB'][2]);
 assert.equal(l.templateName(ids[0],'und'),labels['zh-Hans-CN'][0]);
 assert.equal(l.templateName('电梯保养通知','en-US'),'Elevator maintenance notice');
 assert.equal(l.templateName('电梯保养通知','en-GB'),'Lift maintenance notice');
 console.log(JSON.stringify({mode,locales:l.supported.length,regional:ids.length,original:base.length,result:'PASS'}));
}
verify(require('../../src/locale'),require('../../src/locale/controls.js'),'CommonJS');
if(process.argv[2]){
 const host=vm.runInNewContext(fs.readFileSync(process.argv[2],'utf8')+'\n;[letterLocale,letterLocaleUI]',{});
 verify(...host,'host');
}
