// One synthetic WPS host. No client, user documents, network or filesystem writes.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const fontCheck=require('../font-check.js');
const sampler=require('./collector.js')(require('../../src/print-rules.json'),fontCheck);
async function paneEvents(app,listeners,notice){
 const timers=new Map(),page={},controls={fontAuto:{},fontRetry:{},fontMessage:{dataset:{}}};
 let timerID=0,scans=0,finish;
 const sandbox={
  window:{addEventListener:(type,fn)=>{page[type]=fn}},
  document:{getElementById:id=>controls[id],addEventListener:(type,fn)=>{page[type]=fn}},
  setTimeout(fn){timers.set(++timerID,fn);return timerID},clearTimeout:id=>timers.delete(id)
 };
 vm.runInNewContext(fs.readFileSync(require.resolve('../font-check.js'),'utf8'),sandbox);
 const flush=()=>{
  assert.equal(timers.size,1);
  const [fn]=timers.values();timers.clear();return fn();
 };
 sandbox.letterFontCheck.mount('WPS',()=>{
  scans++;
  if(scans===1)return new Promise(resolve=>{finish=resolve});
  return notice;
 },events=>sampler.fontEvents(app,events));
 listeners.get('DocumentOpen')();listeners.get('WindowActivate')();
 const running=flush();
 listeners.get('AfterTaskPaneHidden')();
 finish(notice);await running;
 assert.doesNotMatch(controls.fontMessage.textContent,/未检出/);
 assert(!listeners.has('DocumentOpen')&&!timers.size);
 listeners.get('AfterTaskPaneShow')();await flush();
 assert.match(controls.fontMessage.textContent,/未检出/);
 listeners.get('DocumentOpen')();
 controls.fontAuto.checked=false;controls.fontAuto.onchange();
 assert(!timers.size&&!listeners.size);
 controls.fontAuto.checked=true;controls.fontAuto.onchange();
 assert(timers.size&&listeners.has('DocumentOpen'));
 page.pagehide();
 assert(!timers.size&&!listeners.size);assert.equal(scans,2);
}
async function check(){
 const lines=['工作联系函\r','一、合成样稿跨页测试\r','模拟办公室\r','2026年1月1日\r'];
 const text=lines.join(''),cut=text.indexOf('跨页'),files=new Map();
 let xmlReads=0,choice=-1,directory='/output',pageStart=cut,breakAt=cut,badSlice=false;
 function range(start=0,end=text.length){
  const second=end>=breakAt;
  return {
   Start:start,End:end,Text:badSlice&&start===cut&&end===text.length?'错误范围':text.slice(start,end),
   Font:{NameFarEast:'仿宋',Name:'SimSun',Size:14},ParagraphFormat:{KeepWithNext:-1,SpaceAfter:9999999},
   Information(key){return {1:second?1:10,3:second?2:1,4:2,5:second?-1:0,6:second?-1:105.2,10:3}[key]},
   GoTo(what,which,n){return what===1&&which===1&&n===2?range(pageStart,pageStart):null}
  };
 }
 const doc=Object.freeze({
  FullName:'/private/personal.docx',Content:range(),Range:range,PageSetup:{PageWidth:595},
  Paragraphs:{Count:lines.length,Item(n){
   const start=lines.slice(0,n-1).join('').length;
   return {Range:range(start,start+lines[n-1].length)};
  }},
  Characters:{Count:text.length,Item:n=>range(n-1,n)},
  get WordOpenXML(){xmlReads++;return '<w:document>模拟</w:document>'},
  ExportAsFixedFormat(path,format,show){assert.equal(format,17);assert.equal(show,false);files.set(path,'%PDF-')}
 });
 const app={Version:'test',ActiveDocument:doc,
  FileDialog(type){assert.equal(type,4);return {Show:()=>choice,SelectedItems:{Item:n=>n===1?directory:null}}},
  FileSystem:{Exists:path=>files.has(path),writeFileString:(path,s)=>files.set(path,s),readFileString:path=>files.get(path)}
 };
 assert.equal(sampler.capabilities(null).read,false);
 assert.equal(sampler.capabilities(app).pdf,true);
 const unknown=await sampler.inspectFonts(app);
 assert.equal(unknown.complete,false);assert.deepEqual(unknown.unlisted,[]);
 const fontCalls=[];
 app.FontNames={Count:2,Item(i){fontCalls.push(i);return ['宋体','FangSong_GB2312'][i-1]}};
 const notice=await sampler.inspectFonts(app);
 assert.deepEqual(fontCalls,[1,2]);
 assert.deepEqual(notice.unlisted,['仿宋']);
 assert.match(fontCheck.describe('WPS',notice)[1],/未检出.*仿宋.*嵌字/);
 assert.doesNotMatch(JSON.stringify(notice),/模拟|personal|合成样稿|FangSong_GB2312/);
 app.FontNames={Count:2,Item:i=>['宋体','FangSong'][i-1]};
 assert.deepEqual((await sampler.inspectFonts(app)).unlisted,[]);
 app.FontNames={Count:2,Item:i=>i===1?'宋体':null};
 assert.equal((await sampler.inspectFonts(app)).complete,false);
 assert.equal(xmlReads,0);assert.equal(files.size,0);
 const listeners=new Map();
 let changes=0;
 app.ApiEvent={AddApiEventListener:(name,cb)=>listeners.set(name,cb),RemoveApiEventListener:name=>listeners.delete(name)};
 const hooks=sampler.fontEvents(app,{change:()=>changes++,hide:()=>hooks.pause(),show:()=>hooks.resume()});
 hooks.resume();hooks.resume();
 listeners.get('DocumentOpen')();listeners.get('WindowActivate')();assert.equal(changes,2);
 listeners.get('AfterTaskPaneHidden')();
 assert(!listeners.has('DocumentOpen')&&!listeners.has('WindowActivate'));
 listeners.get('AfterTaskPaneShow')();assert(listeners.has('DocumentOpen'));
 hooks.close();assert.equal(listeners.size,0);
 await paneEvents(app,listeners,notice);
 const result=await sampler.read(app,{characters:{start:cut,count:2}});
 assert.equal(result.format,'letter-layout/v1');
 assert.equal(result.engine,'WPS');assert.equal(result.source,'WPS JS');
 assert.equal(result.pageCount,2);
 assert.deepEqual(result.paragraphs.map(p=>p.role),['title','heading1','signature','date']);
 assert.deepEqual(result.paragraphs.map(p=>p.pages),[[1],[1,2],[2],[2]]);
 assert.equal(result.paragraphs[1].spaceAfter,null);
 assert.equal(result.paragraphs[1].keepWithNext,-1);
 assert.deepEqual(result.characters.map(p=>[p.index,p.page,p.adjustedPage,p.x,p.y]),
  [[cut-1,1,10,0,105.2],[cut,2,1,null,null]]);
 assert.equal(result.includesText,false);
 assert.deepEqual(result.coverage,{header:'not-read',footer:'not-read',protectedParts:'unverified',documentReadOnly:null});
 assert.match(result.warnings.join(' '),/未读取页眉、页脚.*只读/);
 // A measurable header margin is not a readable header. Body sampling
 // must not open a story, fetch the full file or expose host error strings.
 let storyReads=0;
 const restricted=Object.create(doc,{
  ReadOnly:{value:true},PageSetup:{value:{HeaderDistance:27,FooterDistance:24}},
  Sections:{get(){storyReads++;throw Error('hidden contents')}}
 });
 const safe=await sampler.read({ActiveDocument:restricted});
 assert.equal(safe.coverage.documentReadOnly,true);
 assert.equal(safe.metadata.pageSetup.headerDistance,27);
 assert.match(safe.warnings.join(' '),/当前文档为只读.*未读取页眉、页脚/);
 const denied=Object.create(restricted,{
  ReadOnly:{get(){throw Error('hidden mode')}},
  Content:{value:{Start:0,End:text.length,get Text(){throw Error('hidden body')}}}
 });
 const uncertain=await sampler.read({ActiveDocument:denied});
 assert.equal(uncertain.coverage.documentReadOnly,null);
 assert.equal(uncertain.pagination,'paragraphs-only');
 assert.match(uncertain.warnings.join(' '),/未能读取完整正文/);
 assert.doesNotMatch(JSON.stringify(uncertain),/hidden|当前文档为只读/);
 await assert.rejects(sampler.read({ActiveDocument:{get Paragraphs(){throw Error('hidden count')}}}),/未取得段落数量.*页眉、页脚和只读/);
 const blocked=Object.create(doc,{Paragraphs:{value:{Count:1,Item(){throw Error('hidden range')}}}});
 await assert.rejects(sampler.read({ActiveDocument:blocked}),/第 1 段无法读取.*未生成报告.*只读/);
 assert.equal(storyReads,0);assert.equal(xmlReads,0);assert.equal(files.size,0);
 assert.doesNotMatch(JSON.stringify(result),/工作联系函|模拟|个人|personal|private|"text":/);
 const full=await sampler.read(app,{text:true});
 assert.deepEqual(full.pages.map(p=>p.text),[text.slice(0,cut),text.slice(cut)]);
 assert.equal(full.paragraphs.map(p=>p.text).join(''),text);
 pageStart=0;
 const partial=await sampler.read(app,{text:true});
 assert.deepEqual(partial.pages,[]);assert.equal(partial.pagination,'paragraphs-only');
 assert.deepEqual(partial.paragraphs[1].pages,[1,2]);
 pageStart=cut;badSlice=true;
 assert.deepEqual((await sampler.read(app)).pages,[]);
 badSlice=false;
 await assert.rejects(sampler.read(app,{characters:{start:1,count:257}}),/256/);
 await assert.rejects(sampler.read(app,{characters:{start:text.length,count:2}}),/范围/);
 await assert.rejects(sampler.read(app,{cancelled:()=>true}),/取消/);
 const moving=sampler.read(app);breakAt=cut+1;
 await assert.rejects(moving,/边界/);breakAt=cut;
 assert.equal(xmlReads,0);assert.equal(files.size,0);
 choice=0;assert.equal(sampler.save(app,'xml','sample'),null);choice=-1;
 assert.throws(()=>sampler.save(app,'pdf','../sample'),/文件名/);
 directory='https://example.invalid/';assert.throws(()=>sampler.save(app,'pdf','sample'),/本机/);
 directory='/output';assert.equal(files.size,0);
 const noXML=Object.create(doc,{WordOpenXML:{get(){throw Error('hidden XML')}}});
 assert.throws(()=>sampler.save({...app,ActiveDocument:noXML},'xml','unavailable'),/未导出 XML.*页眉、页脚及只读/);
 assert.equal(files.size,0);
 assert.ok(sampler.save(app,'json','sample',result).checked);
 assert.deepEqual(JSON.parse(files.get('/output/sample.json')),result);
 assert.throws(()=>sampler.save(app,'json','sample',full),/同名/);
 assert.equal(files.get('/output/sample.json'),JSON.stringify(result));
 assert.equal(sampler.save(app,'pdf','sample').checked,false);
 assert.equal(files.get('/output/sample.pdf'),'%PDF-');
 assert.equal(xmlReads,0);
 assert.ok(sampler.save(app,'xml','sample').checked);
 assert.throws(()=>sampler.save(app,'xml','sample'),/同名/);
 assert.equal(xmlReads,1);
 app.ActiveDocument={FullName:'/private/other.docx'};
 assert.throws(()=>sampler.save(app,'json','other',full),/切换/);
 assert.equal(files.size,3);
 console.log('WPS synthetic layout and local export checks passed');
}
check().catch(err=>{console.error(err);process.exitCode=1});
