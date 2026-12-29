// Generates a local preview only. Do not add it to the release manifest.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../../../src');
const get=file=>fs.readFileSync(path.join(root,file),'utf8');
const content=['layout','font-library','marks','project-docx','docx','regions/zh-TW/index','regions/zh-TW/ui']
  .map(file=>get(file+'.js')).join('\n;\n')
  .replace("'%%PRINT_RULES%%'",()=>JSON.stringify(JSON.parse(get('print-rules.json'))))
  .replace("JSON.parse('%%FACES%%')",()=>JSON.stringify(JSON.parse(get('faces.json'))))
  .replace(/<\/script/gi,'<\\/script');
if (!process.argv[2]) throw Error('請指定獨立預覽 HTML 輸出路徑。');
const markup=[
  '<!doctype html><html lang="zh-TW" class="tw-demo"><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; font-src \'self\'; img-src data:; base-uri \'none\'; form-action \'none\'">',
  '<title>臺灣地區公函 · 離線編輯</title><style>@page {size:A4 portrait;margin:0}',get('regions/zh-TW/style.css'),'</style></head>',
  '<body><main id="editor"><noscript>請開啟 JavaScript，以使用本機公函編輯及匯出功能。</noscript></main>',
  '<script>(()=>{','"use strict";',content,
  'letterZhTWUI.mount(document.getElementById("editor"),{standalone:true});',
  '})();</script></body></html>'
].join('\n');
fs.writeFileSync(process.argv[2],markup,{encoding:'utf8',flag:'wx'});
