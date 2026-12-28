'use strict';
// node tests/mac-next-word-chain.cjs [--json]  (no model, app, clipboard or files of user text)
// Replay one committed grapheme per manual edit. Only the scorer sees the goal.
// One chosen suffix costs one Tab or one click, not its pinyin keystrokes.
const assert=require('node:assert/strict');
const query=require('./query-mac-continuation.cjs');
const segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'});
const split=s=>Array.from(segmenter.segment(s),x=>x.segment);
// Fixed synthetic goals; never select or rewrite a goal according to the query result.
const examples=[
 ['物业','工作联系函','请物业服务中心安排人员检查电梯运行情况。'],
 ['会务','会议通知','请参会人员提前到达会议室，做好会议记录。'],
 ['学校','通知','请各班班主任提醒学生注意交通安全。'],
 ['生活','温馨提示','下班后顺路去超市买牛奶和面包。'],
 ['结语','对外通知','请各位业主提前做好准备，感谢您的理解与配合。']
].map(([name,kind,text])=>({name,kind,text}));

// A completed sentence is queried once. A follow-up is not necessarily a loop.
// Flag only a suffix already at the cursor, or a second terminator in a row.
function terminal(value,{primary,options}){
 const offers=[...new Set([primary,...options].filter(Boolean))];
 const end=/[。！？!?]+$/u;
 const repeats=offers.filter(s=>value.endsWith(s)||
  (end.test(s)&&value.replace(end,'').endsWith(s.replace(end,''))));
 return {offers,repeats};
}
// Diagnostic only: after reaching the goal, simulate a fresh Tab for each
// further primary, up to four. Never give credit for this extra text.
function followEnd(value,read){
 const first=read(value),end=terminal(value,first),extra=[];
 let left=value;
 for(let i=0;i<=4;i++){
  const offer=i===0?first:read(left);
  if(!offer.primary)return {...end,extra,stop:offer.options.length?'choices':'quiet'};
  if(extra.includes(offer.primary)||terminal(left,offer).repeats.includes(offer.primary))
   return {...end,extra,stop:'repeat'};
  if(i===4)return {...end,extra,stop:'bound'};
  extra.push(offer.primary);left+=offer.primary;
 }
}
function score({name,kind,text,heading=''},mode='tab',ask=query){
 assert(['tab','pick'].includes(mode));
 const units=split(text);
 assert(units.length>0&&units.length<=120&&/[。！？!?]$/u.test(text));
 let value='',typed=0,accepted=0,clicks=0,offers=0,primaryOffers=0,primaryMisses=0;
 let gap=0,firstOffer=null,firstUseful=null;
 const actions=[],misses=[];
 // Empty editing surfaces don't request completion. Room is independent of the target.
 const request=left=>ask(left,{kind,heading,room:64});
 const input=()=>{value+=units[typed+accepted];typed++;gap++};
 input();
 while(typed+accepted<units.length){
  const {primary,options,source}=request(value);
  const pos=typed+accepted;
  const matches=s=>!!s&&text.startsWith(s,value.length)&&units.slice(pos,pos+split(s).length).join('')===s;
  const direct=matches(primary);
  const alternate=direct?'':options.find(matches);
  // One observation per accepted suffix, following the actual replay path.
  // Exclude an immediate second confirmation and a final typed full stop.
  const last=actions.at(-1);
  if(last&&gap>=1&&gap<=3){
   last.follow.push({gap,primary,options,match:direct?'tab':alternate?'pick':null});
  }
  // A primary miss is a verbatim mismatch at this edit, not a quality
  // judgment. Unmatched means even the alternative list cannot continue.
  if(primary||options.length){
   offers++;
   if(firstOffer===null)firstOffer=pos;
   if(primary){primaryOffers++;if(!direct)primaryMisses++}
   if(direct||alternate){if(firstUseful===null)firstUseful=pos}
   else misses.push({pos,primary,options});
  }
  // No guessing an alternative as a Tab target, truncating a bad suggestion
  // to fit, or accepting both a shared suffix and a full option.
  const chosen=direct?primary:mode==='pick'?alternate:null;
  if(!chosen){input();continue}
  const count=split(chosen).length;
  assert(count>0&&pos+count<=units.length);
  if(!direct)clicks++;
  actions.push({pos,manualSinceLast:gap,method:direct?'tab':'click',source,suffix:chosen,follow:[]});
  accepted+=count;value+=chosen;gap=0;
 }
 assert.equal(value,text);
 assert.equal(typed+accepted,units.length);
 const intervals=actions.slice(1).map(a=>a.manualSinceLast);
 const eligible=actions.filter(a=>a.follow.length);
 const prompted=eligible.filter(a=>a.follow.some(f=>f.primary||f.options.length)).length;
 const useful=eligible.filter(a=>a.follow.some(f=>f.match)).length;
 return {name,kind,text,mode,characters:units.length,typed,accepted,confirmations:actions.length,clicks,
  netSaved:accepted-actions.length,firstOffer,firstUseful,offers,primaryOffers,primaryMisses,
  unmatched:misses.length,immediate:intervals.filter(n=>n===0).length,
  afterFew:intervals.filter(n=>n>=1&&n<=3).length,finishedBySuggestion:gap===0,
  eligible:eligible.length,prompted,useful,end:followEnd(value,request),actions,misses};
}
function summarize(rows){
 const totals={};
 for(const key of ['characters','typed','accepted','confirmations','clicks','netSaved','offers',
   'primaryOffers','primaryMisses','unmatched','immediate','afterFew','eligible','prompted','useful','finishedBySuggestion'])
  totals[key]=rows.reduce((sum,row)=>sum+Number(row[key]),0);
 return {mode:rows[0].mode,totals,rows};
}
function selfCheck(){
 // Isolated scorer checks, never used as production offers.
 const sample={name:'fixture',kind:'函',text:'甲乙丙丁戊己。'};
 const mock=left=>{
  const primary=({甲:'乙丙',甲乙丙:'丁错',甲乙丙丁:'戊己',甲乙丙丁戊己:'。'})[left]||'';
  return {primary,options:primary?[primary]:[],source:'fixture'};
 };
 const t=score(sample,'tab',mock);
 assert.deepEqual([t.typed,t.accepted,t.confirmations,t.netSaved,t.afterFew,t.immediate,t.unmatched],[2,5,3,2,1,1,1]);
 assert(t.finishedBySuggestion&&!t.end.offers.length);
 assert.deepEqual([t.eligible,t.prompted,t.useful],[1,1,1]);
 const silent=score(sample,'tab',left=>({primary:left==='甲'?'乙丙':'',options:[]}));
 assert.deepEqual([silent.eligible,silent.prompted,silent.useful],[1,0,0]);
 const wrong=score(sample,'tab',left=>({primary:left==='甲'?'乙丙':'错',options:[]}));
 assert.deepEqual([wrong.eligible,wrong.prompted,wrong.useful],[1,1,0]);
 assert.equal(followEnd('句末。',()=>({primary:'再来。',options:[]})).stop,'repeat');
 const list=left=>({primary:'',options:left==='甲'?['错误','乙丙']:[]});
 assert.equal(score(sample,'tab',list).accepted,0);
 assert.equal(score(sample,'pick',list).netSaved,1);
 const shared=left=>left==='甲'?{primary:'乙',options:['乙丙','乙丁']}:{primary:'',options:[]};
 assert.equal(score(sample,'pick',shared).accepted,1);
 assert.equal(followEnd('结尾。',left=>({primary:left+'续',options:[]})).stop,'bound');
 assert.deepEqual(terminal('甲乙。',{primary:'乙。',options:['乙。','另起一句。']}).repeats,['乙。']);
}
if(require.main===module){
 selfCheck();
 const reports=['tab','pick'].map(mode=>summarize(examples.map(x=>score(x,mode))));
 if(process.argv.includes('--json'))console.log(JSON.stringify(reports,null,2));
 else for(const {mode,totals,rows} of reports){
  console.log(mode,totals);
  for(const r of rows)console.log(r.name,r.accepted+'/'+r.characters,'净省',r.netSaved,r.actions.map(a=>'+'+a.manualSinceLast+' '+a.method+'['+a.suffix+']').join(' ')||'无采纳',
   '首选不符',r.primaryMisses,'接力(可测/提示/匹配)',[r.eligible,r.prompted,r.useful].join('/'),'句末候选',r.end.offers,r.end.stop);
 }
 // Exact target metrics are descriptive, not a replacement for existing gates.
 for(const {rows} of reports)for(const r of rows){
  assert.deepEqual(r.end.repeats,[],r.name+' repeated ending');
  assert(['quiet','choices'].includes(r.end.stop),r.name+' unresolved terminal chain: '+r.end.stop);
 }
}
module.exports={score,summarize};
