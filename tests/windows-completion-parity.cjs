'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'), dist=path.join(root,'dist/windows-native');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const fixed=require('./windows-completion-matrix.cjs'), read=name=>JSON.parse(fs.readFileSync(path.join(__dirname,name),'utf8'));
const cases=[...fixed,...read('original-office-completion-fixture.json'),...read('original-office-completion-natural-fixture.json'),...read('original-office-completion-third-fixture.json'),...read('original-office-completion-fourth-fixture.json'),...read('original-office-completion-fifth-fixture.json'),...read('original-office-completion-sixth-fixture.json'),...read('original-office-completion-seventh-fixture.json'),...read('original-office-completion-seventh-coverage-fixture.json'),...read('original-office-completion-eighth-fixture.json'),...read('original-office-completion-eighth-coverage-fixture.json'),...read('original-office-completion-ninth-fixture.json'),...read('original-office-completion-ninth-coverage-fixture.json'),...read('original-office-completion-tenth-fixture.json'),...read('original-office-completion-tenth-coverage-fixture.json'),...read('original-office-completion-eleventh-fixture.json'),...read('original-office-completion-eleventh-coverage-fixture.json'),...read('original-office-completion-twelfth-fixture.json'),...read('original-office-completion-twelfth-coverage-fixture.json')];
const shared=fs.readFileSync(path.join(dist,'shared.js'),'utf8');
const modules=['phrase-index','general-office-lexicon','professional-word-candidates','original-office-completion','completion-policy'];
const matching=execFileSync('python3',['-B','-c','from pathlib import Path; from completion_catalog import embed_completion; root=Path("."); parts=["phrase-index","general-office-lexicon","professional-word-candidates","original-office-completion","completion-policy"]; print(embed_completion("\\n".join((root/"src"/(p+".js")).read_text(encoding="utf-8") for p in parts),root),end="")'],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
assert(shared.includes(matching),'native shared completion source');
assert(fs.readFileSync(path.join(root,'dist/LetterAssistant.html'),'utf8').includes(matching),'portable completion source');

assert.deepEqual(fs.readFileSync(path.join(dist,'resource100.bin')),Buffer.concat([Buffer.from(shared),Buffer.from([0])]));
const pre='var emitted=[];globalThis.__emit=(...a)=>emitted.push(a.map(String));';
const post='var cases='+JSON.stringify(cases)+ ';\n'+String.raw`
(function(){
 const must=(v,label)=>{if(!v)throw Error(label)};
 nativeRequest('list','');const menu=new Set(emitted.filter(r=>r[0]==='menu').map(r=>r[1]));
 const ordered=new Map(),results=[],bodies=new Set();for(let i=0;i<cases.length;i++){const r=cases[i];if(!ordered.has(r.kind))ordered.set(r.kind,[]);ordered.get(r.kind).push(i)}
 for(const [kind,ids] of ordered){
   let native=false,before='';
   if(menu.has(kind)){emitted=[];nativeRequest('init',kind);native=emitted.some(r=>r[0]==='field'&&r[1]==='body');
    if(native){nativeRequest('set',JSON.stringify({body:'合成原稿。'}));before=nativeRequest('draft','');bodies.add(kind)}}
   for(const i of ids){const c=cases[i],decision=letterCompletionPolicy.resolve(kind,c.input);let rows=null;
    if(native){emitted=[];nativeRequest('completion',JSON.stringify({prefix:c.input}));rows=emitted;
     const expected=decision?[['completion',decision.source,decision.suffix||'',String(decision.count),...decision.alternatives]]:[];
     must(JSON.stringify(rows)===JSON.stringify(expected),'typed native decision '+i);must(nativeRequest('draft','')===before,'draft changed '+i)}
    results[i]={decision,rows};
   }
 }
 // Separate fixed public-ID contract. This query never changes the draft.
 emitted=[];nativeRequest('completionLearningIds','{}');
 const ids=new Set(emitted.map(r=>r[1]));
 must(ids.size===emitted.length&&ids.size===letterProfessionalWordCandidates.learningIds.length&&
   emitted.every(r=>r.length===2&&r[0]==='learning-id'&&/^w[0-9a-f]{8}$/.test(r[1])),'learning ID registry');
 nativeRequest('init','工作联系函');nativeRequest('set',JSON.stringify({body:'合成原稿。'}));
 const prior=nativeRequest('draft','');
 const ask=(prefix,extra={})=>{
   emitted=[];nativeRequest('completionLearningRows',JSON.stringify({prefix,...extra}));
   must(nativeRequest('draft','')===prior,'learning query changed draft');return emitted;
 };
 // The editor can request public IDs alongside the existing fixed response.
 // Compare the two protocols byte for byte, including abstentions.
 const combined=(prefix,extra={})=>{
   const raw=JSON.stringify({prefix,...extra});
   emitted=[];nativeRequest('completion',raw);const original=emitted;
   const learn=ask(prefix,extra);
   emitted=[];nativeRequest('completionWithLearning',raw);
   must(JSON.stringify(emitted)===JSON.stringify([...original,...learn]),'combined completion changed order or admission');
   must(nativeRequest('draft','')===prior,'combined query changed draft');
   return emitted;
 };
 const admitted=ask('水');
 must(admitted.length===5&&admitted.every(r=>r.length===3&&r[0]==='learning-row'&&ids.has(r[2]))&&
   admitted.map(r=>r[1]).join('')==='表泵管井位','learning admission');
 must(JSON.stringify(ask('现场检查水'))===JSON.stringify(admitted),'stable public ID');
 for(const line of ['账号需水','姓名需水','底坑积水，需电梯','工作联系函','水表',''])must(!ask(line).length,'learning abstains');
 must(!ask('水',{extra:true}).length,'learning input schema');
 for(const key of ['水','电','门','窗','墙','管','阀','泵','井','线']){
   for(const before of ['','关于','需','检查','核实','排查','现场检查'])combined(before+key);
 }
 for(const prefix of ['账号需水','姓名需水','底坑积水，需电梯','工作联系函','水表','','中央控制','系统管','止回','消'])combined(prefix);
 must(!combined('水',{extra:true}).length,'combined input schema');
 for(const r of results)print(JSON.stringify(r));
 print(JSON.stringify({nativeKinds:[...bodies].sort(),cases:cases.length,nativeCases:results.filter(r=>r.rows!==null).length,learningIDs:ids.size,learningContract:"PASS"}));
})();`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'letter-completion-parity-'));
try{
 const a=path.join(tmp,'pre.js'),b=path.join(tmp,'fixture.js');fs.writeFileSync(a,pre);fs.writeFileSync(b,post);
 const lines=[];const ctx=vm.createContext({print:s=>lines.push(s)});
 for(const s of [pre,shared,post])vm.runInContext(s,ctx,{timeout:180000});
 const node=lines.join('\n')+'\n';
 const quick=execFileSync(path.resolve(process.argv[2]),[a,path.join(dist,'shared.js'),b],{encoding:'utf8',maxBuffer:64*1024*1024,timeout:240000});
 assert.equal(sha(quick),sha(node),'QuickJS vs Node JSONL');
 const result=lines.map(JSON.parse),summary=result.pop();
 // The previously verified #84 full 27,746 rows include actual native
 // request output and the old synthetic public-ID contract. Freeze those
 // byte-for-byte, in addition to the older 27,386 decision digest.
 assert.equal(summary.cases,32597+336+492+336+426);
 const oldSummary={nativeKinds:summary.nativeKinds,cases:27746,nativeCases:27746,learningIDs:summary.learningIDs,learningContract:summary.learningContract};
 const oldParity=sha(lines.slice(0,27746).join('\n')+'\n'+JSON.stringify(oldSummary)+'\n');
 assert.equal(oldParity,'f212a93ad0f15ef8f3fa5873aef846e0643d7820c6aaa4b3e9fa73f047bc684c','exact #84 old native and rule decisions');
 const prior88={nativeKinds:summary.nativeKinds,cases:27978,nativeCases:27978,learningIDs:summary.learningIDs,learningContract:summary.learningContract};
 const parity88=sha(lines.slice(0,27978).join('\n')+'\n'+JSON.stringify(prior88)+'\n');
 assert.equal(parity88,'721d73821158ef90d613971b157edb103de7d4b92895dbdc38fbc08517f84d32','exact #88 old native and rule decisions');
 const prior94={nativeKinds:summary.nativeKinds,cases:28530,nativeCases:28530,learningIDs:summary.learningIDs,learningContract:summary.learningContract};
 const parity94=sha(lines.slice(0,28530).join('\n')+'\n'+JSON.stringify(prior94)+'\n');
 assert.equal(parity94,'aff1465e84e8a462c89f3ef490e7f2ee7e4a14da065e8b30b046494c5f06c72a','exact #94 old native and rule decisions');
 const prior97={nativeKinds:summary.nativeKinds,cases:29962,nativeCases:29962,learningIDs:summary.learningIDs,learningContract:summary.learningContract};
 const parity97=sha(lines.slice(0,29962).join('\n')+'\n'+JSON.stringify(prior97)+'\n');
 assert.equal(parity97,'f7252d28f4b86632550e75b8953839d77689724bf2eec8e9393edd08614bd00e','exact #97 corrected native and shared decisions');
 const prior101={nativeKinds:summary.nativeKinds,cases:30857,nativeCases:30857,learningIDs:summary.learningIDs,learningContract:summary.learningContract};
 const parity101=sha(lines.slice(0,30857).join('\n')+'\n'+JSON.stringify(prior101)+'\n');
 assert.equal(parity101,'9b78eea7f04fc87b8487a2b50ad317857cae63659949af2a014bec3afd8bac44','exact #101/#103 old native and shared decisions');
 const prior2043={nativeKinds:summary.nativeKinds,cases:31747,nativeCases:31747,learningIDs:summary.learningIDs,learningContract:summary.learningContract};
 const parity2043=sha(lines.slice(0,31747).join('\n')+'\n'+JSON.stringify(prior2043)+'\n');
 assert.equal(parity2043,'c8ecbf9acc1b910991f3ac379342770eda244aab0bf60d74c0f86a5cfd2eba76','exact locally verified #102 intermediate shared/native decisions');
 const prior107={nativeKinds:summary.nativeKinds,cases:32597,nativeCases:32597,learningIDs:summary.learningIDs,learningContract:summary.learningContract};
 const parity107=sha(lines.slice(0,32597).join('\n')+'\n'+JSON.stringify(prior107)+'\n');
 assert.equal(parity107,'6005bd61eb2115c5ee33a11805dcd2d850d400ae69012dad190e09052a8a461d','exact #107 old native and shared decisions');
 const prior2365={nativeKinds:summary.nativeKinds,cases:33425,nativeCases:33425,learningIDs:summary.learningIDs,learningContract:summary.learningContract};
 const parity2365=sha(lines.slice(0,33425).join('\n')+'\n'+JSON.stringify(prior2365)+'\n');
 assert.equal(parity2365,'e3957a337dea7b78cac24efc767426290d0375cde916f01b84a0ebc7df41927e','exact locally verified #108 intermediate shared/native decisions');





 const old=fixed.map((c,i)=>{const dec=result[i].decision,options=dec?.alternatives??[],type=dec?.type==='unique'?null:dec?.type??null,common=type==='shared'?dec.suffix:null,total=type?dec.count:null,first=type==='choices'?null:type==='shared'?common:options[0],match=options.some(x=>c.expected.includes(x));let outcome;
  if(c.mode==='abstain')outcome=options.length?'falseHint':'correctAbstain';
  else if(c.mode==='ambiguous'){
   if(type){const within=options.every(x=>c.expected.includes(x))&&total===c.expected.length;
    outcome=type==='shared'&&within&&c.expected.every(x=>x.startsWith(common))?'safeShared':type==='choices'&&within&&common===null?'safeChoices':'ambiguousWrong'}
    else outcome=!options.length?'safeAmbiguousAbstain':match?'ambiguousCandidate':'ambiguousWrong';
  }else outcome=match?(c.expected.includes(first)?'top1':'topK'):!options.length?'miss':'wrong';
  return {...c,actual:options,actualSource:dec?.source??null,decisionType:type,common,total,outcome};
 });
 const prior=sha(old.map(x=>JSON.stringify(x)).join('\n')+'\n');
 assert.equal(prior,'9cf7e33ada0e6cc06c17d77716358bd9339872d54c8991f8b796ebf88bc8a987','frozen pre-extension decisions');
 assert(summary.nativeCases>0&&summary.nativeKinds.includes('工作联系函'));
 console.log(JSON.stringify({...summary,previous2365Cases:33425,previous2365SHA256:parity2365,previous107Cases:32597,previous107SHA256:parity107,previous2043Cases:31747,previous2043SHA256:parity2043,previous101Cases:30857,previous101SHA256:parity101,previous97Cases:29962,previous97SHA256:parity97,previous94Cases:28530,previous94SHA256:parity94,previous88Cases:27978,previous88SHA256:parity88,previousParityCases:27746,previousParitySHA256:oldParity,frozenCases:fixed.length,frozenDecisionSHA256:prior,engineParitySHA256:sha(node),originalCases:cases.length-fixed.length,resourceSHA256:sha(shared)}));
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
