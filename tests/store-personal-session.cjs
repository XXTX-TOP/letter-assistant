'use strict';
// Exercise the Store adapter with LA-05's real controller, transport and
// local synchronization session. No full browser or network is required.
const assert = require('node:assert/strict');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const session = require('../packaging/StorePersonalSession.js');
const root = path.resolve(process.argv[2] || path.join(__dirname,'..'));
const files = ['personal-content','personal-drive','personal-sync'];
for (const name of files) {
  const digest = createHash('sha256').update(fs.readFileSync(path.join(root,'src',name+'.js'))).digest('hex');
  console.log('LA05',name,digest);
}
const drive = require(path.join(root,'src/personal-drive.js'));
const sync = require(path.join(root,'src/personal-sync.js'));
const scope = '1'.repeat(64);
const other = '2'.repeat(64);
const space = 'personal/v1';
const frames = [];
const tick = () => new Promise(resolve=>setImmediate(resolve));
function pause() {
  let resolve;
  const promise = new Promise(done => {resolve=done});
  return {promise,resolve};
}

function fixture({available=true,open}={}) {
  const host = new EventTarget();
  const tasks = new Set(), queue = [], states = [], calls = [], controls = [];
  let ledgerCalls=0, serial=0, live;
  const store = {async all(id){assert.equal(id,scope);return []}};
  const response = {cursor:'ok',reset:true,added:[],removed:[]};
  const channel = {async postMessage(request){
    calls.push(request);
    if (request.space!==space || request.path || request.password) throw Error('unexpected input');
    frames.push(request);
    const scenario = queue[0];
    if (scenario?.op===request.op) {queue.shift();return scenario.reply(request)}
    switch(request.op) {
      case 'status': return {connected:!!live,savedFolder:false};
      case 'connect':
        live = {space,authorized:true,scope,lease:'synthetic-lease-'+(++serial)};
        return live;
      case 'disconnect':case 'forget':
        if (live && (request.scope!==live.scope || request.lease!==live.lease)) return {error:'disconnected'};
        live = null;
        return {connected:false,savedFolder:false};
      case 'list':
        return !live || request.lease!==live.lease ? {error:'disconnected'} : response;
      default: throw Error('unexpected op');
    }
  }};
  const ledgerChannel = {postMessage(){ledgerCalls++;throw Error('unexpected archive access')}};
  host.webkit = {messageHandlers:{vault:ledgerChannel,personalVault:available?channel:undefined}};
  const api = session({host,drive,timeout:50,controllerFor:open || (id => {
    const local = sync.open({scope:id,store,filing:{},templates:{fresh:()=>({})}});
    const control = drive.controller(local, result=>states.push(result.state), {
      schedule:fn=>{tasks.add(fn);return fn},unschedule:fn=>tasks.delete(fn)
    });
    controls.push(control);
    return control;
  })});
  return {
    api,states,calls,tasks,controls,host,
    next(op,reply){queue.push({op,reply});},
    switchAccount(){live=null;host.dispatchEvent(new Event('personalVaultAccountChanged'));},
    finish(){
      assert.equal(ledgerCalls,0);
      assert.equal(tasks.size,0);
      assert.equal(queue.length,0);
      for (const request of calls) {
        assert.equal(request.space,space);
        assert.equal(['password','path','bookmark','account'].some(f=>Object.hasOwn(request,f)),false);
      }
    }
  };
}
async function run() {
  {
    const f=fixture({available:false});
    assert.deepEqual(await f.api.status(),{error:'unavailable'});
    assert.deepEqual(await f.api.connect('resume',scope),{error:'unavailable'});
    await f.api.close();
    assert.equal(f.calls.length,0);
    f.finish();
  }
  {
    const f=fixture(), {api}=f;
    assert.equal(f.calls.length,0);
    assert.deepEqual(await api.status(),{connected:false,savedFolder:false});
    assert.deepEqual(await api.connect('create',scope),{error:'scope'});
    assert.deepEqual(await api.connect('existing','bad'),{error:'scope'});
    assert.equal(f.calls.length,1);
    f.next('connect',()=>({cancelled:true}));
    assert.deepEqual(await api.connect('create'),{cancelled:true});
    assert.deepEqual(await api.connect('existing',scope),{connected:true,scope});
    assert.deepEqual(await api.connect('existing',scope),{error:'unavailable'});
    assert.equal(f.tasks.size,1);
    await f.controls[0].refresh();
    assert.deepEqual(f.states,['local-write']);
    f.next('forget',()=>({cancelled:true}));
    assert.deepEqual(await api.forget(),{cancelled:true});
    await f.controls[0].refresh();
    assert.equal(f.states.length,2);
    const lease = f.calls.at(-1).lease;
    f.controls[0].changed();
    await api.disconnect();
    assert.equal(f.states.at(-1),'disconnected');
    assert.equal(f.calls.at(-1).lease,lease);
    assert.equal(f.tasks.size,0);
    assert.deepEqual(await api.connect('resume',scope),{connected:true,scope});
    await f.controls[1].refresh();
    assert.notEqual(f.calls.at(-1).lease,lease);
    assert.deepEqual(await api.forget(),{connected:false,savedFolder:false});
    await api.close();
    f.finish();
    console.log('LA02 explicit connect, cancel, disconnect, new lease, forget and absent channel OK');
  }
  {
    const f=fixture(), wait=pause();
    await f.api.connect('existing',scope);
    f.next('list',()=>wait.promise);
    const early = f.controls[0].refresh();
    await tick();
    assert.equal(f.calls.at(-1).op,'list');
    f.switchAccount();
    await early;
    assert.deepEqual(f.states,['account']);
    assert.equal(f.tasks.size,0);
    await f.api.connect('existing',scope);
    await f.controls[1].refresh();
    wait.resolve({error:'authority'});
    await tick();
    assert.deepEqual(f.states,['account','local-write']);
    const n=f.calls.length;
    f.controls[0].changed();
    await f.controls[0].refresh();
    assert.equal(f.calls.length,n);
    f.host.dispatchEvent(new Event('pagehide'));
    await tick();
    assert.equal(f.calls.at(-1).op,'disconnect');
    f.switchAccount();
    assert.deepEqual(await f.api.connect('resume',scope),{error:'disconnected'});
    assert.deepEqual(f.states,['account','local-write','disconnected']);
    f.finish();
    console.log('LA02 account change during a pending call and page close reject late replies OK');
  }
  {
    const f=fixture(),wait=pause();
    await f.api.connect('create');
    const first=f.controls[0];
    f.next('disconnect',()=>wait.promise);
    const ack=f.api.disconnect();
    assert.equal(f.tasks.size,0);
    first.changed();
    await first.refresh();
    assert.equal(f.calls.length,2);
    assert.deepEqual(await f.api.connect('existing',scope),{error:'unavailable'});
    // Leave the original reply unresolved until after the explicit retry.
    assert.deepEqual(await ack,{error:'unavailable'});
    assert.deepEqual(await f.api.status(),{error:'unavailable'});
    assert.deepEqual(await f.api.disconnect(),{connected:false,savedFolder:false});
    assert.equal(f.calls[1].lease,f.calls.at(-1).lease);
    wait.resolve({connected:false,savedFolder:false});
    await tick();
    assert.deepEqual(f.states,['disconnected']);
    await f.api.close();
    f.finish();
    console.log('LA02 lost host acknowledgement stops the controller immediately and allows a bound retry OK');
  }
  {
    const f=fixture();
    await f.api.connect('existing',scope);
    f.next('list',()=>({error:'authority',detail:'private'}));
    await f.controls[0].refresh();
    assert.deepEqual(f.states,['authority']);
    f.controls[0].changed();
    await f.api.close();
    f.finish();
    const g=fixture();
    g.next('connect',()=>({scope:other,lease:'synthetic-mismatch',space,authorized:true}));
    assert.deepEqual(await g.api.connect('existing',scope),{error:'scope'});
    assert.equal(g.calls.at(-1).op,'disconnect');
    assert.equal(g.controls.length,0);
    await g.api.close();
    g.finish();
  }
  {
    const f=fixture(),wait=pause();
    f.next('connect',()=>wait.promise);
    const first=f.api.connect('resume',scope);
    assert.deepEqual(await f.api.connect('resume',scope),{error:'unavailable'});
    f.switchAccount();
    wait.resolve({scope,lease:'synthetic-delayed',space,authorized:true});
    assert.deepEqual(await first,{error:'disconnected'});
    assert.equal(f.calls.at(-1).op,'disconnect');
    assert.equal(f.controls.length,0);
    await f.api.close();
    f.finish();
    const g=fixture({open:()=>{throw Error('synthetic unavailable')}});
    assert.deepEqual(await g.api.connect('existing',scope),{error:'unavailable'});
    assert.equal(g.calls.at(-1).op,'disconnect');
    g.finish();
    console.log('LA02 authorization loss, wrong scope, stale connect and failed local open release leases OK');
  }
  {
    const f=fixture(),wait=pause();
    await f.api.connect('existing',scope);
    f.next('status',()=>wait.promise);
    const before=f.api.status();
    assert.deepEqual(await f.api.disconnect(),{connected:false,savedFolder:false});
    await f.api.connect('existing',scope);
    wait.resolve({connected:false,savedFolder:false});
    assert.deepEqual(await before,{error:'disconnected'});
    assert.equal(f.tasks.size,1);
    f.next('status',()=>({connected:false,savedFolder:false}));
    assert.deepEqual(await f.api.status(),{connected:false,savedFolder:false});
    assert.deepEqual(f.states,['disconnected','authority']);
    await f.api.close();
    f.finish();
    console.log('LA02 a pending status check does not delay disconnect or cancel the replacement session');
  }
  if (process.argv[3]) {
    const paths = {op:'connect',space,mode:'existing',path:'/synthetic'};
    const forbidden=[paths,{space,op:'status',password:'synthetic'},
      {space,op:'disconnect',scope},{space:'archive',op:'forget'},
      {space,op:'list',lease:'short',scope},
      {space,op:'connect',mode:'create',scope},{space,op:'forget',lease:'synthetic-lease-1'}];
    const result = spawnSync(process.argv[3], [], {
      input:JSON.stringify({frames,forbidden}),encoding:'utf8',timeout:10000
    });
    assert.equal(result.status,0,result.stderr || result.stdout);
    process.stdout.write(result.stdout);
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
