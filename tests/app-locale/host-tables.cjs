'use strict';
// Observe literal construction in an isolated copy, without timing or opening
// the editor. The desktop page has its own translator and only exports this API.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const letterLocale=require('../../src/locale');
const source=fs.readFileSync(require.resolve('../../src/locale/controls.js'),'utf8');
const made=[];
const instrumented=source.replace(/const (hooks|alt|titles|shortcuts)=(\{[^;]+\});/gu,'const $1=capture("$1",$2);');
const api=vm.runInNewContext(instrumented+'\nletterLocaleUI',{
 letterLocale,capture(name,table){made.push([name,Object.keys(table).length]);return table}
},{timeout:500});
const menu={nodeType:3,data:'打开草稿'};
const filter={hasAttribute:()=>true,setAttribute(name,value){this[name]=value}};
const font={childNodes:[]};
const selectors={'#open':{childNodes:[menu]},'#typeFilter':filter,'#fontToggle':font};
const root={querySelector:key=>selectors[key]||null};
api.entries(['工作联系函'],'zh-Hans-CN');
const initial=made.length;
api.hostChrome(root,'en-US');
assert.equal(menu.data,'Open draft');
assert.equal(filter['aria-label'],'Search templates');
assert.equal(filter.title,'Search templates (⌘ / Ctrl + K)');
assert.equal(font.title,letterLocale.text('en-US','hint.setFont'));
const first=made.length;
api.hostChrome(root,'pt-MO');
assert.equal(menu.data,'Abrir rascunho');
assert.equal(filter.placeholder,'Pesquisar modelos');
api.hostChrome(root,'zh-Hans-CN');
assert.equal(menu.data,'打开草稿');
assert.equal(filter.title,'搜索模板 (⌘ / Ctrl + K)');
console.log(JSON.stringify({initial,first,afterSwitch:made.length,tables:Object.fromEntries(made)}));
assert.deepEqual(made.map(([key])=>key).sort(),['alt','hooks','shortcuts','titles']);
assert.equal(first,4);
assert.equal(initial,0);
