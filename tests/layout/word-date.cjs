'use strict';
// A real letter assembled by the desktop DOCX writer. The four small test
// graphics are distinct by content and their position in the document.
const fs=require('node:fs'),path=require('node:path');
const zlib=require('node:zlib'),assert=require('node:assert/strict');
function chart(n,makeDocx){
 const w=480,h=180;
 const chunk=(k,bytes)=>{
  const part=Buffer.concat([Buffer.from(k),bytes]);
  const out=Buffer.alloc(8+part.length);
  out.writeUInt32BE(bytes.length);part.copy(out,4);out.writeUInt32BE(~makeDocx.crc(part)>>>0,part.length+4);
  return out;
 };
 const header=Buffer.alloc(13);
 header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
 const data=Buffer.alloc(h*(1+3*w));
 const colors=[[42,86,119],[19,110,99],[160,90,39],[84,71,129]];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const active=x>=40&&x<440&&y>=28&&y<152&&Math.floor((x-40)/100)<n&&(x-40)%100<84;
  const rgb=active?colors[n-1]:[239,242,245];
  data.set(rgb,y*(1+3*w)+1+x*3);
 }
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(data)),chunk('IEND',Buffer.alloc(0))]);
 return {url:'data:image/png;base64,'+png.toString('base64'),w,h};
}
async function fixture(withPictures){
 const tools=require('../../src/letter.js'),makeDocx=require('../../src/docx.js');
 const blocks=withPictures?['入口','中庭','连廊','出口'].map((where,i)=>({
  kind:'photo',caption:'图 '+(i+1)+'  '+where+'示意图',pics:[chart(i+1,makeDocx)]
 })):[];
 const {m}=tools.prepare({embed:false,template:'november',subject:'关于现场复核记录的函',to:'模拟协作处',
  org:'示例物业管理有限公司',branch:'示例分公司',stem:'LAB',seq:'007',numberYear:'2026',numberMonth:'11',
  date:'2026-12-02',signDate:'2026-12-15',sync:false,body:'本函为排版核对样稿，仅用于检查日期和版面。请核对现场记录。',closing:'特此函达。',
  attachment:withPictures?'现场示意图四幅':'',blocks});
 const read=file=>fs.readFileSync(path.join(__dirname,'../../src',file));
 const write=makeDocx(tools,{art:{logo:{type:'image/jpeg',bytes:read('logo.jpg')}},
  extra:require('../../src/extra.json'),footerXml:read('footer.xml').toString('utf8'),packageWriter:entries=>new Map(entries)});
 const entries=await write(m);
 return {entries,pack:async xml=>{
  const updated=new Map(entries);
  updated.set('word/document.xml',xml);
  return Buffer.from(await (await write.packParts([...updated])).arrayBuffer());
 }};
}

// Only implement the Word operations exercised by a local date edit. A
// selection-wide/paragraph-wide replacement fails the test, even if the
// replacement happens to produce the same visible text.
function install(xml){
 const {ns,body}=mock;
 const file=new DOMParser().parseFromString(xml,'application/xml');
 const paragraphs=[...file.getElementsByTagNameNS(ns,'p')];
 const serialize=n=>new XMLSerializer().serializeToString(n);
 const read=p=>[...p.getElementsByTagNameNS(ns,'*')].map(n=>{
  if(n.localName==='t')return n.textContent;
  if(n.parentNode.localName!=='r')return '';
  return {br:'\v',cr:'\v',tab:'\t'}[n.localName]||'';
 }).join('');
 mock.set(paragraphs.map(read));
 const start=mock.targets.findIndex(p=>p.text.startsWith('图 3'))-1;
 const last=paragraphs.length-1;
 mock.dateWrites=[];
 mock.pageMode='normal';
 mock.xml=()=>serialize(file);
 body.getOoxml=()=>({value:mock.xml()});
 mock.targets.forEach((p,i)=>{
  const para=paragraphs[i];
  p.getOoxml=()=>({value:mock.doc(serialize(para))});
  p.insertText=()=>{throw Error('unexpected full paragraph write')};
  p.search=old=>{
   const runs=[...para.getElementsByTagNameNS(ns,'t')].filter(n=>n.textContent.includes(old));
   return {load(){},items:runs.map(n=>({text:old,insertText(value,mode){
    if(mode!=='Replace')throw Error('expected Replace');
    n.textContent=n.textContent.replace(old,()=>value);
    p.text=read(para);
    mock.dateWrites.push({i,old,value});
   }}))};
  };
  Object.defineProperty(p,'pages',{get(){
   const page=start>0&&i>=start?2:1;
   const indexes=i!==last?[page]:mock.pageMode==='split'?[page,page+1]:mock.pageMode==='isolated'?[page+1]:[page];
   return {load(){},items:indexes.map(index=>({index}))};
  }});
 });
 body.getRange=()=>{
  const contents=[''];
  for(const p of mock.targets){
   const pages=p.pages.items;
   const fragments=pages.length>1?p.text.split(/(?=\d{4}年)/):[p.text];
   pages.forEach(({index},i)=>{contents[index-1]=(contents[index-1]||'')+fragments[i]+'\r'});
  }
  if(mock.pageMode==='mismatch')contents[contents.length-1]='主文已变动';
  return {pages:{load(){},items:contents.map((text,i)=>({index:i+1,getRange:()=>({load(){},text})}))}};
 };
}
async function editDate(page,command,xml){
 await page.evaluate(install,xml);
 const before=await page.evaluate(()=>mock.xml());
 await command('letter_edit');
 await page.waitForFunction(()=>document.querySelector('#documentKind').textContent==='工作联系函');
 const field=name=>page.getByLabel(name,{exact:true});
 const old='2026年12月15日',value='2026年12月16日';
 const date=field('落款日期');
 assert.equal(await date.inputValue(),old);
 assert.equal(await field('发文时间').inputValue(),'2026.12.2');
 assert.equal(await field('文件编号').inputValue(),'LAB-2026-11-007');
 await date.fill('2026年2月31日');
 assert.equal(await date.getAttribute('aria-invalid'),'true');
 assert.equal(await page.evaluate(()=>mock.xml()),before);
 await date.fill(value);
 await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('已同步到当前 Word 文档'));
 const result=await page.evaluate(()=>({xml:mock.xml(),writes:mock.dateWrites,last:mock.targets.length-1}));
 assert.deepEqual(result.writes,[{i:result.last,old,value}]);
 assert.equal(result.xml,before.replace(old,value));
 return result;
}

async function collect(page,mode){
 await page.evaluate(mode=>{mock.pageMode=mode},mode);
 await page.click('#read');
 await page.waitForSelector('#results:visible');
 const report=await page.evaluate(async()=>JSON.parse(await (await fetch(document.querySelector('#downloads a').href)).text()));
 assert.equal(report.includesText,false);
 assert.doesNotMatch(JSON.stringify(report),/示例物业|模拟协作|LAB-2026|示意图|本函为|2026年12月|<w:|\"text\":/);
 assert.equal(report.signatures.length,1);
 const sign=report.signatures[0];
 if(report.pageCount!==null)assert.equal(await page.getAttribute('#signatures>div','data-sign-state'),sign.state);
 return {sign,pages:report.pageCount};
}
async function audit(page,original,edited,last){
 // Same offline DOCX comparison that a user can run from the Word ribbon.
 const file=(name,buffer)=>({name,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer});
 await page.click('#hostAudit>summary');
 await page.setInputFiles('#auditPanel .auditInput',file('edited.docx',edited));
 await page.waitForSelector('#auditPanel .auditState');
 await page.getByText('与原稿对比 · 文字和附图',{exact:true}).click();
 await page.setInputFiles('#auditPanel .auditOriginal',file('original.docx',original));
 await page.waitForSelector('#auditPanel .auditDelta [data-state="changed"]');
 const delta=await page.innerText('#auditPanel .auditDelta');
 assert.match(delta,/发现 1 项变化/);
 assert.ok(delta.includes('第 '+(last+1)+' 段'));
 assert.doesNotMatch(delta,/图片内容或顺序变化|图注文字变化|图片所在段落|显示尺寸变化|文字格式或字体声明变化/);
 return delta;
}
async function oldLetter(page,command){
 // Older Word files also put the date in its own paragraph. A date in the
 // body or a table-label line must not become a second confirmed signature.
 const xml=await page.evaluate(()=>mock.doc(['核对时间','2026.12.16','请核对。','示例物业公司','项目部','2024.2.29'].map(mock.para).join('')));
 await page.evaluate(install,xml);
 await command('letter_layout');
 assert.deepEqual((await collect(page,'normal')).sign,{first:4,last:6,pages:[1],state:'together'});
 assert.deepEqual((await collect(page,'isolated')).sign,{first:4,last:6,pages:[1,2],state:'split'});
 // A detached date without a matching organisation is inconclusive.
 await page.evaluate(install,xml.replace('示例物业公司','正文。').replace('项目部','核对时间'));
 await page.click('#read');await page.waitForSelector('#results:visible');
 assert.match(await page.textContent('#alerts'),/落款位置待核对/);
 assert.equal(await page.locator('#signatures>div').count(),0);
}
async function run(browser){
 for(const four of [false,true]){
  const page=await browser.newPage({offline:true,viewport:{width:322,height:760}});
  page.setDefaultTimeout(9000);
  const errors=[];
  try{
   // Test the default auto-detect entry and a cold start from the ribbon.
   const command=await require('./word-pane-host.cjs')(page,errors,{fromRibbon:four,openEditor:false});
   const {entries,pack}=await fixture(four),original=entries.get('word/document.xml');
   const {xml,last,writes}=await editDate(page,command,original);
   await command('letter_layout');
   const n=four?2:1;
   const expected={first:last+1,last:last+1,pages:[n],state:'together'};
   assert.deepEqual(await collect(page,'normal'),{sign:expected,pages:n});
   if(four){
    assert.deepEqual((await collect(page,'split')).sign,{...expected,pages:[2,3],state:'split'});
    assert.deepEqual((await collect(page,'isolated')).sign,{...expected,pages:[3],state:'isolated'});
    assert.equal((await collect(page,'mismatch')).sign.state,'unverified');
    await page.evaluate(()=>{mock.apis.WordApiDesktop=0});
    assert.deepEqual(await collect(page,'normal'),{sign:{...expected,pages:[],state:'unverified'},pages:null});
    assert.equal(await page.locator('#signatures>div').count(),0);
    assert.match(await page.innerText('#alerts'),/未采集实际分页/);
   }
   await audit(page,await pack(original),await pack(xml),last);
   await command('letter_selection');
   assert.equal(await page.locator('#downloads a').count(),0);
   assert.ok(await page.isHidden('#results'));
   assert.deepEqual(await page.evaluate(()=>[mock.xml(),mock.dateWrites,mock.selectionWrites,mock.writes]),[xml,writes,0,0]);
   if(!four)await oldLetter(page,command);
   assert.deepEqual(errors,[]);
  }finally{await page.close()}
 }
 console.log('Packaged Word date edits and read-only comparison passed. Physical pages supplied by mock, not by Word.');
}
module.exports={fixture,install,editDate,collect,audit,oldLetter,run};
