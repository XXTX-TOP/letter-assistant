// Offline page. Share the host ZIP writer and its default dependencies only.
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.resolve(__dirname,name),'utf8');
const core=name=>read('../../src/'+name);
function build(){
  const js=[
    core('layout.js').replace("'%%PRINT_RULES%%'",()=>JSON.stringify(JSON.parse(core('print-rules.json')))),
    core('font-library.js').replace("'%%FACES%%'",()=>JSON.stringify(core('faces.json'))),
    core('marks.js'),core('docx.js'),read('macau.js'),read('word.js'),read('panel.js')
  ].join('\n;\n');
  if(/<\/script|%%PRINT_RULES%%|%%FACES%%/i.test(js))throw Error('Unexpected inline resource');
  return read('panel.html.in').replace('/* MACAU_BUNDLE */',()=>js);
}
if(require.main===module) fs.writeFileSync(process.argv[2]||'macau.html',build());
module.exports=build;
