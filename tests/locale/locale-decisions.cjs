'use strict';
// Re-derive the outstanding decisions from both sources. Proposed names must stay out of the editor.
// Usage: node tests/locale/locale-decisions.cjs <host.js> <decisions.json> <word-manifest.py --out>
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {isDeepStrictEqual:same}=require('node:util');
const [app,decisionFile,manifest]=process.argv.slice(2);
if(!app||!decisionFile||!manifest)throw Error('Pass the merged host JS, decisions.json and word-manifest.py --out file');
const base=path.resolve(__dirname,'../../src/locale');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const {rows,actions}=read(manifest),decisions=read(decisionFile);
const {l,ui,db}=vm.runInNewContext(fs.readFileSync(app,'utf8')+
 '\n;({l:letterLocale,ui:letterLocaleUI,db:letterLocaleResources})',{Intl});
const content=name=>read(path.join(base,'content',name+'.json'));
const core=name=>read(path.join(base,name+'.json'));
const labels={...content('messages'),...content('supplement')};
const variants=core('variants'),source=core('catalog'),messages=core('messages'),profile=core('profiles');
const local=Object.fromEntries(Object.keys(variants).map(tag=>[tag,content(tag)]));
const delta=new Map(),catalogueKeys=new Map();
function record(key,original,proposed,id){
 if(original===undefined||same(original,proposed))return;
 assert.ok(!delta.has(key),key);
 delta.set(key,{original,proposed,id});
}
for(const [key,row] of Object.entries(labels)){
 const name=/^(template|category)\./u.test(key),id=name?row[0]:key;
 if(name){assert.ok(!catalogueKeys.has(id),id);catalogueKeys.set(id,key)}
 record(key,(name?source:messages)[id],row,id);
 for(const [tag,r] of Object.entries(local)){
  if(Object.hasOwn(r,key))record(tag+'/'+key,variants[tag][name?'catalog':'messages'][id],r[key],id);
 }
}
assert.ok(!Object.hasOwn(db,'review')&&!Object.hasOwn(db,'suggested'));
assert.equal(delta.size,130);assert.equal(decisions.length,delta.size);
assert.equal(new Set(decisions.map(d=>d.key)).size,delta.size);
const trial=JSON.parse(JSON.stringify({catalog:db.catalog,variants:db.variants}));
const counts={templates:0,categories:0,regional:0,keep:0,adjust:0};
const pending=[];
for(const {key,core,proposed,suggested,changed,status} of decisions){
 const item=delta.get(key);assert.ok(item,key);
 assert.deepEqual(core,item.original,key);assert.deepEqual(proposed,item.proposed,key);
 assert.equal(changed,!same(core,suggested),key);
 assert.match(status,/待地区复核/u);
 const id=item.id,tag=key.includes('/')?key.split('/')[0]:'';
 assert.ok(Object.hasOwn(source,id),key);
 const actual=tag?trial.variants[tag].catalog:trial.catalog;
 assert.deepEqual(actual[id],core,key+' must not be overwritten');
 if(tag)counts.regional++;else if(key.startsWith('category.'))counts.categories++;else counts.templates++;
 if(changed){
  counts.adjust++;
  if(!tag)assert.equal(suggested[0],id,'persistent template id');
  actual[id]=suggested;
 }else counts.keep++;
 pending.push({key,id,changed});
}
assert.deepEqual(counts,{templates:118,categories:10,regional:2,keep:93,adjust:37});
assert.deepEqual(Object.keys(db.catalog).sort(),Object.keys(source).sort());
const impact={},futureRibbon=[],addedOverrides=[],ids=Object.keys(source);
const inReview=new Set(pending.map(d=>d.id));
const commands=new Map(Object.entries(actions).filter(([,a])=>a[0]==='new').map(([cmd,[,id]])=>[id,'Label.choice.'+cmd.slice(7)]));
for(const tag of l.supported){
 const col=profile.columns.indexOf(profile.locales[tag].ui);
 const word=profile.locales[tag].word,applied=new Set(),potential=new Set();
 const changes=[];
 const screen=ui.entries(ids,tag);
 assert.deepEqual(Array.from(screen,r=>r.id),ids);
 for(const {id,label} of screen){
  const fallback=variants[tag]?.catalog[id]??source[id][col];
  const expected=variants[tag]?.catalog[id]??local[tag]?.[catalogueKeys.get(id)]??source[id][col];
  if(label!==fallback){
   assert.equal(variants[tag]?.catalog[id],undefined,id);
   addedOverrides.push({tag,id,inReview:inReview.has(id),fallback,label});
  }
  assert.equal(label,expected,tag+' '+id);
  assert.equal(applied.has(label),false,tag+' '+label);applied.add(label);
  const proposed=trial.variants[tag]?.catalog[id]??trial.catalog[id][col];
  assert.ok(typeof proposed==='string'&&proposed.trim(),id);
  assert.ok(!potential.has(proposed),tag+' duplicate proposal '+proposed);potential.add(proposed);
  if(proposed!==label)changes.push(id);
  if(commands.has(id)){
   const key=commands.get(id);assert.equal(rows[key][word],label);
   if(proposed!==label)futureRibbon.push({tag,id,key,current:label,suggested:proposed});
  }
 }
 assert.notEqual(l.text(tag,'menu.proof'),l.text(tag,'menu.proofread'));
 impact[tag]=changes;
}
console.log(JSON.stringify({status:'PASS',disposition:'comparison only, no approval or replacement',
 validated:pending.length,counts,catalogue:ids.length,languages:l.supported.length,
 duplicates:0,changedRegionalLabels:addedOverrides.length,alsoInReview:addedOverrides.filter(d=>d.inReview).length,
 addedOverrides,proposedLabelChanges:Object.values(impact).flat().length,impact,futureRibbon,pending},null,2));
