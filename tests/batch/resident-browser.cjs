// Hosted Linux only. Exercise the built offline app without saving anything to the ledger.
;(()=>{
 'use strict';
 require('../hosted-only.cjs');
 if(process.platform!=='linux'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Use hosted Linux');
 const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
 const {pathToFileURL}=require('node:url'),path=require('node:path');
 const forms=require('../../src/forms.js'),R=forms.resident,docs=require('../../src/project.js');
 const start=pathToFileURL(path.resolve('dist/LetterAssistant.html')).href;

 // Derive expectations from the original editor, independently of the batch adapter.
 function sample(kind,index){
  const def=forms.records.get(kind),tag='虚构'+String(index).padStart(2,'0');
  const data={
   issued:'2032-03-01',workDate:'2032-03-04',start:'08:05',end:'09:35',company:tag+'检修组',
   place:tag+'测试楼',reserve:'custom',access:tag+'按分区指引通行。',phase:'planned',bait:'pending',
   holiday:tag+'测试节',firstDay:'2032-03-05',lastDay:'2032-03-07',range:tag+'施工区',
   cleanup:tag+'清理现场。',cooperate:tag+'请配合。',blessing:tag+'祝好。',staffed:'pending',
   room:'00-'+index+'09',salutation:tag+'住户您好：',intro:tag+'事由与范围说明：',
   schedule:tag+'三月五日十时前',site:tag+'东区',headline:tag+'专项安排',phone:'000-0000-'+index,
   thanks:tag+'谢谢配合。',issuer:tag+'测试站'
  };
  const values={recordId:'SYN-'+index},sheet={},labels={recordId:'记录ID'};
  const list=Array.from({length:kind===R.lift?6:2},(_,i)=>tag+'事项 '+(i+1)+' 核对 A & B。');
  for(const [k,label] of Object.entries(def.labels)){
   if(R.itemKey(k)){
    labels.sheet_items??=label.replace(/\s+1$/,'');
    continue;
   }
   if(/^show\d+$/.test(k)){sheet[k]=Number(k.slice(4))<=list.length?'yes':'no';continue}
   assert.ok(Object.hasOwn(data,k),'缺合成字段 '+k);
   sheet[k]=data[k];labels['sheet_'+k]=label;
   values['sheet_'+k]=data[k]==='pending'?'':R.choices[k]?.[data[k]]??data[k];
  }
  if(kind===R.decor)sheet.photos=[];
  labels.sheet_items??='补充事项';
  values.sheet_items=list.join('\n');
  sheet.itemOrder=list.map((line,i)=>{const id='item'+(i+1);sheet[id]=line;return id}).join(',');
  const invalid=[
   [{sheet_issued:''},'发布日期'],
   [{sheet_items:'甲\n\n乙'},'第 2 项']
  ];
  if(kind===R.lift)invalid.push([{sheet_end:'07:30'},'结束时间'],[{sheet_access:''},'通行安排']);
  if(kind===R.pest)invalid.push([{sheet_bait:R.choices.bait.yes},'作业前通知'],[{sheet_phase:''},'作业状态']);
  if(kind===R.pause)invalid.push([{sheet_lastDay:'2032-03-03'},'停工末日']);
  if(def.when)invalid.push([{sheet_schedule:''},def.labels.schedule],[{sheet_site:''},def.labels.site]);
  if(kind!==R.pause)invalid.push([{sheet_items:''},labels.sheet_items]);
  return {kind,values,sheet,labels,invalid};
 }

 // Runs inside Chromium. The fixture helper accepts only local members of our two writers.
 async function exercise({kind,values,labels,invalid}){
  const ok=(v,msg)=>{if(!v)throw Error(msg)};
  // pipeline.js exports letterBatchFlow, the same object used by the batch dialog.
  const api=letterBatchFlow,book=letterBatchWorkbook;
  async function parts(blob){
   const bytes=new Uint8Array(await blob.arrayBuffer()),v=new DataView(bytes.buffer);
   const files=[],decoder=new TextDecoder('utf-8',{fatal:true});
   let p=0;
   while(v.getUint32(p,true)===0x04034b50){
    const a=p+30,b=a+v.getUint16(p+26,true),offset=b+v.getUint16(p+28,true);
    const name=decoder.decode(bytes.subarray(a,b)),method=v.getUint16(p+8,true),length=v.getUint32(p+22,true);
    ok(!(v.getUint16(p+6,true)&9)&&[0,8].includes(method),'ZIP member '+name);
    p=offset+v.getUint32(p+18,true);
    const raw=blob.slice(offset,p);
    const data=method?await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob():raw;
    ok(data.size===length,'ZIP length '+name);
    files.push({name,data});
   }
   ok(v.getUint32(p,true)===0x02014b50,'missing ZIP directory');
   return files;
  }
  async function xml(files,name){
   const match=files.filter(f=>f.name===name);
   ok(match.length===1,name);
   const doc=new DOMParser().parseFromString(await match[0].data.text(),'application/xml');
   ok(!doc.querySelector('parsererror'),'invalid '+name);
   return doc;
  }
  const hits=letterBatchCatalog.list().filter(t=>t.id==='catalog/'+kind),t=hits[0];
  ok(hits.length===1&&t.title===kind&&t.mode==='Resident'&&!t.blocked,'模板未唯一登记或被阻止');
  ok(t.numbered===false&&t.fields[0].key==='recordId','错误编号或身份列');
  ok(new Set(t.fields.map(f=>f.key)).size===t.fields.length&&t.fields.length===Object.keys(labels).length,'列数或字段重复');
  const schema=letterBatchResident.define(kind);
  ok(schema.fields.every(f=>f.key==='recordId'?f.example?.startsWith('EXAMPLE-'):!f.example),'原始字段混入示范内容');
  const sample=letterBatchSamplesResident(t);
  ok(sample&&sample.recordId==='EXAMPLE-001','缺少独立示范行');
  for(const f of t.fields){
   ok(labels[f.key]===f.label,'字段不符 '+f.key);
   ok(f.example===sample[f.key]&&(!f.required||!!f.example),'示例列 '+f.key);
   if(f.choices.length&&values[f.key])ok(f.choices.includes(values[f.key]),'下拉选项 '+f.key);
  }
  const blank=await book.create(t);
  const read=blob=>api.read(t,new File([blob],'synthetic.xlsx',{type:blank.type}));
  const initial=await read(blank);
  ok(initial.meta?.title===kind&&initial.meta.id===t.id&&initial.meta.version===t.version,'模板标识或版本');
  ok(initial.sheet.name==='数据'&&!initial.sheet.rows.length,'导入了示范表或预填行');
  const files=await parts(blank),name='xl/worksheets/sheet1.xml',doc=await xml(files,name);
  const ns=doc.documentElement.namespaceURI,rows=doc.getElementsByTagNameNS(ns,'sheetData')[0];
  const input=[values,...invalid.map(([patch],i)=>({...values,...patch,recordId:values.recordId+'-BAD'+i}))];
  ok(rows.children.length===1&&rows.firstElementChild.children.length===t.fields.length,'样表行列数');
  const demo=await xml(files,'xl/worksheets/sheet3.xml');
  const demoRows=demo.getElementsByTagNameNS(ns,'sheetData')[0].children;
  ok(demoRows.length===2&&demoRows[1].children.length===t.fields.length,'示范表行列数');
  t.fields.forEach((f,i)=>ok(demoRows[1].children[i].textContent===sample[f.key],'示范表列错位 '+f.key));
  input.forEach((record,i)=>{
   const row=rows.firstElementChild.cloneNode(true),line=String(i+2);
   row.setAttribute('r',line);
   Array.from(row.children).forEach((cell,j)=>{
    const f=t.fields[j];
    ok(cell.textContent===f.label&&initial.mapping[f.key]===j,'表头或自动映射 '+f.key);
    cell.setAttribute('r',cell.getAttribute('r').replace(/1$/,line));
    cell.setAttribute('s','1');
    cell.getElementsByTagNameNS(ns,'t')[0].textContent=record[f.key];
   });
   rows.appendChild(row);
  });
  files.find(f=>f.name===name).data=new XMLSerializer().serializeToString(doc);
  const {sheet,mapping}=await read(await book.zip(files));
  const before=JSON.stringify(sheet);
  ok(sheet.rows.length===input.length,'填写表回读行数');
  for(const [i,row] of sheet.rows.entries()){
   ok(!row.issues.length&&row.line===i+2,'行号或读取异常 '+row.issues);
   for(const f of t.fields)ok(row.cells[mapping[f.key]]===input[i][f.key],'填写表回读 '+f.key);
  }
  let reason='';
  try{await api.plan(t,sheet,mapping,{series:{prefix:'SYN-',start:1,width:3}})}
  catch(error){reason=error.message}
  ok(reason.includes('不使用公文编号'),'非编号模板误接受流水号');
  const plan=await api.plan(t,sheet,mapping),item=plan.items[0];
  ok(plan.items.length===input.length&&!plan.ignored.length,'计划行数或未映射列');
  ok(item.action==='create'&&item.id===values.recordId&&!item.docNo&&!item.issues.length,'有效记录 '+item.issues);
  invalid.forEach(([,why],i)=>{
   const bad=plan.items[i+1];
   ok(bad.action==='blocked'&&bad.id===input[i+1].recordId&&bad.issues.some(m=>m.includes(why)),
    '应拦截 '+why+'，实际 '+bad.action+' '+bad.issues);
  });
  const out=await letterBatchRender.render(plan.template,item,1,plan.mask,1);
  ok(JSON.stringify(sheet)===before,'导入原表被修改');
  ok(out.docx.size>0&&out.bytes===out.docx.size&&out.sha===await letterBatchRender.fingerprint(out.docx),'成品摘要');
  const zip=await parts(out.docx);
  ok(!zip.some(f=>/^word\/(?:header|fonts\/|media\/)/.test(f.name)),'意外的页眉、字体或图案');
  const word=await xml(zip,'word/document.xml'),w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const paragraphs=Array.from(word.getElementsByTagNameNS(w,'p'),p=>
   Array.from(p.getElementsByTagNameNS(w,'t'),n=>n.textContent).join(''));
  return {draft:JSON.parse(await out.draft.text()),paragraphs,sha:out.sha,negative:invalid.length};
 }

 async function main(){
  const kinds=[...forms.records].filter(([,def])=>def.resident).map(([kind])=>kind);
  assert.equal(kinds.length,23,'住户通知的预期数量有变化');
  assert.deepEqual(kinds,R.kinds);
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const failures=[],errors=[];
  try{
   const page=await browser.newPage({offline:true,viewport:{width:1410,height:930}});
   page.setDefaultTimeout(15000);
   page.on('pageerror',error=>errors.push(error.message));
   page.on('request',r=>{if(/^https?:/i.test(r.url()))errors.push('尝试访问网络')});
   await page.goto(start);
   await page.waitForSelector('.la-center[aria-busy="false"]');
   await page.locator('[data-lc-action=batch]').first().click();
   for(const [index,kind] of kinds.entries()){
    try{
     const input=sample(kind,index+1);
     await page.selectOption('#bxKind','catalog/'+kind);
     assert.ok(await page.locator('#bxDownload').isEnabled(),'未开放样表');
     const {draft,paragraphs,sha,negative}=await page.evaluate(exercise,input);
     assert.equal(draft.kind,kind);
     assert.equal(draft.number,'');
     assert.equal(draft.recordCode,'');
     for(const key of ['body','issuer','to','date','dept','contact','attachments'])assert.equal(draft[key],'',key);
     assert.equal(draft.branding,false);
     assert.equal(draft.embed,false);
     assert.deepEqual(draft.noticeLogos,{left:'none',right:'none'});
     assert.deepEqual(draft.sheet,input.sheet,'原稿数据与合成输入不一致');
     assert.doesNotMatch(JSON.stringify(draft),/EXAMPLE-|融泽府|紫境雅苑|已确认各部门在岗值守|已投放灭鼠防虫药剂/);
     const expected=R.lines(kind,input.sheet).map(p=>p.text);
     assert.deepEqual(paragraphs,expected,'DOCX 逐段核对');
     const reopened=docs.prepare(draft);
     assert.deepEqual(reopened.d.sheet,input.sheet,'重开后的通知字段');
     assert.deepEqual(reopened.m.items.map(p=>p.text),paragraphs,'重开后的通知正文');
     assert.deepEqual(errors,[]);
     console.log('PASS Resident',kind,{negative,paragraphs:paragraphs.length,sha});
    }catch(error){
     console.error('FAIL Resident',kind,error,errors.splice(0));
     failures.push(kind);
    }
   }
   assert.deepEqual(errors,[]);
   assert.equal(failures.length,0,'未通过的住户通知：'+failures.join('、'));
   console.log('PASS Resident',kinds.length,'/ 23');
  }finally{await browser.close()}
 }
 main().catch(error=>{console.error(error);process.exitCode=1});
})();
