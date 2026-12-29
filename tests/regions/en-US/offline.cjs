// Assemble a disconnected interactive review page with the repository ZIP writer.
'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const read=name=>fs.readFileSync('src/'+name,'utf8');
const src=['font-library','layout','marks','docx','regions/en-US/index','regions/en-US/editor']
 .map(s=>read(s+'.js')).join('\n')
 .replace("'%%PRINT_RULES%%'",()=>read('print-rules.json'))
 .replace("JSON.parse('%%FACES%%')",()=>read('faces.json'));
if(/<\/script/i.test(src)||src.replaceAll('%%FIELDS%%','').includes('%%'))throw Error('Unexpected source fragment');
const js=src+`
mountUS(document.querySelector("main"),{packParts:makeDocx({},{}).packParts,
 printDraft:typeof window.print==='function'?({page:g})=>{
  const style=document.querySelector('#paper');
  style.textContent='@page{size:letter;margin:'+g.t/20+'pt 72pt 72pt}';
  window.print();
 }:null});`;
new vm.Script(js);
const html='<!doctype html><html lang="en-US"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; script-src &apos;unsafe-inline&apos;; style-src &apos;unsafe-inline&apos;"><title>US correspondence · local drafting</title><style>body{margin:0;color-scheme:light dark}'+read('regions/en-US/editor.css')+'@media print{.us-desk,.us-desk>div{display:block;max-height:none;overflow:visible;padding:0;margin:0;background:white}.us-desk>div:first-child,.us-desk>div:last-child>:not(article){display:none}.us-sheet{width:auto;min-height:0;border:none;padding:0!important}.us-sheet>div{orphans:2;widows:2}}</style><style id="paper">@page{size:letter;margin:1in}</style><main></main><script>'+js+'</script></html>';
fs.writeFileSync(process.argv[2],html,{flag:'wx'});
