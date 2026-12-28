// Same embedded dictionaries and form queue as the priority suite, without
// running that suite. No WebView, system input or model.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const file=require.resolve('./mac-title-priority.cjs');
const source=fs.readFileSync(file,'utf8'),stop=source.indexOf('\nconst letter=');
assert(stop>0&&source.slice(0,stop).includes('const setup='));
const {mount,setup}=vm.compileFunction(source.slice(0,stop)+'\nreturn {mount,setup}',
 ['require','__dirname'],{filename:file})(require,__dirname);
const letter='工作联系函',notice='对外通知';
const cases=[
 ['docTitle',notice,'关于周末班车调整通','知'],
 ['docTitle',notice,'关于公共工位变更通','知'],
 ['docTitle',notice,'关于停水通','知'],
 ['docTitle',notice,'关于春游活动通','知'],
 ['docTitle',notice,'关于工程整改通',null],
 ['docTitle',notice,'关于消防通','道'],
 ['docTitle',notice,'关于班车调整的通知',null],
 ['docTitle',notice,'关于联系人调整通',null],
 ['subject',letter,'关于地下室现场检查给排','水'],
 ['subject',letter,'关于商铺现场检查给排','水'],
 ['subject',letter,'关于外墙渗漏排','查'],
 ['body',letter,'现场检查电梯维保',''],
 ['body',letter,'现场检查电梯维保记','录'],
 ['body',letter,'请核对电梯维保记录。现场检查电梯维保','记录'],
 ['body',letter,'请联系施工',''],
 ['body',letter,'请协助现场检查给排','水'],
 ['body',letter,'施工现场存在积水。请',/排水|疏通|管网/u],
 ['docBody','公告','排水管积水。请',/绕开|通行安全/u],
 ['body',letter,'关于周末班车调整通',null]
];
let failures=0;
for(const [id,kind,left,expected] of cases){
 try{
  const t=mount(id,180,kind);
  setup.runInContext(t.ctx);
  t.send(left);t.tick();
  const replies=t.hints(),m=replies[0];
  assert.equal(replies.length,expected===null?0:1);
  if(expected instanceof RegExp){
   assert.match(m.suffix,expected);
   assert(m.ranked&&m.alternatives?.length>=2);
  }else if(expected!==null)assert.equal(m.suffix,expected);
  if(expected===''){
   const original=t.ctx.letterCompletion.nativeOptions(t.el,left,180-left.length);
   assert.equal(original.suffix,'');
   assert.deepEqual(m.alternatives,Array.from(original.alternatives));
   assert.notEqual(m.ranked,true);
   t.fire('keydown',{key:'Tab'});t.tick();
  }
  if(expected==='水')assert(!m.alternatives?.some(s=>!s.startsWith('水')));
  assert.equal(t.el.value,left);
  assert.deepEqual(t.edits,['beforeinput','input']);
 }catch(e){failures++;console.error(id,left,e.message)}
}
console.log('mac-title-boundaries:',cases.length-failures,'passed,',failures,'failed');
if(failures)process.exitCode=1;
