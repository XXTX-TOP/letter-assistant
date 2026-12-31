'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const dir=path.resolve(__dirname,'../../../src/regions/zh-TW');
const tw=require(dir);
const base=tw.sample();
const model=(d={})=>tw.prepare({...base,...d}).m;
const text=d=>model(d).items.map(x=>x.text).join('\n');
const invalid=(d,k)=>assert(tw.check({...base,...d}).errors.some(x=>x.field===k));
const long={...base,subject:'檢送青嶼步道照明會勘分區清單，請確認各區聯絡窗口。',speed:'速件',
  postcode:'000001',destination:'示例市青嶼區步道街9號',
  number:'晴設字第1150000028號',fileNo:'0115/0420/02',
  explanation:[
    '請會同檢視下列區段。現場以既有設施編號定位，暫不變更施工範圍。',
    '北口入口處請標示指引牌與既有燈柱之間的距離，並記錄行走方向。',
    '臨水木棧道請分段記錄扶手下方照明，留意轉角前後的視線差異。',
    '西側休憩區請分開量測座椅與步道的照度，並記錄樹冠是否遮蔽燈具。',
    '請分別標記石階的第一階及最末階，便於核對兩端落差。',
    '無障礙坡道下端請分開記錄轉彎平台、扶手及邊緣的照明狀況。',
    '南側岔路請依行走路線記錄指標反光情形，附上對應照片編號。',
    '管理站旁請核對平日及假日的開燈時間，並附上最近一次調整的紀錄。',
    '涼亭至草坪的銜接處請核實照明範圍，若有重複編列的燈具，請註明編號。',
    '沿線若有臨時圍籬遮擋，請註明位置及可再行會勘的時間。',
    '會勘當日無法量測的區段，請註明原因及預計補測日期，不以推估數值代替。',
    '請依附件1與附件2對照記錄，複查結果由雙方確認後再行彙整。'
  ].join('\n'),
  actions:'請於會勘前回傳各區聯絡表。\n如需調整順序，請告知擬調整的區段與原因。',
  attachments:'步道分區圖（PDF檔1份）\n區段 A & B 聯絡表（ODT檔1份）',
  signature:'（虛構樣稿，待核署）'};
async function test() {
  assert.equal(tw.fields.length,21);
  assert.equal(new Set(tw.fields.map(f=>f.key)).size,21);
  assert.equal(tw.init().issuer,'');
  assert.equal(tw.init().recipient,'');
  assert.deepEqual(tw.check(tw.init()).errors.map(x=>x.field),['issuer','recipient','date','number','subject']);
  assert.equal(tw.today(new Date('2026-12-31T16:01:00Z')),'2027-01-01');
  assert.equal(tw.displayDate('1912-01-01'),'中華民國1年1月1日');
  assert.equal(tw.displayDate('2024-02-29'),'中華民國113年2月29日');
  for (const date of ['1911-12-31','2026-02-29','2025-11-31','2027-13-05']) invalid({date},'date');
  assert.equal(tw.displayDate(base.date),'中華民國115年12月21日');
  assert.match(text({number:'測試字第000013號'}),/發文字號：測試字第000013號/);
  assert.match(text({explanation:'',actions:'',attachments:''}),/速別：\n密等及解密條件或保密期限：\n附件：\n主旨：請/);
  assert.doesNotMatch(text({explanation:'',actions:''}),/辦法：|說明：/);
  assert.match(text({explanation:'單段。',actions:''}),/說明：單段。/);
  assert.match(text({explanation:'第一層\n  第二層\n    第三層\n      第四層\n另一項'}),/說明：\n一、第一層\n\(一\)第二層\n１、第三層\n\(１\)第四層\n二、另一項/);
  assert.match(text({explanation:'一、題一\n二、題二'}),/說明：\n一、題一\n二、題二/);
  invalid({explanation:'首項\n    跳層'},'explanation');
  invalid({actions:'一、先確認\n再通知'},'actions');
  invalid({subject:'主旨\n第二行'},'subject');
  invalid({subject:'一、會勘。'},'subject');
  invalid({issuer:'某機關　函'},'issuer');
  invalid({postcode:'全形０１２３'},'postcode');
  assert.match(text({attachments:'1.5公尺圖.pdf\n附件2：備查表'}),/附件1　1\.5公尺圖\.pdf\n附件2　備查表/);
  invalid({attachments:'附件2：錯序\n附件1：漏件'},'attachments');
  assert.match(text({actionLabel:'建議'}),/建議：請/);
  assert(tw.check({...base,postcode:'01234'}).warnings.some(x=>x.includes('舊制')));
  assert.match(text(long),/000001\n示例市青嶼區/);
  const electronic={...long,channel:'電子發文函'};
  assert.doesNotMatch(text(electronic),/000001\n|示例市青嶼區|待核署/);
  assert.match(text(electronic),/青嶼園區管理中心/);
  assert.deepEqual(tw.readDraft(tw.serialize(electronic)),electronic);
  assert.equal(tw.readDraft(tw.serialize(base).replace('zh-Hant-TW','zh-TW')).number,base.number);
  assert.throws(()=>tw.readDraft(tw.serialize(long).replace('zh-Hant-TW','zh-Hant-HK')));
  assert.throws(()=>tw.readDraft(tw.serialize(long).replace('tw-letter/v1','tw-letter/v8')));
  assert.throws(()=>tw.serialize({...base,seal:'image'}));
  assert.throws(()=>tw.prepare({...base,subject:'\uD842'}));
  assert.throws(()=>tw.prepare({...base,contact:'\u0000'}));
  const rare='𠮷、臺灣、檔號、聯繫、裏、裡、臺、台、裏外 & <甲>';
  assert.equal(tw.readDraft(tw.serialize({...base,subject:rare})).subject,rare);
  assert(tw.check({...base,subject:rare}).warnings.some(x=>x.includes('罕用字')));
  assert.equal(tw.facePlan(null,'BiauKaiTC').status,'unknown');
  assert.equal(tw.facePlan([],'DFKai-SB').status,'missing');
  assert.equal(tw.facePlan(['Noto Serif CJK TC'],'TW-Kai').status,'fallback');
  assert.equal(tw.facePlan(['BiauKaiTC'],'DFKai-SB').status,'fallback');
  assert.equal(tw.facePlan(['TW-Kai','Liberation Serif'],'TW-Kai').status,'latin-fallback');
  assert.equal(tw.facePlan(['BiauKaiTC','Times New Roman'],'BiauKaiTC').status,'available');
  assert.equal(tw.facePlan(['DFKai-SB','Times New Roman'],'DFKai-SB').status,'available');
  assert.throws(()=>model({channel:'其他'}));
  assert.throws(()=>tw.prepare(base,{face:'外部網址'}));
  const missing=vm.runInNewContext(fs.readFileSync(path.join(dir,'index.js'),'utf8')+'\nletterZhTW;');
  assert.equal(missing.wordAvailable(),false);
  await assert.rejects(missing.docx(base),/共用 Word/);
  assert.deepEqual(tw.check(long).errors,[]);
  assert.equal(model(long).items.at(-1).text,long.signature);
  assert.equal(model(long).items.at(-4).keep,true);
  console.log('PASS · 欄位、日期、段落、附件、紙本與電子、草稿隔離、字型缺失、依賴缺失');
}
async function emit(target,name,d) {
  const file=ext=>path.join(target,name+ext);
  const face=process.env.TW_FACE||'BiauKaiTC';
  const {m}=tw.prepare(d,{face});
  const save=(ext,data)=>fs.writeFileSync(file(ext),data,{flag:'wx'});
  if (name==='long') {
    save('.docx',Buffer.from(await (await tw.docx(d,{face})).arrayBuffer()));
    save('.tw-letter.json',tw.serialize(d));
  }
  save('.expected.json',JSON.stringify({id:tw.id,face,header:m.archive,
    body:m.items.map(({field,text,size,line,keep})=>({field,text,size,line,keep}))},null,2));
}
async function main() {
  await test();
  if (process.argv[2]) {
    fs.mkdirSync(process.argv[2],{recursive:true});
    await emit(process.argv[2],'sample',base);
    await emit(process.argv[2],'long',long);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
