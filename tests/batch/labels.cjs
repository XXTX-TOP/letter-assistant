// One offline language check. No editor, workbook, storage or installed fonts.
;(() => {
 'use strict';
 const assert=require('node:assert/strict');
 const fs=require('node:fs'),vm=require('node:vm');
 const profiles=require('../../src/locale/profiles.json');
 const shared=require('../../src/locale/content/supplement.json');
 const env={};
 for(const name of ['document','localStorage','indexedDB','fetch','File','FileReader']){
  Object.defineProperty(env,name,{get(){assert.fail('Unexpected access to '+name)}});
 }
 vm.runInNewContext(fs.readFileSync(require.resolve('../../src/batch/labels.js'),'utf8'),env);
 const label=env.letterBatchLabel;
 assert.equal(label('确认生成 {0} 份',0),'确认生成 0 份');
 const sample='新增 / recordId / 0007 / {序号}-{标题} / {1} / $& / <b>Á</b>';
 const progress='已处理 {0} / {1}　已保存 {2}　失败 {3}';
 const protection='将此记录标为「{0}」并停止自动更新。此标记只在本机生效，不能撤回。确认继续？';
 const summary='共 {0} 个模板，{1} 个已接入批量字段。示范表和 EXAMPLE- 开头的记录均不生成。';
 const sheetReady='已生成填写表。请在「数据」工作表填入记录，每项用独立文本 ID。';
 const tags=['zh-Hans-CN','zh-Hant-HK','zh-Hant-MO','zh-Hant-TW','en-GB','en-US','en-SG','pt-MO'];
 let ui;
 env.letterAppLocale={get:()=>({ui,document:'zh-Hans-CN',region:'CN'})};
 for(ui of [...tags,tags[0]]){
  const col=profiles.columns.indexOf(profiles.locales[ui].ui);
  assert.equal(label('行'),['行','行','列','Row','Linha'][col],ui);
  assert.equal(label('没有匹配记录'),['没有匹配记录','沒有相符的記錄','沒有符合的記錄','No matching records','Sem registos correspondentes'][col],ui);
  for(const id of ['bxHeading','bxBack','bxCreate','bxKeep','bxBlocked','bxFailed']){
   const row=shared['panel.'+id];
   assert.equal(label(row[0]),row[col],ui+' '+id);
  }
  assert.ok(label('「{0}」共 {1} 条。',sample,3).includes(sample));
  assert.ok(label('{0}对应列',sample).includes(sample));
  assert.deepEqual(label(progress,17,21,15,2).match(/\d+/g),['17','21','15','2']);
  assert.deepEqual(label(summary,11,3).match(/\d+/g),col>=3?['3','11']:['11','3']);
  assert.ok(label(summary,11,3).includes('EXAMPLE-'));
  assert.equal(label('查找模板'),['查找模板','尋找範本','搜尋範本','Find template','Procurar modelo'][col],ui);
  const totals=label('常用 {0} 个，地区与双语 {1} 个。支持批量出文 {2} 个。示范表和 EXAMPLE- 开头的记录均不生成。',148,20,168);
  assert.deepEqual(totals.match(/\d+/g),['148','20','168']);
  assert.ok(totals.includes('EXAMPLE-'));
  assert.ok(label(sheetReady).includes('数据'));
  const guard=label(protection,label('人工改动'));
  assert.ok(guard.includes(label('人工改动')));
  assert.match(guard,[/本机.*不能撤回/,/本機.*無法撤銷/,/本機.*無法復原/,/only on this device.*cannot be undone/,/neste dispositivo.*não pode ser anulada/][col]);
  assert.match(label('取回 v{0} Word',12),/v12/);
  assert.match(label('取回 v{0} 文件包',12),/v12/);
  if(col)assert.notEqual(label('取回所选版本文件包'),'取回所选版本文件包');
  assert.match(label('每个文件包只含该版本的 Word、草稿和清单，沿用原号。'),/Word/);
  assert.deepEqual(label('下载 第 {0} 包 · {1} 份 ZIP',2,9).match(/\d+/g),['2','9']);
  for(const raw of ['recordId','docNo','catalog/工作联系函','{序号}-{标题}','{模板}-{文号}-{记录ID}','__proto__','constructor',sample,'未知 {0}']){
   assert.equal(label(raw,123),raw);
  }
 }
 ui='en-US';
 assert.equal(label('可选 {0}','新增'),'Options · 新增');
 assert.equal(label('已保存 v{0}',0),'Saved v0');
 assert.equal(label('确认生成 {0} 份',{toString(){assert.fail('Coerced an object')}}),'Confirm generation ({0})');
 ui='unknown';
 assert.equal(label('已保存 v{0}',5),'已保存 v5');
 console.log('PASS '+tags.length+' UI languages, return to Chinese, host fallback, field names, counts, protection and literal inputs');
})();
