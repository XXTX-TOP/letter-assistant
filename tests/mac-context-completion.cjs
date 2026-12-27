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
