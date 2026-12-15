// No AppKit, browser, storage or document access. Exercise the injected
// production bridge with two independent JS realms and plain synthetic data.
'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const script = new vm.Script(readFileSync(join(__dirname,'../../packaging/documents/EditorSession.js'),'utf8'));
const block = 192*1024;
async function make(start=true) {
  const fields = {state:{},save:{},fresh:{},open:{}};
  const messages = [], draft = {version:1,subject:'合成稿',body:'',blocks:[]};
  const env = {
    $: key=>fields[key], projectUI:{active:false},pending:0,letterFocus:{composing:false,confirmed(){return !this.composing}},
    letterDocumentID:'synthetic',document:{body:{classList:{contains:()=>false}}},
    webkit:{messageHandlers:{documentSession:{postMessage:async m=>{messages.push(m);return true}}}},
    notify: msg=>assert.fail(msg), getDraft:()=>draft
  };
  env.window=env;
  script.runInNewContext(env);
  const api=env.letterDoc;
  assert.equal(messages[0].op,'ready');
  assert.throws(()=>api.begin('early',0));
  if(start)assert.equal(await api.start(false,'',''),true);
  return {api,env,draft,messages,fields};
}
(async()=>{
  const {api,env,draft,messages,fields}=await make();
  const other=await make();
  const header=JSON.stringify(draft).indexOf('"body":"')+8;
  draft.body='甲'.repeat(block-1-header)+'📄乙\n中文图注';
  const raw=JSON.stringify(draft);
  assert.equal(raw.charCodeAt(block-1),0xd83d);
  api.changed();
  assert.equal(messages.at(-1).generation,1);
  assert.equal(other.api.generation,0);
  assert.throws(()=>api.begin('stale',0));
  assert.throws(()=>api.begin('',1));
  assert.deepEqual(Array.from(api.begin('save',1)),[1,raw.length]);
  assert.throws(()=>api.begin('copy',1));
  assert.throws(()=>api.next('copy'));
  assert.equal(api.end('copy'),false);
  const part=api.next('save');
  assert.equal(part.length,block-1);
  assert.equal(api.end('copy'),false);
  assert.equal(part+api.next('save'),raw);
  assert.equal(api.end('save'),true);
  assert.equal(api.end('save'),false);
  api.begin('mid-edit',1);
  api.next('mid-edit');
  draft.body='后改的正文';api.changed();
  assert.throws(()=>api.next('mid-edit'));
  assert.equal(api.end('mid-edit'),false);
  api.begin('before-ime',2);
  api.next('before-ime');
  env.letterFocus.composing=true;
  assert.equal(api.end('before-ime'),false);
  assert.throws(()=>api.begin('ime',2));
  env.letterFocus.composing=false;
  env.pending=1;assert.throws(()=>api.begin('files',2));
  env.pending=0;api.begin('retry',2);
  assert.deepEqual(JSON.parse(api.next('retry')),draft);
  assert.equal(api.end('retry'),true);
  fields.save.onclick();
  assert.equal(messages.at(-1).op,'save');
  assert.equal(other.api.generation,0);
  assert.equal(other.messages.length,1);
  other.env.projectUI={active:true,get:()=>({format:'project-document/v1',kind:'示例通知',body:'另一篇正文'})};
  other.api.begin('save',0);
  assert.equal(JSON.parse(other.api.next('save')).body,'另一篇正文');
  assert.equal(other.api.end('save'),true);
  const port=other.env.webkit.messageHandlers.documentSession;
  port.postMessage=async m=>{assert.equal(m.op,'openDraftSessions');return ['peer-1','peer-2']};
  assert.deepEqual([...await other.api.otherDraftSessions()],['peer-1','peer-2']);
  for(const malformed of [false,null,{},[null],[''],['bad:kind'],['synthetic'],['x'.repeat(65)]]){
    port.postMessage=async()=>malformed;
    await assert.rejects(other.api.otherDraftSessions(),/无效/);
  }
  port.postMessage=async()=>{throw Error('peer lookup failed')};
  await assert.rejects(other.api.otherDraftSessions(),/lookup failed/);
  console.log('PASS peer identifiers, malformed bridge responses and failure propagation');
  console.log('PASS isolated drafts, concurrent copy refusal, UTF-16 boundary, editing, composition, file import and retry');
  for(const url of ['', 'file:///missing.png','data:image/png;base64,iVBORw0KGgoAAA==']){
    const broken=await make(false);
    let decoded=0,restored=0;
    Object.assign(broken.env,{
      projectDocs:{format:'project-document/v1'},validDraft:d=>d,restore:()=>restored++,
      Image:class {async decode(){decoded++;throw new Error('simulated invalid data')}}
    });
    const source={...draft,blocks:[{pics:[]},{caption:'此图注必须保留',pics:[{url}]}]};
    broken.api.stage(JSON.stringify(source));
    assert.deepEqual(Array.from(await broken.api.start(true,'','')),[2,1]);
    assert.equal(decoded,url.startsWith('data:')?1:0);
    assert.equal(restored,0);
    assert.equal(broken.env.document.body.inert,true);
    assert.throws(()=>broken.api.begin('partial',0));
  }
  console.log('PASS missing photo location, no external read or partial restoration and no overwrite');
})().catch(error=>{ console.error(error); process.exitCode=1; });
