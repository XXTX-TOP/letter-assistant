'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base=path.resolve(__dirname,'..');
const read=(root,file)=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const words=read(base,'data/general-office-lexicon/catalog.json').terms.map(t=>t[0]);
const phrases=read(base,'data/professional-phrases.v1.json').entries;
const anchors=read(base,'data/engineering-terms.v1.json').entries;
const aliases={'函':['工作联系函','函','协调函','整改函','催办函','回复函'],'请示':['请示','项目请示'],'报告':['报告','工作报告','专题报告'],'通知':['通知','对外通知','公告','通告','会议通知','温馨提示','整改通知书'],'纪要':['纪要']};
const kinds=Object.values(aliases).flat();
const engKinds=['工作联系函','协调函','整改函','整改通知书','项目请示','工作报告','专题报告'];
// Matrix created solely from fixed public/author-reviewed catalog records and
// manually written intent examples. It is never recomputed from target behavior.
const exactWords=new Set(words), prefixTerms=new Map();
for(const w of words)for(let i=3;i<w.length;i++){const p=w.slice(0,i); if(!prefixTerms.has(p))prefixTerms.set(p,new Set());prefixTerms.get(p).add(w.slice(i))}
const manual={
'消':'防','渗':'漏水','排':'水','电':'梯','水':'泵','验':'收','整':'改','核':'实','修':'复','通':'风','工':'程','给':'水','供':'电','配':'电','门':'禁','窗':'户','墙':'体','地':'坪','屋':'面','防':'水','漏':'水','泵':'房','井':'道','阀':'门','管':'道','强':'电','弱':'电','监':'控','控':'制器','装':'修','设':'备','施':'工','收':'口','移':'交','交':'接','清':'理','查':'验','复':'查','检':'修','报':'修','请':'协助','建':'议','议':'题','协':'调','调':'试','问':'题','处':'理','安':'全','风':'机','改':'造','保':'修','温':'度','机':'房','房':'修','燃':'气','雨':'水','污':'水','玻':'璃','砂':'浆','石':'材','线':'路','热':'水','冷':'凝','湿':'度'
};
const double={'消防':['系统','设施','设备','联动','通道'],'渗漏':['水','点','处理','检测'],'排水':['管道','系统','立管','设施'],'电梯':['维保','调试','设备','机房','底坑'],'整改':['方案','计划','措施','进度'],'工程':['整改','验收','移交','进度','资料']};
const cases=new Map();
function add(group,kind,input,mode,expected,source){const key=kind+'\0'+input;if(!cases.has(key))cases.set(key,{group,kind,input,mode,expected:[...new Set(expected)],source})}
function pick(arr,i){return arr[i%arr.length]}
{
  // All complete 3+ Han terms: do not duplicate / extend a complete known term.
  // Some overlap higher-priority phrases: classify separately from plain terms,
  // but record any actual hint, not automatically call it success.
  words.filter(w=>w.length>=3).forEach((w,i)=>{
   add('complete-term',pick(kinds,i),w,'abstain',[],'open catalog completed');
   add('complete-with-context',pick(kinds,i+3),'经核实，'+w,'abstain',[],'open catalog completed after punctuation');
  });
  [...prefixTerms].forEach(([prefix,set],i)=>{
    if(exactWords.has(prefix))return;
    const options=[...set],mode=options.length===1?'exact':'ambiguous';
    add('open-prefix',pick(kinds,i),prefix,mode,options,'open catalog prefix');
    add('open-context',pick(kinds,i+5),'拟进一步核对：'+prefix,mode,options,'same lexical prefix in actual template/punctuation');
  });
  // Every original phrase, all distinct near-end prefixes; independently use
  // the target from that catalog row. Shared prefixes are expected candidates,
  // not an arbitrary predetermined ranking.
  const phraseSet=new Map();
  for(const row of phrases)for(const group of row.kinds)for(let n=Math.max(3,row.text.length-4);n<row.text.length;n++){const key=group+'\0'+row.text.slice(0,n);if(!phraseSet.has(key))phraseSet.set(key,new Set());phraseSet.get(key).add(row.text.slice(n))}
  let i=0;
  for(const [key,options] of phraseSet){const [group,prefix]=key.split('\0');const kind=pick(aliases[group],i++);const expected=[...options];
    add('professional-phrase',kind,prefix,expected.length===1?'exact':'choice',expected,'original 250 phrase rows');
    add('phrase-context',pick(aliases[group],i),'有关事项：'+prefix,expected.length===1?'exact':'choice',expected,'original phrase after punctuation');
  }
  i=0;
  for(const row of anchors) for(const group of row.kinds){const kind=pick(aliases[group],i++);add('reviewed-double',kind,row.anchor,'choice',[row.suffix],'reviewed engineering term');add('reviewed-double-context',kind,'现场检查'+row.anchor,'choice',[row.suffix],'reviewed engineering term after neutral verb')}
  i=0;
  for(const [prefix,want] of Object.entries(manual))for(const lead of ['','现场检查','关于','有关事项：','发现','需']){const kind=pick(engKinds,i++);add('high-frequency-single',kind,lead+prefix,'choice',[want],'reviewed high-frequency target');}
  for(const [prefix,wants] of Object.entries(double))for(const lead of ['','现场检查','关于','有关事项：','发现','需']){const kind=pick(engKinds,i++);add('ambiguous-double',kind,lead+prefix,'choice',wants,'manual domain options');}
  for(const prefix of ['理','全','干','层','缆'])for(const lead of ['','现场检查','关于','有关事项：','发现','需'])add('manual-abstain',pick(engKinds,i++),lead+prefix,'abstain',[],'unreliable standalone Han');
  const positive=[...prefixTerms].filter(([p,s])=>!exactWords.has(p)&&s.size===1).map(([p])=>p).filter(p=>p.length>=3);
  // Distinct private/number inputs; test the complete lexical suggestion
  // arbitration rather than only the short-word privacy gate.
  const privacy=['房号：','联系方式：','文号：','金额：','编号A100，','2027年，','身份证：','手机：','三栋，','账号：','电话：','住址：'];
  positive.filter((_,i)=>i%Math.max(1,Math.floor(positive.length/90))===0).slice(0,90).forEach((p,i)=>privacy.forEach((pre,j)=>add('privacy-negative',pick(kinds,i+j),pre+p,'abstain',[],'synthetic protected field')));
  for(const [k,p] of [['工作联系函','关于'],['通知','提前'],['请示','是否'],['报告','情况'],['纪要','会议'],['工作联系函','A100'],['工作报告','2027-01-02'],['工作联系函','😀'],['函','未知占位词'],['报告','文号：'],['通知','https://example.invalid'],['函','甲'.repeat(121)+'消防联动控制']])add('manual-abstain',k,p,'abstain',[],'manual unsupported context');
  // Every intended case has an explicit unique kind/input and expected set.
  assert(cases.size>=10000,cases.size);

}
// Preserve the exact independently frozen v2 matrix; no data derived from the candidate.
const v2Kinds=['工作联系函','报告','请示','通知','函','协调函','纪要','专题报告','项目请示','公告','整改通知书'];
for(const [kind,input,mode,expected] of [['工作联系函','姓名绩效考核制','abstain',[]],['函','文号消防联动控制','abstain',[]],['报告','账号密码消防联动控制','abstain',[]],['工作联系函','现场：消防联动控制','exact',['盘']],['工作联系函','现场，渗漏检测','exact',['层']],['函','现场，绩效考核制','exact',['度']]])add('targeted-regression',kind,input,mode,expected,'independently identified lexical boundary/PII case');
const positive=[...cases.values()].filter(c=>c.group==='open-prefix'&&c.mode==='exact');
const skip=Math.max(1,Math.floor(positive.length/90)),sample=positive.filter((_,i)=>i%skip===0).slice(0,90);
const pre=['姓名','联系方式','房号','文号','身份证','电话','住址','账号密码','金额','编号A100','2027年','三栋','2027年：','编号A100：','住址：'];
sample.forEach((c,i)=>pre.forEach((v,j)=>add('privacy-negative-contiguous',v2Kinds[(i+j)%v2Kinds.length],v+c.input,'abstain',[],'synthetic protected prefix without punctuation or boundary variants')));
const result=[...cases.values()];assert.equal(result.length,27386);
const frozen=JSON.stringify(result)+'\n';
assert.equal(require('node:crypto').createHash('sha256').update(frozen).digest('hex'),'f5f03e3aaf5327ce25405b1c9dd49f3d3f20bef5476a955a2984e30137c68f55');
if(require.main===module)fs.writeFileSync(process.argv[2],frozen);
module.exports=result;
