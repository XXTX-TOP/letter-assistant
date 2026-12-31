// Self-contained regional editor for offline review. No external resources or bundled fonts.
const fs=require('node:fs'),path=require('node:path');
function build(){
  const read=file=>fs.readFileSync(path.resolve(__dirname,file),'utf8');
  const sources=['../../layout.js','../../font-library.js','../../marks.js','../../docx.js','letters.js','examples.js','editor.js'];
  const code=sources.map(read).join('\n;\n')
    .replace("'%%PRINT_RULES%%'",()=>JSON.stringify(require('../../print-rules.json')))
    .replace("JSON.parse('%%FACES%%')",()=>JSON.stringify(require('../../faces.json')));
  if(/<\/script/i.test(code)) throw Error('Unexpected closing script tag');
  return read('index.html')
    .replace('<link rel="stylesheet" href="letters.css">',()=>'<style>'+read('letters.css')+'</style>')
    .replace(/<script src=[\s\S]*<\/script>/,()=>'<script>\n'+code+'\n</script>');
}
if(require.main===module)fs.writeFileSync(process.argv[2]||'UK-letters.html',build(),{flag:'wx'});
module.exports=build;
