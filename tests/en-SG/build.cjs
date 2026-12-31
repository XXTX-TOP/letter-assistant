// Build the optional offline demo from trusted repository sources only.
const fs=require('node:fs'),path=require('node:path');
const load=name=>fs.readFileSync(path.join(__dirname,'../../src',name),'utf8');
const regional=file=>load('regions/en-SG/'+file);
const scripts=[
  load('layout.js').replace("'%%PRINT_RULES%%'",()=>load('print-rules.json')),
  load('font-library.js').replace("JSON.parse('%%FACES%%')",()=>load('faces.json')),
  load('marks.js'),load('docx.js'),regional('index.js'),regional('editor.js')
].join('\n;\n');
const page=`<!doctype html><html lang="en-SG"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'">
<title>Singapore · English correspondence</title>
<style>body{margin:0}@page{size:A4;margin:22mm}${regional('editor.css')}</style>
<main></main><script>
${scripts.replace(/<\/script/gi,'<\\/script')}
mountEnSG(document.querySelector('main'),{
  packParts:makeDocx({},{}).packParts,
  print:typeof window.print==='function'?()=>window.print():null,
  save(blob,name){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=name;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
});
</script></html>`;
fs.writeFileSync(process.argv[2],page,{flag:'wx'});
