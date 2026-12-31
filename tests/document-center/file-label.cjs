'use strict';
// Check only the real filter, translated labels and snapshot, without opening a window.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=name=>fs.readFileSync('src/document-center/'+name+'.js','utf8');
const view=src('view');
function part(from,to){
 const begin=view.indexOf(from),end=view.indexOf(to,begin);
 assert.ok(begin>=0&&end>begin);
 return view.slice(begin,end);
}
const rows=Object.freeze([
 {id:'x-1',source:'external',kind:'文件',title:'GB-reply.docx'},
 {id:'x-2',source:'external',kind:'Resident enquiry',title:'302.docx'},
 {id:'s-1',source:'shelf',kind:'文件',title:'303.json'},
 {id:'r-1',source:'recovery',kind:'File',title:'304.json'}
].map(row=>Object.freeze({...row,version:'rev-1',favorite:true,accessed:Date.now()})));
const kind={value:''};
const c=vm.createContext({rows,disposed:false,sort:{value:'title'},
 search:{value:''},facets:new Map([['date',{value:'today'}],['kind',kind]]),
 setOptions(el,entries,value){el.entries=entries;el.value=value}});
const api=vm.runInContext(src('strings')+'\n'+part(' function fold(',' function setOptions(')+
 part('  let state = {rows:[], templates:[]};','  let [mode,order]')+
 part('  function filterChoices(previous)','  function formatOf(')+
 part('  function update(next)','    const ui = state.ui')+
 `   }
     collator = new Intl.Collator(state.ui);
     tab = 'favorites';
     filterChoices(previous);
     return {...state,strings:words};
   }
   ({update,key:row=>kindKey(row),name:row=>kindName(kindKey(row)),
     find:term=>{search.value=term;return selectedRows(kindLabels).rows.map(r=>r.id)}})`,c);
const snapshots=[];
for(const [ui,label] of Object.entries({'zh-Hans-CN':'文件','zh-Hant-HK':'檔案','zh-Hant-MO':'檔案','zh-Hant-TW':'檔案',
 'en-GB':'File','en-US':'File','en-SG':'File','pt-MO':'Ficheiro'})){
 snapshots.push(api.update({ui,rows}));
 const key=api.key(rows[0]);
 if(snapshots.length===1)kind.value=key;
 assert.equal(kind.value,key,ui);
 assert.equal(kind.entries.find(([value])=>value===key)[1],label);
 assert.equal(api.name(rows[0]),label);
 assert.deepEqual(Array.from(api.find(label)),['x-1']);
 assert.deepEqual(Array.from(api.find('gb-reply')),['x-1']);
 for(const row of rows.slice(1))assert.equal(api.name(row),row.kind);
}
assert.equal(rows[0].kind,'文件');
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(snapshots),{flag:'wx'});
console.log('PASS eight languages: label, search, stable kind, date and favourite filters, literal user kinds');
