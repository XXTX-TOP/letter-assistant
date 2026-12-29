'use strict';
// Real offline UI and downloaded files. All uploaded pictures are drawn by
// this test. No local image, private font, Word or WPS installation is needed.
require('../hosted-only.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs/promises'),assert=require('node:assert/strict');

(async()=>{
 const browser=await chromium.launch({channel:process.argv[3]||'chrome'});
 try{
  const p=await browser.newPage({offline:true,acceptDownloads:true,colorScheme:'dark',viewport:{width:1440,height:940}});
  p.setDefaultTimeout(12000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('unexpected network')});
  p.on('dialog',d=>d.accept());
  await p.goto(pathToFileURL(process.argv[2]).href+'#editor');
  const ready=()=>p.evaluate(async()=>{
   await songReady;await document.fonts.ready;
   await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
  });
  await ready();
  const pictures=await p.evaluate(()=>{
   const picker=document.createElement('input');picker.type='file';picker.id='brandQA';picker.hidden=true;document.body.append(picker);
   function image(w,h,color,type){
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,w,h);
    ctx.fillStyle='#fff';ctx.fillRect(w/4,h/4,w/2,h/2);
    return canvas.toDataURL(type).split(',')[1];
   }
   return [image(240,60,'#bd3519','image/png'),image(80,120,'#2864b6','image/jpeg')];
  });
  const fixtures=pictures.map((data,i)=>({name:i?'right-fixture.jpg':'left-fixture.png',
   mimeType:i?'image/jpeg':'image/png',buffer:Buffer.from(data,'base64')}));
  const defaults={left:'north',right:'key'};
  const draft=()=>p.evaluate(()=>projectUI.get());
  const slots=async()=>{
   assert(await p.isVisible('#noticeBrand'));
   if(!await p.locator('#noticeBrand').evaluate(el=>el.open))await p.click('#noticeBrand summary');
  };
  const choose=async(name,query)=>{
   if(await p.isVisible('#railShow'))await p.click('#railShow');
   if(query){
    await p.click('#chooseType');await p.fill('#typeFilter',query);
    await p.locator('#typeList').getByRole('button',{name,exact:true}).click();
   }else await p.locator('#quickTypes').getByRole('button',{name,exact:true}).click();
   await ready();assert.equal((await draft()).kind,name);
  };
  const upload=async(side,files)=>{
   const chooser=p.waitForEvent('filechooser');await p.click('#upload-'+side);
   await (await chooser).setFiles(files);
  };
  const replace=async(side,file)=>{
   await upload(side,file);
   await p.waitForFunction(side=>$('logo-'+side).value==='custom'&&!$('upload-'+side).disabled,side);
   await ready();
  };
  const download=async button=>{
   const waiting=p.waitForEvent('download');await p.click(button);
   const item=await waiting;assert.equal(await item.failure(),null);
   return {name:item.suggestedFilename(),buffer:await fs.readFile(await item.path())};
  };
  const load=async(selector,file)=>{
   const previous=await p.evaluate(()=>projectUI.stamp);
   await p.setInputFiles(selector,{...file,mimeType:'application/json'});
   await p.waitForFunction(n=>projectUI.stamp!==n,previous);await ready();
  };
  const noEmbed=async()=>{
   if(await p.isVisible('#wfEmbed'))await p.uncheck('#wfEmbed');
   else{
    if(!await p.locator('#projectOptions').evaluate(el=>el.open))await p.click('#projectOptions summary');
    await p.uncheck('[data-doc=embed]');
   }
   await ready();assert.equal((await draft()).embed,false);
  };
  // Compare actual image locations to the page margins in rendered points.
  const preview=async(marks,minPages=1)=>{
   await ready();
   const result=await p.evaluate(async marks=>{
    const root=$('sheets');root.classList.add('measuringProof');
    try{
     const pages=[...root.querySelectorAll('.paper')];
     const sides=['left','right'].filter(s=>marks[s]!=='none');
     const all=[];
     for(const page of pages){
      const icons=[...page.querySelectorAll('img.noticeMark')];
      if(icons.length!==sides.length)throw Error('missing or extra preview logo');
      await Promise.all(icons.map(el=>el.decode()));
      const box=page.getBoundingClientRect(),style=getComputedStyle(page);
      const pt=parseFloat(style.width)*.75/box.width;
      all.push(icons.map((el,i)=>{
       const side=sides[i],value=marks[side],r=el.getBoundingClientRect();
       const src=value==='north'?vectorData('gold'):value==='key'?vectorData('seal'):value.url;
       const gap=(side==='left'?r.left-box.left:box.right-r.right)*pt;
       const target=parseFloat(side==='left'?style.paddingLeft:style.paddingRight)*.75;
       if(el.src!==src||!el.naturalWidth||!r.width||!r.height||r.top<box.top||Math.abs(gap-target)>.15||
          (r.bottom-box.top)*pt>parseFloat(style.paddingTop)*.75)throw Error('preview logo data, side or overlap');
       return {side,y:(r.top-box.top)*pt,w:r.width*pt,h:r.height*pt};
      }));
     }
     return all;
    }finally{root.classList.remove('measuringProof')}
   },marks);
   assert(result.length>=minPages,'preview pagination');
   for(const page of result)page.forEach((m,i)=>{
    for(const k of ['y','w','h'])assert(Math.abs(m[k]-result[0][i][k])<.1,'header shifted on later pages');
   });
   return result[0];
  };
  // Reopen the download, not an in-memory exporter model. Follow the sectPr
  // reference and header-local image relationships, including SVG fallbacks.
  const word=async(marks,text,minPages=1)=>{
   const layout=await preview(marks,minPages);
   const file=await download('#export');assert.match(file.name,/\.docx$/i);
   await p.setInputFiles('#brandQA',{...file,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
   await p.evaluate(async({marks,text,layout})=>{
    const pkg=await wordArchive.open($('brandQA').files[0]);
    const all=(node,name)=>[...node.getElementsByTagNameNS('*',name)];
    const one=(node,name)=>{const rows=all(node,name);if(rows.length!==1)throw Error('bad '+name+' count');return rows[0]};
    const expect=(ok,msg)=>{if(!ok)throw Error(msg)};
    const r='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const section=one(pkg.doc,'sectPr');
    expect(pkg.doc.documentElement.textContent.includes(text),'wrong exported document');
    expect(!all(pkg.doc,'drawing').length,'header art leaked into body');
    if(!layout.length){
     expect(!all(section,'headerReference').length&&!pkg.paths.some(s=>/header\d|word\/media\//.test(s)),'disabled logo still saved');
     return;
    }
    const ref=one(section,'headerReference'),headerPath=pkg.headers.get(ref.getAttributeNS(r,'id'));
    expect(headerPath==='word/header1.xml'&&ref.getAttributeNS(ref.namespaceURI,'type')==='default'&&!all(section,'titlePg').length,'not a repeating default header');
    const hdr=pkg.xml(headerPath),rels=pkg.xml('word/_rels/header1.xml.rels');
    const records=all(rels,'Relationship'),byId=new Map(records.map(n=>[n.getAttribute('Id'),n]));
    expect(byId.size===records.length,'duplicate header-local relationship');
    const linked=new Set(),used=new Set();
    async function part(node){
     const id=node.getAttributeNS(r,'embed'),rel=byId.get(id),target=rel?.getAttribute('Target');
     expect(rel?.getAttribute('Type')===r+'/image'&&!rel.hasAttribute('TargetMode')&&/^media\/[^/]+$/.test(target),'unresolved or external header art');
     used.add(id);linked.add('word/'+target);
     return pkg.resource('word/'+target);
    }
    const anchors=all(hdr,'anchor');
    expect(anchors.length===layout.length&&!all(hdr,'inline').length,'bad number or type of logos');
    for(const [i,a] of anchors.entries()){
     const pos=one(a,'positionH'),vertical=one(a,'positionV'),extent=one(a,'extent');
     const side=one(pos,'align').textContent,value=marks[side],where=layout[i];
     expect(side===where.side&&pos.getAttribute('relativeFrom')==='margin'&&vertical.getAttribute('relativeFrom')==='page','wrong header alignment');
     expect(a.getAttribute('behindDoc')==='1'&&all(a,'wrapNone').length===1,'logo changes text flow');
     const points=[+one(vertical,'posOffset').textContent,+extent.getAttribute('cx'),+extent.getAttribute('cy')];
     expect(points.every((n,k)=>Math.abs(n/12700-[where.y,where.w,where.h][k])<.15),'preview and DOCX disagree on geometry');
     const png=await part(one(a,'blip')),built=typeof value==='string';
     const data=built?(value==='north'?editorArt.record:editorArt.key):value.url;
     const raw=atob(data.split(',')[1]);
     expect(png.length===raw.length&&png.every((b,n)=>b===raw.charCodeAt(n)),'wrong logo bytes');
     const svg=all(a,'svgBlip');
     expect(svg.length===(built?1:0),'wrong vector fallback');
     if(built)expect(new TextDecoder().decode(await part(svg[0]))===(value==='north'?editorArt.gold:editorArt.seal),'wrong vector logo');
    }
    expect(used.size===records.length&&pkg.paths.filter(s=>s.startsWith('word/media/')).every(s=>linked.has(s)),'orphaned or stale logo');
   },{marks,text,layout});
  };
  await choose('整改通知书','整改告知书');
  await p.selectOption('#rectPreset','整改告知书');
  assert.equal((await draft()).closing,'特此告知。');
  assert.equal((await draft()).rect.receipt,'both');
  assert.equal((await draft()).to,'业主及装修施工负责人');
  await p.fill('[data-rect=room]','2-301');await p.fill('[data-rect=serial]','17');
  await p.fill('#docBody','合成记录甲，请核对标识。');
  await p.fill('[data-rect=actions]','请按确认的内容处理。');
  await p.fill('[data-rect=due]','按书面约定日期。');
  await p.fill('#docIssuer','示例服务中心');
  await noEmbed();await slots();
  assert.equal((await draft()).title,'整改告知书');
  assert.deepEqual((await draft()).noticeLogos,defaults);
  await preview(defaults);
  await p.selectOption('#logo-left','key');await p.selectOption('#logo-right','north');
  await preview({left:'key',right:'north'});
  await p.selectOption('#logo-right','none');
  await preview({left:'key',right:'none'});
  await replace('left',fixtures[0]);await replace('right',fixtures[1]);
  const custom=(await draft()).noticeLogos;
  assert.deepEqual([custom.left.w,custom.left.h,custom.right.w,custom.right.h],[240,60,80,120]);
  assert.notEqual(custom.left.url,custom.right.url);
  for(const value of Object.values(custom))assert.match(value.url,/^data:image\/png;base64,/);
  await p.selectOption('#logo-left','none');
  await p.selectOption('#logo-left','custom');
  assert.deepEqual((await draft()).noticeLogos,custom);
  const version=await p.evaluate(()=>projectUI.stamp);
  await upload('left',[]);
  await upload('right',{name:'bad.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
  await p.waitForFunction(()=>$('logoTip').textContent.includes('格式不符')&&!$('upload-right').disabled);
  assert.equal(await p.evaluate(()=>projectUI.stamp),version,'cancelled or invalid input dirtied the draft');
  assert.deepEqual((await draft()).noticeLogos,custom);
  await word(custom,'整改告知书');
  const saved=await download('#save');
  assert.deepEqual(JSON.parse(saved.buffer).noticeLogos,custom);
  assert.doesNotMatch(saved.buffer.toString(),/left-fixture|right-fixture/);
  await p.uncheck('#noticeBranded');
  assert(await p.isHidden('#logoSlots'));
  await word({left:'none',right:'none'},'整改告知书');
  await p.check('#noticeBranded');await preview(custom);
  // Hold a real decode until the user resets the page. The old upload
  // must not overwrite the reset or trigger a fresh edit on completion.
  await p.evaluate(()=>{
   const decode=HTMLImageElement.prototype.decode;
   HTMLImageElement.prototype.decode=async function(){
    if(this.isConnected||!this.src.startsWith('blob:'))return decode.call(this);
    HTMLImageElement.prototype.decode=decode;
    await decode.call(this);
    await new Promise(done=>window.releaseBrandDecode=done);
   };
  });
  await upload('left',fixtures[1]);await p.waitForFunction(()=>!!window.releaseBrandDecode);
  const blocked='正在处理页眉图片，请稍后再试。',unexpected=[];
  const onDownload=item=>unexpected.push(item.suggestedFilename());
  p.on('download',onDownload);
  assert(await p.evaluate(()=>projectUI.check()===null),'checked the old logo during an upload');
  assert.equal(await p.textContent('#flash'),blocked);
  for(const action of ['#save','#export']){
   await p.evaluate(()=>{$('flash').textContent=''});
   await p.click(action);await ready();
   assert.equal(await p.textContent('#flash'),blocked,action+' did not explain the pending image');
  }
  await p.evaluate(()=>{$('flash').textContent=''});
  await p.click('#wordLibrary');
  if(await p.isVisible('#templateLibrary')){
   await p.click('#presetStart');
   assert(await p.isHidden('#presetDialog'),'opened a template with an unfinished image');
   if(await p.isVisible('#templateLibrary'))await p.click('#libraryClose');
  }
  assert.equal(await p.textContent('#flash'),blocked);
  assert.deepEqual((await draft()).noticeLogos,custom);
  await p.click('#logoReset');
  const resetVersion=await p.evaluate(()=>{window.releaseBrandDecode();return projectUI.stamp});
  await preview(defaults);
  p.off('download',onDownload);
  assert.deepEqual(unexpected,[],'downloaded the old logo during an upload');
  assert.equal(await p.evaluate(()=>projectUI.stamp),resetVersion);
  assert.deepEqual((await draft()).noticeLogos,defaults);
  await load('#load',saved);await preview(custom);

  // A template without organization data cannot include a private upload.
  const preset=async include=>{
   await p.click('#wordLibrary');await p.click('#presetStart');
   await p.fill('#presetName',include?'合成单位页眉':'合成通用模板');
   if(include)await p.check('#presetOrg');
   assert.match(await p.textContent('#presetNote'),include?/图片将一同保留/:/图片不会保留/);
   const file=await download('#presetExport');
   assert.match(file.name,/\.模板\.json$/);assert.doesNotMatch(file.buffer.toString(),/合成记录甲|2-301/);
   return file;
  };
  const plain=await preset(false),branded=await preset(true);
  assert.doesNotMatch(plain.buffer.toString(),/data:image\//);
  assert.deepEqual(JSON.parse(branded.buffer).draft.noticeLogos,custom);
  for(const file of [plain,branded]){
   const restored=await p.evaluate(f=>templatePreset.start(f),JSON.parse(file.buffer));
   assert.equal(restored.title,'整改告知书');
   assert.equal(restored.closing,'特此告知。');
   assert.equal(restored.rect.receipt,'both');
   assert.equal(restored.rect.room+restored.rect.serial+restored.body,'');
  }
  assert.deepEqual((await p.evaluate(()=>projectDocs.emptyForm(projectUI.get()).d)).noticeLogos,custom);
  assert(await p.evaluate(file=>{
   const a=templatePreset.start(file),b=templatePreset.start(file);
   a.noticeLogos.left.w=42;a.noticeLogos.right='none';
   return [b,file.draft,projectUI.get()].every(d=>d.noticeLogos.left.w===240&&d.noticeLogos.right.h===120);
  },JSON.parse(branded.buffer)));
  await load('#presetFile',plain);
  await preview({left:'none',right:'none'});
  assert.deepEqual((await draft()).noticeLogos,{left:'none',right:'none'});
  assert.equal(await p.locator('#logoSlots option[value=custom]').count(),0);
  assert.equal(await p.locator('#logoSlots img[src]').count(),0);
  await load('#presetFile',branded);await preview(custom);
  assert.equal((await draft()).body,'');
  await load('#load',saved);

  await choose('对外通知');await slots();
  assert.deepEqual((await draft()).noticeLogos,defaults);
  await p.fill('#topicName','合成作业安排');await p.fill('#docIssuer','示例服务中心');
  await p.fill('#docBody',Array.from({length:58},(_,i)=>'请核对第'+(i+1)+'处的现场记录。').join('\n'));
  await noEmbed();
  await replace('right',fixtures[1]);
  await word({left:'north',right:custom.right},'关于合成作业安排的通知',2);
  await choose('公告');await slots();
  assert.deepEqual((await draft()).noticeLogos,defaults);
  await p.fill('#topicName','合成区域调整');await p.fill('#docIssuer','示例服务中心');
  await p.fill('#docBody','请按临时指引通行。');await noEmbed();
  await p.selectOption('#logo-left','none');
  await word({left:'none',right:'key'},'关于合成区域调整的公告');
  await choose('通知','通知');await slots();
  assert.deepEqual((await draft()).noticeLogos,defaults);
  await p.fill('#docTitle','合成通知');await p.fill('#docBody','请核对标识位置。');
  await p.fill('#docIssuer','示例服务中心');await noEmbed();
  await replace('left',fixtures[0]);
  await word({left:custom.left,right:'key'},'合成通知');

  await p.click('#residentButton');await p.selectOption('#residentKind','计划停电通知');await ready();
  await slots();assert.deepEqual((await draft()).noticeLogos,defaults);
  await p.fill('[data-sheet=schedule]','合成时段');await p.fill('[data-sheet=site]','示例楼栋');
  await p.fill('[data-sheet=issued]','2026-03-12');await noEmbed();
  await p.selectOption('#logo-right','north');
  await word({left:'north',right:'north'},'示例楼栋');
  await choose('会议纪要');assert(await p.isHidden('#noticeBrand'));
  await choose('整改通知书');await preview(custom);
  assert.equal((await draft()).body,'合成记录甲，请核对标识。');
  await choose('公告');await preview({left:'none',right:'key'});
  await choose('对外通知');await preview({left:'north',right:custom.right},2);
  assert.deepEqual(errors,[]);
  console.log('Offline notice headers, custom logos, cancellation, reset, draft and template isolation, repeat placement and exported DOCX media passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
