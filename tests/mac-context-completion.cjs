'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const code=fs.readFileSync(path.join(__dirname,'../src/context-completion.js'),'utf8');
const engine=vm.runInNewContext(code+'\nletterContextCompletion;',Object.create(null));
function complete(value,heading='',kind='工作联系函',title=false,room=200){
 return engine.suggest({left:value.slice(-640),heading,kind,title,room,truncated:value.length>640});
}
function first(...args){return complete(...args)?.suffix}
test('a complete observation can lead into an entire suggestion, not just its final character',()=>{
 const r=complete('工程整改存在较大的风险隐患');
 assert.match(r.suffix,/^，建议尽快组织现场复查/);
 assert.ok(r.alternatives.length>1&&r.alternatives[0]===r.suffix);
 assert.equal(first('工程整改存在较大的风险隐患，建议尽快组'),'织现场复查。');
 assert.equal(first('工程整改存在较大的风险隐患，建议尽快组织现场复查。'),undefined);
});
test('same last input, different prior paragraph or current title',()=>{
 const leak=first('楼道窗边雨后渗水。\n请贵单位');
 const lift=first('电梯运行时有异响。\n请贵单位');
 assert.match(leak,/渗|漏|水/);assert.match(lift,/电梯|异响/);assert.notEqual(lift,leak);
 assert.match(first('请','关于电梯检修的函'),/电梯/);
 assert.match(first('请','关于屋面渗水的函'),/渗|漏|水/);
 assert.match(first('此前有电梯异响。\n现发现屋顶渗水，建议','电梯维护'),/渗|漏|水/);
 assert.match(first('请','关于临时停水的通知','对外通知'),/水/);
});
test('prose follows a topic even in a long paragraph, avoids echoing conclusions',()=>{
 assert.match(first('前文，'.repeat(241)+'楼顶积水，请安排'),/排水|积水/);
 assert.match(first('屋面渗水问题尚待处理，请协助'),/漏|渗|水/);
 for(const v of ['本次不涉及消防','消防问题已办结。','户号：请核对','不需要安排电梯检修','复核意见：','预计恢复时间：','工作已完成。','姓名：张某，请']){
  assert.equal(complete(v),null,v);
 }
 assert.equal(complete('请','关于临时停水的通知','通知',false,1),null);
});
test('reuse of actions is confined to this draft and never leaks private strings',()=>{
 const v=complete('现场存在积水，建议');
 assert.ok(v.suffix.length>=6);
 assert.equal(complete('请','', '未知文种'),null);
 const other=first('请','关于电梯运行的函');
 assert.doesNotMatch(other,/积水/);
 const r=complete('联系人：王某，手机12345678901。\n设备渗水，请协助');
 assert.ok(!r||!JSON.stringify(r).match(/王某|12345678901/));
});
test('the same partial term can be completed as a word or as a task',()=>{
 const issue=complete('请派员排查管道渗');
 assert.equal(issue.suffix,'漏原因');
 assert.ok(issue.ranked&&issue.alternatives.includes('漏'));
 assert.equal(first('请派员排查管道渗','','工作联系函',false,1),'漏');
 assert.equal(first('请提交水泵试运'),'行记录');
 assert.equal(first('请您携带原门禁','','通知'),'卡');
 assert.ok(complete('请明确消防联').alternatives.includes('动'));
 assert.equal(first('请协调弱'),'电');
 assert.equal(first('关于施工','','工作联系函',true),undefined);
});
test('local words fit the kind and can continue while a professional term is being typed',()=>{
 for(const [lead,want] of [['关于竣工资料移','交'],['关于更换闸','阀'],['关于开展消防演','练']]){
  const options=complete(lead,'','对外通知',true);
  assert.ok(options.alternatives.includes(want+'的通知'));
  assert.ok(!options.alternatives.some(x=>x.includes('的函')));
 }
 const x=complete('会议室门口地面积水。\n请贵单位');
 assert.ok(x.alternatives.length>=3);
 assert.ok(new Set(x.alternatives.map(t=>t.replace(/。$/u,''))).size>=3);
 for(const text of ['请核对供配电设备。','管道渗水已解决。\n请贵单位','此前已取消排水施工。\n请尽快','本次不涉及门禁系统','手机：消防联','单 位 代 码：消防联']){
  assert.equal(complete(text),null,text);
 }
});
