const assert=require('node:assert/strict');
const hk=require('../../src/hk-correspondence');
const sample=require('./sample.cjs');
const build=require('../../src/hk-correspondence/build.cjs');
const write=hk.writer(require('../../src/docx'),require('../../src/project-docx'));
const checks=[];
function test(label,fn){checks.push([label,fn])}
const rows=(change={})=>hk.model({...sample,...change},true).items;
const field=(k,v)=>rows(v).filter(x=>x.field===k);
for(const scene of Object.keys(hk.options.scene))test(scene,async()=>{
 const d={...sample,scene,postal:scene==='mainland'?'000000':''};
 if(scene==='emailReply')d.recipient='test@example.invalid';
 if(scene==='internal'){d.address='';d.organisation=''}
 assert.equal(hk.model(d,true).kind,hk.id);
 const file=await write(d);
 assert.equal(file.type,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
 assert.equal(new Uint8Array(await file.arrayBuffer())[0],80);
});
test('other packs and versions rejected',()=>{
 for(const standard of [undefined,'legacy',hk.id+'/vertical','CN/9704'])assert.throws(()=>hk.normalize({...sample,standard}));
});
test('no implicit recoding or auto signature',()=>{
 const d=hk.blank();
 assert.deepEqual(hk.model(d).items,[]);
 assert.throws(()=>hk.model(d,true));
 assert.equal(hk.normalize({...d,body:'甲 & <TEST> 🙂'}).body,'甲 & <TEST> 🙂');
});
test('invalid or hidden values',()=>{
 for(const change of [{font:'hostile"'},{date:'2026-02-29'},{body:'\0'},{title:'ab\ncd'},
  {scene:'internal'},{scene:'constructor'},{enclosed:'brief'},{logo:'test'},{signer:''}]){
  assert.throws(()=>rows(change));
 }
});
test('address, envelope and salutation',()=>{
 assert.deepEqual(field('address').map(x=>x.text),['示例省示例市','測試路示例大樓','000000',sample.organisation,sample.position,sample.recipient]);
 assert(hk.envelope(sample).endsWith('例明女士　收啓'));
 assert.equal(field('salute',{salute:'例組長:'})[0].text,'例組長：');
 assert(!rows().some(b=>b.text.includes('收啓')));
});
test('body indentation and numbers',()=>{
 const [a,b,c]=field('body');
 assert.equal(a.indent,2);assert.equal(a.tabs,'');assert(b.text.startsWith('2.\t'));
 assert(b.tabs.includes('w:pos="520"'));assert(c.text.startsWith('3.\t'));
 assert(field('body',{numbering:'off'}).every(x=>x.indent===2&&!x.tabs));
});
test('optional subject and closing',()=>{
 assert.equal(field('title',{title:''}).length,0);
 assert.equal(field('greeting',{greeting:''}).length,0);
 const [t]=field('title',{titleStyle:'underline'});assert(t.underline&&!t.bold&&t.keep);
});
test('signature and filing',()=>{
 assert.equal(field('signer')[0].text,'（例文　代行）');
 assert.equal(field('signer',{signing:'direct'})[0].text,'例文');
 assert(field('officeTitle')[0].keep);
 assert.equal(field('attachments',{enclosed:'brief',attachments:''})[0].text,'連附件');
 assert.deepEqual(rows().slice(-3).map(b=>b.field),['copies','archive','date']);
});
test('dates',()=>{
 assert.equal(field('date')[0].text,'二零二六年十二月二十八日');
 assert.equal(field('date',{date:'2024-02-29',dateStyle:'arabic'})[0].text,'2024年2月29日');
 assert.equal(field('date',{date:'2026-10-10'})[0].text,'二零二六年十月十日');
});
test('joint and email boundaries',()=>{
 assert.throws(()=>rows({scene:'joint',recipient:'',organisation:'',postal:''}));
 const change={scene:'emailReply',postal:'',recipient:'test@example.invalid'};
 assert.deepEqual(rows(change).slice(0,4).map(x=>x.field),['email','recipient','copies','title']);
 assert(!rows(change).some(x=>['reference','address','date','attachments'].includes(x.field)));
 assert.throws(()=>hk.model({...sample,...change},true,{}));
 assert.equal(hk.envelope({...sample,...change}),'');
});
test('offline bundle',()=>{
 const html=build();
 assert(!/<script[^>]+src=|<link |data:font|\/Users\/|%%PRINT_RULES%%|%%FACES%%/.test(html));
 assert(html.includes("default-src 'none'"));
});
(async()=>{
 for(const [name,fn] of checks){await fn();console.log('PASS',name)}
 console.log(checks.length+' checks');
})().catch(e=>{console.error(e);process.exitCode=1});
