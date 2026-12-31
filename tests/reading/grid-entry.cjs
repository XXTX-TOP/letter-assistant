const {chromium}=require('playwright-core'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
(async()=>{
 const br=await chromium.launch({headless:true,chromiumSandbox:true,executablePath:process.env.CHROMIUM_FOR_TEST,args:['--disable-background-networking']});
 const ctx=await br.newContext({offline:true,acceptDownloads:true,viewport:{width:1344,height:898}}),p=await ctx.newPage();
 const out=process.argv[2]||fs.mkdtempSync(path.join(require("os").tmpdir(),"grid-check-")),errs=[];
 const shot=name=>process.argv[2]&&p.screenshot({path:path.join(out,name+'.png')});
 const c=s=>p.locator(s).first().click();
 p.setDefaultTimeout(process.argv[2]?4500:18000);p.on('pageerror',e=>{errs.push(e.message);console.log(e.stack.slice(0,280))});p.on('request',r=>{if(/^https?:/i.test(r.url()))errs.push('network')});
 try{
 await p.goto(pathToFileURL(path.resolve('dist/LetterAssistant.html')).href);
 await p.waitForSelector('.la-center[aria-busy="false"]');await c('[data-lc-action=smart]');
 const text='关于核查排水设备的通知\n各部门：\n一、设施排查\n请对照清单核查 MEP-A0284 设备运行情况。\n二、资料整理\n请提交原始记录。\n示例服务中心\n2026年12月31日';
 const state=()=>p.evaluate(()=>['letterFormatSource','letterSmartFormat','letterBatchUI','letterTabs','letterClean','letterOutline'].map(k=>Object.getOwnPropertyDescriptor(globalThis,k)?.get?'cold':'active'));console.log('Opened formatter',await state());
 await p.fill('#sfText',text);await c('#sfRead');await c('#sfConfigure');await shot('profile');
 const d='#letterStylesPanel ';
 const withNumbers=process.env.CHECK_PAGE_FIELDS==='1';
 await c(d+'summary');await p.selectOption(d+'[name=paper]','A5'); await p.fill(d+'[name=t]','30');await p.fill(d+'[name=b]','21');await p.fill(d+'[name=l]','18');await p.fill(d+'[name=r]','19');await p.fill(d+'[name=name]','清单审阅用');
 await p.check(d+'[name=grid]');await p.fill(d+'[name=rows]','23');await p.fill(d+'[name=columns]','');
 if(withNumbers){
  await p.check(d+'[name=footer]');
  await p.selectOption(d+'[name=footerPosition]','outside');
  await p.selectOption(d+'[name=footerStyle]','of');
  await p.selectOption(d+'[name=footerFont]','楷体');
  await p.fill(d+'[name=footerSize]','10.5');
 }
 await p.selectOption(d+'[name=role]','body');await p.fill(d+'[name=size]','15');await p.selectOption(d+'[name=latin]','Georgia');await c(d+'[name=select]');
 await p.waitForFunction(()=>document.querySelector('#sfProfile')?.value==='saved');
 console.log(await p.locator('#sfScope').innerText(),await p.locator('#sfStatus').innerText());
 assert.ok(await p.isDisabled('#sfGrid'));assert.ok(!(await p.isChecked('#sfGrid')));
 await c('#sfLayout');await c('#sfGrid');assert.ok(await p.isChecked('#sfGrid'));
 await c('#sfUndo');assert.ok(!(await p.isChecked('#sfGrid')));assert.ok(await p.isChecked('#sfLayout'));
 await c('#sfGrid');
 assert.equal(await p.isVisible('#sfFooter'),withNumbers);
 assert.equal(await p.isChecked('#sfFooter'),false);
 if(withNumbers){
  await c('#sfFooter');assert.equal(await p.isChecked('#sfFooter'),true);
  await c('#sfUndo');assert.equal(await p.isChecked('#sfFooter'),false);
  assert.equal(await p.isChecked('#sfGrid'),true);
  await c('#sfFooter');assert.match(await p.innerText('#sfStatus'),/页码/);
 }
 await shot('review');
 const pending=p.waitForEvent('download',{timeout:5400}).catch(()=>null);await c('#sfSave');
 const target=path.join(out,'styled.docx');
 const dwn=await pending;if(!dwn)throw Error(await p.locator('#sfStatus').innerText());await dwn.saveAs(target);fs.writeFileSync(path.join(out,'original.txt'),text);
 const py=[
  'import sys,zipfile,xml.etree.ElementTree as ET',
  'doc=ET.fromstring(zipfile.ZipFile(sys.argv[1]).read("word/document.xml"))',
  'w="{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"',
  's=doc.find(".//"+w+"sectPr")','grid=s.find(w+"docGrid")',
  'get=lambda node,key: int(s.find(w+node).attrib[w+key])',
  'h=get("pgSz","h")-get("pgMar","top")-get("pgMar","bottom")',
  'assert get("pgSz","w")==8391 and grid.attrib[w+"type"]=="lines" and h//get("docGrid","linePitch")==23',
  'original=open(sys.argv[2],encoding="utf-8").read().splitlines()',
  'assert ["".join(v.text or "" for v in para.iter(w+"t")) for para in doc.iter(w+"p")]==original',
  'z=zipfile.ZipFile(sys.argv[1])',
  'if not '+(withNumbers?'True':'False')+': assert not s.findall(w+"footerReference") and not any(f.startswith("word/footer") for f in z.namelist())',
  'else:',
  ' assert [n.get(w+"type") for n in s.findall(w+"footerReference")]==["default","even"]',
  ' assert ET.fromstring(z.read("word/settings.xml")).find(w+"evenAndOddHeaders") is not None',
  ' for i,side in enumerate(["right","left"],1):',
  '  f=ET.fromstring(z.read("word/footer%d.xml"%i))',
  '  assert f.find(".//"+w+"jc").get(w+"val")==side',
  '  assert f.find(".//"+w+"sz").get(w+"val")=="21" and f.find(".//"+w+"rFonts").get(w+"eastAsia")=="楷体"',
  '  assert [k.text.strip() for k in f.iter(w+"instrText")]==["PAGE","NUMPAGES"]',
  ' print("Outside page numbers, odd/even footers, PAGE/NUMPAGES, 10.5pt verified")',
  'print("A5",h,"twips",get("docGrid","linePitch"),"pitch",len(original),"unchanged paragraphs")'
 ].join('\n');
 console.log(require('node:child_process').execFileSync('python3',['-IBS','-c',py,target,path.join(out,'original.txt')],{encoding:'utf8'}));
 console.log('saved',fs.statSync(target).size,'errors',errs);
 await c('#sfClose');await p.waitForSelector('[data-lc-action=smart]');await p.reload();await p.waitForSelector('.la-center[aria-busy="false"]');await c('[data-lc-action=smart]'); await p.setInputFiles('#sfFile',target); await p.waitForSelector('#sfRows li');assert((await p.innerText('#sfRows')).includes('请对照清单核查 MEP-A0284 设备运行情况。')); console.log('Reopened .docx',await state());assert.deepEqual(errs,[]);
 }catch(e){console.log((await p.locator('dialog[open]').last().textContent({timeout:400}).catch(()=>'' )).slice(-210));await shot('error');throw e}finally{await br.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
