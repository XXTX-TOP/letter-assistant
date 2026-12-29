// Produce one offline page. No host hooks, remote resources, private faces or default stationery.
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,f),'utf8');
function build({official=false}={}){
 const preview=read('../preview.js');
 function part(start,end){
  const a=preview.indexOf(start),b=preview.indexOf(end,a);
  if(a<0||b<=a)throw Error('Preview adapter needs review: '+start);
  return preview.slice(a,b);
 }
 const js=[
  read('../layout.js').replace("'%%PRINT_RULES%%'",()=>read('../print-rules.json')),
  read('../font-library.js').replace('%%FACES%%','[]'),read('../marks.js'),
  read('../docx.js'),read('../project-docx.js'),read('index.js'),
  part('let heights=new Map()','const projectFrames='),part('function plainParagraphNode(','function needsCaretFollow('),
  read('../project-preview.js'),'const officialHost='+Boolean(official)+';',read('editor.js')
 ].join('\n');
 if(/<\/script/i.test(js))throw Error('Unexpected script terminator');
 const shell=read('shell.html');
 return (official?shell.replace("default-src 'none';","default-src 'none';connect-src 'self';"):shell).replace('/*bundle*/',()=>js);
}
if(require.main===module)fs.writeFileSync(process.argv[2],build(),{flag:'wx'});
module.exports=build;
