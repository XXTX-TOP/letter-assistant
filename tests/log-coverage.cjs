// Offline coverage guard. This inventories emitters and common new UI actions.
// It is not a substitute for the corresponding host or behavior tests.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),matrix='docs/log-coverage.md';
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const environment={window:{addEventListener(){}},document:{addEventListener(){}},navigator:{},
 setTimeout:()=>0,clearTimeout(){},performance:{now:()=>0}};
vm.runInNewContext(read('src/diagnostics.js'),environment,{timeout:2000});
const {rules}=environment.letterLog;
const begin=Object.keys(rules).filter(code=>code.endsWith('_BEGIN')).map(code=>code.slice(0,-6));
const signals=Object.keys(rules).filter(code=>code.startsWith('CP_'));
const measured=new Set(['FONT','SAVE','WORD','FILE','PDF']);
const required=new Set([...signals,...begin]);
const adapters=new Map([
 ['src/document-center/launch.js',['CENTER_HOME','await center(warning?']],
 ['src/document-center/session.js',['CENTER_HOME','router.home()']],
 ['src/document-center/view.js',['CENTER_STAR','action(name,id)']],
 ['packaging/DocumentCenter.swift',['CENTER_STAR','send("favorite", row.id)']],
 ['packaging/MacCenterHost.swift',['CENTER_OPEN','window.letterDocumentCenter.file(data)']],
 ['packaging/MacWorkspace.swift#CENTER_HOME',['CENTER_HOME','centerCommand?("home")']],
 ['packaging/main.swift#CENTER_HOME',['CENTER_HOME','browser?.goHome()']],
 ['packaging/ofd/reader.js',['LOCAL_OFD','dataset.readResult']],
 ['packaging/MacWorkspace.swift',['UI_LANGUAGE','send("language","")']],
 ['packaging/PersonalPreview.swift',['PREVIEW_PREF','window.letterPersonal?.apply(name,on)']]
]);
const sourceName=/^(?:src|packaging|local_ai|office)\/[\w./-]+\.(?:js|swift|py|ts)$/;
const testName=/^tests\/[\w./-]+\.(?:cjs|js|swift|py|sh|ts)$/;
function entries(markdown){
 const rows=[];
 for(const line of markdown.split(/\r?\n/u)){
  if(!line.startsWith('|')||line.startsWith('| 平台与操作')||line.startsWith('|---'))continue;
  const row=line.split('|').slice(1,-1).map(cell=>cell.trim());
  assert(row.length===6&&row.every(col=>col.length>0),'incomplete coverage row');
  const [,file,,events,test]=row;
  assert(sourceName.test(file)&&testName.test(test)&&![file,test].some(x=>x.includes('..')),'invalid matrix path');
  rows.push({file,names:events.split(/\s+/),test,line});
 }
 return rows;
}
function check(rows,load=read){
 const seen=new Set(),relayed=new Set();
 for(const {file,names,test} of rows){
  const text=load(file).replace(/^\s*\/\/.*$/gm,'');
  assert(load(test).length>0,'empty test for '+file);
  for(const item of names){
   if(item.startsWith('→')){
    const [id,marker]=adapters.get(file+'#'+item.slice(1))||adapters.get(file)||[];
    assert(id===item.slice(1)&&text.includes(marker),'unknown relay '+file);
    relayed.add(id);continue;
   }
   assert(/^[A-Z][A-Z_]+$/.test(item),'invalid event label');
   assert(required.has(item)||Object.hasOwn(rules,item),'unregistered '+item);
   assert(text.includes("'"+item+"'")||text.includes('"'+item+'"'),'missing event '+item+' in '+file);
   if(begin.includes(item)){
    const method=measured.has(item)?'measure':'operation';
    const bind=new RegExp('(?:letterLog|journal)\\??\\.'+method+'(?:\\?\\.)?\\(');
    assert(bind.test(text),'missing binding '+item+' in '+file);
    for(const suffix of measured.has(item)?['BEGIN','CANCEL']:['BEGIN','OK','FAIL','CANCEL'])
     assert(Object.hasOwn(rules,item+'_'+suffix),'missing result '+item+'_'+suffix);
   }
   seen.add(item);
  }
 }
 for(const name of new Set([...required,...relayed]))assert(seen.has(name),'uncovered '+name);
 for(const dep of adapters.values())assert(relayed.has(dep[0]),'unbound relay '+dep[0]);
 for(const [key,[id]] of adapters)assert(rows.some(r=>r.file===key.split('#')[0]&&r.names.includes('→'+id)),'missing relay file '+key);
 return seen;
}
const ui=/\.(?:onclick|onchange|onsubmit)\s*=|addEventListener\(\s*['"](?:click|change|submit|drop)['"]|@IBAction\b|@objc\s+(?:(?:private|public|internal)\s+)?func\b|NSMenuItem\(|func\s+userContentController\(|\.add_parser\(|registerCommand\(/;
function newEntry(diff){
 return diff.split(/\r?\n/).some(line=>line.startsWith('+')&&!line.startsWith('+++')&&
    !/^\+\s*(?:\/\/|#)/.test(line)&&ui.test(line));
}
function verifyChanges(rows,changes,docLines,files){
 for(const file of changes){
  const cases=rows.filter(r=>r.file===file&&docLines.has(r.line));
  assert(cases.length,'new entry requires changed coverage row for '+file);
  assert(cases.some(r=>files.has(r.test)),'new entry requires corresponding test for '+file);
 }
}
function checkBase(base,rows){
 assert(/^[a-f0-9]{40}$/i.test(base),'use a full commit SHA for --base');
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024});
 git('cat-file','-e',base+'^{commit}');
 const only=['--','src','packaging','local_ai','office','tests',matrix];
 const untracked=new Set(git('ls-files','-z','--others','--exclude-standard',...only).split('\0').filter(Boolean));
 const files=new Set([...untracked,...git('diff','--name-only','--diff-filter=ACMRT','-z',base,...only).split('\0').filter(Boolean)]);
 const diff=file=>untracked.has(file)?read(file).split('\n').map(line=>'+'+line).join('\n'):
  git('diff','--no-ext-diff','--no-textconv','--unified=0',base,'--',file);
 const changed=[...files].filter(file=>sourceName.test(file)&&newEntry(diff(file)));
 const lines=new Set(diff(matrix).split(/\r?\n/).filter(line=>line.startsWith('+|')).map(line=>line.slice(1)));
 verifyChanges(rows,changed,lines,files);
 console.log('PASS checked new UI registrations in',changed.length,'changed files');
}
const rows=entries(read(matrix));
check(rows);
// Negative controls must fail even when all the other rows are present.
assert.throws(()=>check(rows.filter(row=>!row.names.includes('WORD_COPY'))),/uncovered WORD_COPY/);
assert.throws(()=>check(rows.filter(row=>row.file!=='src/document-center/session.js')),/missing relay file/);
assert.throws(()=>check(rows,f=>f==='src/document-center/home.js'?read(f).replaceAll("'CENTER_NEW'","'REMOVED'"):read(f)),/missing event CENTER_NEW/);
assert.throws(()=>check(rows,f=>f==='src/word-editor.js'?read(f).replaceAll("'WORD_COPY'","'REMOVED'"):read(f)),/missing event WORD_COPY/);
assert.throws(()=>check(rows,f=>f==='src/guide.js'?read(f).replaceAll('.measure?.(','.missing?.('):read(f)),/missing binding FONT/);
assert(newEntry("+  node.addEventListener('click',invoke)"));
assert(newEntry('+    @objc private func newAction() {'));
assert(!newEntry("-  old.onclick=fn\n+ // removed old.onclick=fn"));
const sample=rows.find(row=>row.names.includes('WORD_COPY'));
assert.throws(()=>verifyChanges(rows,[sample.file],new Set(),new Set([sample.test])),/coverage row/);
assert.throws(()=>verifyChanges(rows,[sample.file],new Set([sample.line]),new Set()),/corresponding test/);
console.log('PASS',begin.length,'operations,',signals.length,'completion stages,',rows.length,'coverage rows and negative controls');
if(process.argv.length>2){
 assert(process.argv.length===4&&process.argv[2]==='--base','expected --base <SHA>');
 checkBase(process.argv[3],rows);
}
