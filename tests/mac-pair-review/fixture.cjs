'use strict';
const A=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {sha}=require('./bridge.cjs');
const hashes={
  'cases.json':'5eadc9bb2c55e0cba1dca9caa7d22b8b426ec5c936a01fdcb574d402901522cf',
  'protocol.json':'e700385cb315fc6fd5c98576fd665f74dece4819f0f7c8b92fbd772ec0514806',
  'bridge.cjs':'c8911385f8bb61e8293079dfbdfc40f7af36cb671d309f36a39b38d5db36b1e5',
  'measure.cjs':'09d66c63054b7b81e9d3728a409eda332fd0e6ce9969d85fa0d71c60ac034fb4'
};
const load=name=>fs.readFileSync(path.join(__dirname,name));
function verify(){
  for(const [f,id] of Object.entries(hashes))A.equal(sha(load(f)),id);
}
function driver(host){
  // Keep the original fixture and scoring inputs immutable. Adapt only
  // host identity, the host's undo synchronisation, and mode readback.
  let src=load('bridge.cjs').toString();
  A.equal(sha(src),hashes['bridge.cjs']);
  const sub=(old,current)=>{A.equal(src.split(old).length,2);src=src.replace(old,current)};
  sub('d1a6e6002a1e5e4035e3575a978c3cbd91709a8fc532401f2089bbca6410bdb9',host);
  sub('function commit(value){','function commit(value,nativeFocused=true){');
  sub("action:'change',nativeFocused:true","action:'change',nativeFocused");
  sub('commit(initial);break;','commit(initial,false);A.equal(api.cancelHint(session,seq),true);break;');
  sub('script.runInContext(context);',"script.runInContext(context);const read=require('./toggle.cjs')(context,row.experiment);");
  sub('const from=messages.length,request=commit(value)','const enabled=read(),from=messages.length,request=commit(value)');
  sub('return parse(messages.slice(from),request,mode,before);','return {enabled,after:read(),sent:messages.slice(from),before};');
  sub('module.exports={compile,eligible,parse,sha,unique,cleanEnv};','module.exports={compile};');
  const i=src.indexOf('// NativeFormControl.swift'),j=src.indexOf('function editor(script,models,row)');
  A.ok(i>0&&j>i);
  return src.slice(0,i)+src.slice(j);
}
module.exports={driver,verify,hashes,load};
