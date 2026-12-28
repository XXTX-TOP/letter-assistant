'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:child_process').execFileSync('python3',['-B','-c',[
 'from pathlib import Path',
 'from completion_catalog import embed_completion',
 'parts="phrase-index general-office-lexicon professional-word-candidates original-office-completion completion-policy context-completion inline-completion".split()',
 'print(embed_completion(chr(10).join(Path("src",name+".js").read_text(encoding="utf8") for name in parts),Path(".")))'
].join('\n')],{cwd:require('node:path').resolve(__dirname,'..'),encoding:'utf8',maxBuffer:2*1024*1024});
class Area{}
const env={documentCatalog:require('../src/catalog.js'),projectUI:{},window:{addEventListener(){}},document:{addEventListener(){}},
 HTMLTextAreaElement:Area,letterFormFields:{owns:f=>f instanceof Area}};
vm.runInNewContext(source,env);
function query(value,{kind='工作联系函',title=false,heading='',room=64}={}){
 const active=kind!=='工作联系函',pos=value.length,form={};
 const id=title?(active?'docTitle':'subject'):(active?'docBody':'body');
 env.projectUI={kind,active};
 env.$=name=>!title&&name===(active?'docTitle':'subject')?{value:heading,isConnected:true,form}:null;
 const field=Object.freeze(Object.assign(new Area(),{id,form,value,dataset:{doc:title?'title':'body'},selectionStart:pos,selectionEnd:pos}));
 const prefix=value.slice(value.lastIndexOf('\n')+1);
 const native=env.letterCompletion.nativeContinuation(field,pos,room);
 const offer=native||(prefix&&prefix.length<=120&&(!title||prefix===value)&&env.letterCompletion.nativeOptions(field,prefix,room));
 assert.equal(field.value,value);
 return {primary:offer?.suffix||'',options:Array.from(offer?.alternatives??(offer?[offer.suffix]:[])),source:native?'context':offer?'known':'none'};
}
module.exports=query;
