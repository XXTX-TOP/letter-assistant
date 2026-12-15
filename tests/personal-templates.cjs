'use strict';
require('./hosted-only.cjs');
const assert=require('node:assert/strict');
const presets=require('../src/template-preset.js'),docs=require('../src/project.js');
const restore=(input,options)=>JSON.parse(JSON.stringify(presets.create(input,'共享样表',options)));
const full={rows:true,organization:true,wording:true};
const names=presets.allKinds();
assert(names.includes('工作联系函')&&names.length>=145);
for(const name of names){
 try{
  const draft=presets.fresh(name);
  for(const options of [{},full]){
   const stored=restore(draft,options);
   assert.equal(stored.format,'project-template/v1');
   const a=presets.start(stored),b=presets.start(stored);
   assert.deepEqual(a,b);assert.equal(presets.kind(a),name);
   assert(!a.blocks?.length&&!a.sheet?.photos?.length);
   assert(!a.number&&!a.seq&&!a.attachment&&!a.attachments);
   if(a.sheet){a.sheet.__sentinel='x';assert(!b.sheet.__sentinel)}
   if(a.daily){a.daily.closed='42';assert(!b.daily.closed)}
  }
 }catch(e){throw Error(name+' '+e.message,{cause:e})}
}
const letter={...presets.fresh('工作联系函'),to:'甲单位',seq:'034',agent:'甲某',numberYear:'2020',subject:'固定文字',template:'august',
 body:'示例内容',marks:{body:[[0,2,1,'']]},blocks:[{kind:'point',trade:'专业',place:'1栋',problem:'问题甲',advice:'建议甲',caption:'图',drawing:'',pics:[]}]};
letter.attachment='上一份附件';
letter.blocks[0].pics.push({url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',w:1,h:1});
const a=restore(letter);assert(!JSON.stringify(a).match(/甲单位|034|甲某|2020|固定文字|示例内容|专业|1栋|问题甲|建议甲/));
assert.equal(a.draft.template,'august');assert.equal(a.draft.blocks[0].kind,'point');
for(const field of ['org','branch','stem','to']){
 assert.equal(a.draft[field],'');assert.equal(presets.start(a)[field],'');
}
const portable=restore(letter,full);
for(const field of ['org','branch','stem','to'])assert.equal(presets.start(portable)[field],letter[field]);
assert(!JSON.stringify(portable).match(/上一份附件|data:image/));
const b=presets.start(portable);assert.equal(b.to,'甲单位');assert.deepEqual(b.marks,letter.marks);
assert.equal(letter.blocks[0].pics.length,1);assert.deepEqual(b.blocks[0].pics,[]);
assert(!b.seq&&!b.numberYear&&!b.agent&&!b.blocks[0].place);
const daily=docs.blank('户内整改日报');
Object.assign(daily.daily,{project:'示例甲',total:'35',closed:'10',urgentUnits:[{room:'3-101',count:'1',pending:'异常'}],
 workRates:[{company:'单位甲',trade:'玻璃',total:'12',closed:'3'}]});
const d=presets.start(restore(daily,full));assert.deepEqual(d.daily.workRates,[{company:'单位甲',trade:'玻璃',total:'',closed:''}]);
assert(!d.daily.total&&!d.daily.closed&&!d.daily.rate&&!d.daily.previous&&!d.daily.urgentUnits[0].room);
assert.equal(d.daily.project,'示例甲');assert(!JSON.stringify(restore(daily)).match(/示例甲|单位甲|异常|3-101/));
const work=require('../src/daily.js');
daily.daily.firms=[{...work.firm(),name:'施工单位甲',range:'旧楼栋',reason:'旧协调原因',issues:[{label:'旧问题',count:'21'}]},work.firm()];
const repeated=presets.start(restore(daily,full)).daily;
assert.deepEqual(repeated.firms,[{...work.firm(),name:'施工单位甲',issues:[work.issue()]},work.firm()]);
assert.equal(restore(daily).draft.daily.firms[0].name,'');
assert.deepEqual(restore(daily,{rows:false}).draft.daily.firms,[work.firm()]);
daily.daily.firms=[];
assert.deepEqual(restore(daily,full).draft.daily.firms,[work.firm()]);
const annual=docs.blank('项目合同');
annual.contract.quotes.push({label:'旧报价',mode:'flat',count:'9',times:'7',price:'900'});
annual.contract.points=[{count:'8',capacity:'3',where:'旧点位'}];
const renewal=presets.start(restore(annual,full)).contract;
assert.equal(renewal.quotes.length,3);
assert.deepEqual(renewal.quotes[2],{label:'',mode:'unit',count:'',times:'',price:''});
assert.deepEqual(renewal.points,[{count:'',capacity:'',where:''}]);
assert.equal(restore(annual,{rows:false}).draft.contract.points.length,4);
const meeting=docs.blank('会议纪要');
Object.assign(meeting,{attendees:'乙某',rows:[['施工跟进','示例甲','十天内']],venue:'例会厅'});
const minute=presets.start(restore(meeting,full));
assert.equal(minute.venue,meeting.venue);assert(!minute.attendees);assert.deepEqual(minute.rows,[['','','']]);
const m=docs.meetingNotice,invite=docs.blank(m.kind);
invite.body=m.compose({...m.defaults(),venue:'模拟会议室',when:'旧时间',attendees:'乙某',agenda:['旧议程']});
const reusable=presets.start(restore(invite,{organization:true}));
assert.deepEqual(m.read(reusable.body),{...m.defaults(),venue:'模拟会议室'});
assert.equal(restore(invite).draft.body,m.compose(m.defaults()));
assert.equal(restore(invite,full).draft.body,invite.body);
const hr=docs.blank('警告通知书');
Object.assign(hr.sheet,{employee:'某乙',employeeId:'111641',detail:'模拟情况',level:'严重',times:'2'});
const file=restore(hr,full);assert(!JSON.stringify(file).match(/某乙|111641|模拟情况|严重/));
file.draft.sheet.employee='旧值';assert.equal(presets.start(file).sheet.employee,'');
for(const kind of ['施工材料样本确认表','施工材料进场确认表']){
 const sample=docs.blank(kind);
 Object.assign(sample.sheet,{project:'模拟项目',contractor:'旧经办',center:'旧确认',engineer:'旧签字',quality:'旧审批'});
 sample.typography={title:'fzTitle'};sample.marks={'sheet.project':[[0,2,1,'FF0000']]};
 const source=presets.create(sample,'材料确认',full);
 const first=presets.start(source),second=presets.start(source);
 assert.equal(first.sheet.project,'模拟项目');
 assert(!JSON.stringify(source).includes('旧'));
 first.headers[0]='改动';first.typography.title='fzFang';first.marks['sheet.project'][0][2]=2;
 for(const safe of [sample,source.draft,second]){
  assert.notEqual(safe.headers[0],'改动');assert.equal(safe.typography.title,'fzTitle');
  assert.deepEqual(safe.marks['sheet.project'],[[0,2,1,'FF0000']]);
 }
}
const notice=docs.blank('装修施工温馨提示');
Object.assign(notice.sheet,{room:'旧房号',item2:'旧私户说明',show2:'no',item6:'可复用',itemOrder:'item4,item3,item2,item1,item5,item6'});
const saved=restore(notice,full);
assert(!JSON.stringify(saved).includes('旧'));
const next=presets.start(saved).sheet;
assert.equal(next.show2,'no');assert.equal(next.item6,'可复用');assert.equal(next.itemOrder,notice.sheet.itemOrder);
const lift=docs.blank('电梯保养通知');
Object.assign(lift.sheet,{company:'模拟维保方',reserve:'one',workDate:'2020-01-01',place:'旧楼栋'});
const plan=presets.start(restore(lift,full)).sheet;
assert.equal(plan.company,'模拟维保方');assert.equal(plan.reserve,'pending');assert(!plan.workDate&&!plan.place);
assert.notEqual(restore(lift).draft.sheet.company,'模拟维保方');
// Review only retained content. Never rewrite a project, address or signatory.
const prior={...docs.blank('对外通知'),issuer:'紫境雅苑客户服务中心'};
const red={...docs.blank('通知'),layout:'red',issuer:'紫樾府客户服务中心',masthead:'融 泽 府客户服务中心',
 title:'关于巡查的通知',body:'联系电话：１３８ ００００ ００００，地址：示例路1号，签字：示例甲',closing:'融泽府提示'};
const retained=presets.start(restore(red,full)),before=JSON.stringify(retained);
const warning=presets.reuseWarning(retained,prior);
assert.match(warning,/不同项目/);
for(const word of ['紫樾府','融泽府','署名','版头','结语','联系电话','地址','签字'])assert(warning.includes(word),word);
assert(!/示例甲|示例路|１３８|138/.test(warning));
assert.equal(JSON.stringify(retained),before);
for(const key of ['issuer','masthead','body','closing'])assert.equal(retained[key],red[key]);
assert.equal(presets.reuseWarning(presets.start(restore(red)),prior),'');
const shared=presets.start(restore(red,{wording:true}));
assert(!shared.issuer&&!shared.masthead);
assert.match(presets.reuseWarning(shared,prior),/当前稿.*紫境雅苑.*模板.*融泽府/);
assert.match(presets.reuseWarning(shared,prior),/联系电话/);
const note={...letter,branch:'紫樾府客户服务中心',body:'紫境雅苑巡查',to:'示例单位'};
const reuseLetter=presets.start(restore(note,full));
assert.equal(presets.reuseWarning(reuseLetter,prior),'');
assert.match(presets.reuseWarning({...reuseLetter,closing:'融泽府提示'},prior),/不同项目.*分公司或部门.*结语/);
const resident=docs.blank('装修施工温馨提示');
Object.assign(resident.sheet,{issuer:'紫樾府物业服务中心',item2:'融泽府专用事项',show2:'no',thanks:'感谢紫境雅苑业主配合。'});
assert.equal(presets.reuseWarning(resident,prior),'');
resident.sheet.thanks='感谢融泽府业主配合。';
assert.match(presets.reuseWarning(resident,prior),/不同项目.*结束语/);
assert.equal(presets.validateName('材料确认'),'材料确认');
assert.throws(()=>presets.validateName('目录/模板'));
assert.throws(()=>restore({...letter,template:'missing'}));
assert.throws(()=>presets.create(letter,'../外部'));
assert.throws(()=>presets.start({format:'unsupported'}));
console.log(names.length+' document types, fresh instances, retained formatting, empty figures, identities and signatures verified.');
