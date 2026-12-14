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
const a=restore(letter);assert(!JSON.stringify(a).match(/甲单位|034|甲某|2020|固定文字|示例内容|专业|1栋|问题甲|建议甲/));
assert.equal(a.draft.template,'august');assert.equal(a.draft.blocks[0].kind,'point');
const b=presets.start(restore(letter,full));assert.equal(b.to,'甲单位');assert.deepEqual(b.marks,letter.marks);
assert(!b.seq&&!b.numberYear&&!b.agent&&!b.blocks[0].place);
const daily=docs.blank('户内整改日报');
Object.assign(daily.daily,{project:'示例甲',total:'35',closed:'10',urgentUnits:[{room:'3-101',count:'1',pending:'异常'}],
 workRates:[{company:'单位甲',trade:'玻璃',total:'12',closed:'3'}]});
const d=presets.start(restore(daily,full));assert.deepEqual(d.daily.workRates,[{company:'单位甲',trade:'玻璃',total:'',closed:''}]);
assert(!d.daily.total&&!d.daily.closed&&!d.daily.rate&&!d.daily.previous&&!d.daily.urgentUnits[0].room);
assert.equal(d.daily.project,'示例甲');assert(!JSON.stringify(restore(daily)).match(/示例甲|单位甲|异常|3-101/));
const meeting=docs.blank('会议纪要');
Object.assign(meeting,{attendees:'乙某',rows:[['施工跟进','示例甲','十天内']],venue:'例会厅'});
const minute=presets.start(restore(meeting,full));
assert.equal(minute.venue,meeting.venue);assert(!minute.attendees);assert.deepEqual(minute.rows,[['','','']]);
const hr=docs.blank('警告通知书');
Object.assign(hr.sheet,{employee:'某乙',employeeId:'111641',detail:'模拟情况',level:'严重',times:'2'});
const file=restore(hr,full);assert(!JSON.stringify(file).match(/某乙|111641|模拟情况|严重/));
file.draft.sheet.employee='旧值';assert.equal(presets.start(file).sheet.employee,'');
assert.throws(()=>restore({...letter,template:'missing'}));
assert.throws(()=>presets.create(letter,'../外部'));
assert.throws(()=>presets.start({format:'unsupported'}));
console.log(names.length+' document types, fresh instances, retained formatting, empty figures, identities and signatures verified.');
