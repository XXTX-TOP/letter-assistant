'use strict';
const A=require('node:assert/strict'),crypto=require('node:crypto');
const {spawn,execFileSync}=require('node:child_process');
const maxBytes=16384;
const allowedImage=/^sha256:[a-f0-9]{64}$/;
function allowed(value){A.ok(typeof value==='string'&&allowedImage.test(value));return value}
function input(row,seq,value,mode,experiment){
  // Never spread the row. Do not include hidden test identifiers, tags, any
  // reference text other than the visible field, or the number of steps.
  const data={seq,mode,value};
  if(seq===1){
    A.equal(value,row.left);
    A.equal(typeof experiment,'boolean');
    data.field={experiment,surface:row.surface,kind:row.kind,subject:row.surface==='title'?'':row.subject,left:value};
  }
  return data;
}
function keys(o,whitelist){
  A.ok(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>whitelist.includes(k)));
}
function decode(s,seq,mode){
  A.ok(Buffer.byteLength(s,'utf8')<=maxBytes);
  const raw=JSON.parse(s);
  keys(raw,['seq','sent','before','script','enabled','after']);
  A.equal(typeof raw.enabled,'boolean');A.equal(raw.enabled,raw.after);
  A.equal(raw.seq,seq);
  A.ok(typeof raw.script==='string'&&/^[0-9a-f]{64}$/.test(raw.script));
  A.ok(Array.isArray(raw.sent)&&raw.sent.length<=8);
  A.ok(Number.isSafeInteger(raw.before)&&raw.before>=0&&raw.before<=raw.sent.length);
  // Confirmed active modes enqueue after the synchronous apply. An untrusted
  // worker may not hide a late reply by moving it before an intervention.
  if(mode!=='direct')A.equal(raw.before,0);
  const str=x=>typeof x==='string'&&x.length<=128;
  for(const m of raw.sent){
    keys(m,['op','session','seq','start','suffix','alternatives','ranked','previewChoices']);
    A.ok(str(m.session));
    if(m.op==='invalidate'){keys(m,['op','session']);continue}
    A.equal(m.op,'suggest');A.ok(Number.isSafeInteger(m.seq)&&Number.isSafeInteger(m.start)&&str(m.suffix));
    if('alternatives' in m)A.ok(Array.isArray(m.alternatives)&&m.alternatives.length<=6&&m.alternatives.every(str));
    if('ranked' in m)A.ok(typeof m.ranked==='boolean');
    // Display-only examples are never a Tab insertion or an extra menu row.
    if('previewChoices' in m)A.ok(raw.enabled&&m.previewChoices===true&&m.suffix===''&&
      Array.isArray(m.alternatives)&&m.alternatives.length>=2&&m.alternatives.length<=5&&!('ranked' in m));
  }
  return raw;
}
function args({name,image,unit,driver}){
  A.match(name,/^la-review-[a-f0-9]{32}$/);
  for(const source of [unit,driver])A.match(source,/^\/[A-Za-z0-9_./-]+$/);
  return ['run','--name',name,'--rm','-i','--pull=never','--platform=linux/amd64','--network=none',
    '--ipc=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--user=65534:65534',
    '--pids-limit=80','--cpus=1','--memory=768m','--memory-swap=768m','--ulimit','core=0:0',
    '--ulimit','nofile=128:128','--log-driver=none','--workdir=/unit','--env','PATH=/usr/local/bin:/usr/bin:/bin',
    '--mount','type=bind,src='+unit+',dst=/unit,readonly',
    '--mount','type=bind,src='+driver+',dst=/driver,readonly',
    '--entrypoint=/usr/local/bin/node',allowed(image),'/driver/worker.cjs'];
}
// One new container per independent session. The program cannot see the
// evaluator directory, runner workspace, tokens, control files or Docker socket.
const dockerEnv={PATH:'/usr/bin:/bin',HOME:'/nonexistent',LANG:'C',DOCKER_HOST:'unix:///var/run/docker.sock'};
function probe(cfg){
  // No app or test modules in this preflight. Exercise actual entrypoint,
  // non-root uid and the isolated interpreter which embeds the catalogue.
  const name='la-review-'+crypto.randomBytes(16).toString('hex');
  const check=[
    "const A=require('node:assert/strict'),fs=require('node:fs');",
    "A.equal(process.getuid(),65534);A.equal(process.platform,'linux');A.equal(process.arch,'x64');",
    "A.ok(['22','24'].includes(process.versions.node.split('.')[0]));",
    "A.equal(fs.existsSync('/var/run/docker.sock'),false);",
    "A.equal(fs.existsSync('/unit/.git'),false);",
    "A.ok(fs.existsSync('/unit/src/mac-form-fields.js'));",
    "A.deepEqual(fs.readdirSync('/driver').sort(),['field.cjs','toggle.cjs','worker.cjs']);",
    "A.ok(Object.keys(process.env).every(k=>!k.startsWith('GITHUB_')&&!k.startsWith('ACTIONS_')));",
    "const py='import sys,json,re,argparse,hashlib;from pathlib import Path;assert sys.flags.isolated and sys.dont_write_bytecode;assert hashlib.sha256(b\"abc\").hexdigest().startswith(\"ba78\");sys.stdout.buffer.write(sys.stdin.buffer.read())';",
    "const out=require('node:child_process').execFileSync('python3',['-IB','-c',py],{input:'联',encoding:'utf8'});",
    "A.equal(out,'联');process.stdout.write('ready');"
  ].join('');
  const argv=args({...cfg,name}).slice(0,-1).concat(['-e',check]);
  const label=execFileSync('/usr/bin/docker',argv,{env:dockerEnv,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
  A.equal(label,'ready');
}
function open(cfg){
  const name='la-review-'+crypto.randomBytes(16).toString('hex');
  const child=spawn('/usr/bin/docker',args({...cfg,name}),
    {stdio:['pipe','pipe','ignore'],env:dockerEnv});
  let outstanding=null,buffer=Buffer.alloc(0),fault=false,ended=false;
  function fail(){
    fault=true;
    if(outstanding){clearTimeout(outstanding.timer);outstanding.reject(Error('unavailable reply'));outstanding=null}
  }
  const closed=new Promise(resolve=>child.once('close',code=>{ended=true;if(code!==0||outstanding)fail();resolve(code)}));
  child.on('error',fail);child.stdin.on('error',fail);child.stdout.on('error',fail);
  child.stdout.on('data',b=>{
    if(fault)return;
    if(!outstanding||b.length+buffer.length>maxBytes)return fail();
    buffer=Buffer.concat([buffer,b]);
    const end=buffer.indexOf(10);
    if(end<0)return;
    if(end!==buffer.length-1)return fail();
    const cur=outstanding;outstanding=null;clearTimeout(cur.timer);
    const line=buffer.subarray(0,end).toString('utf8');buffer=Buffer.alloc(0);
    cur.resolve(line);
  });
  return {
    async ask(payload){
      if(outstanding||fault||ended)throw Error('unavailable isolated worker');
      const line=await new Promise((resolve,reject)=>{
        outstanding={resolve,reject,timer:setTimeout(fail,20000)};
        child.stdin.write(JSON.stringify(payload)+'\n');
      });
      return decode(line,payload.seq,payload.mode);
    },
    async close(){
      if(!ended)child.stdin.end();
      let t,done;
      try{done=await Promise.race([closed,new Promise(r=>{t=setTimeout(()=>r(-1),4000)})])}
      finally{clearTimeout(t)}
      if(!ended){
        child.kill('SIGKILL');
        try{execFileSync('/usr/bin/docker',['rm','-f',name],{env:dockerEnv,stdio:'ignore',timeout:6000})}catch{}
      }
      if(done!==0||fault||buffer.length)throw Error('isolated worker did not terminate cleanly');
    }
  };
}
function remote(cfg,parse,start=open){
  const evidence={sessions:0,steps:0,readbacks:0,previewHints:0,experiment:cfg.experiment,embedded:null};
  let worker=null;
  async function finish(){
    if(!worker)return;
    const old=worker;worker=null;
    try{await old.close()}catch{evidence.invalid=true;throw Error('worker cleanup failed')}
  }
  function editor(row){
    let seq=0,active;
    return async (value,mode='direct')=>{
      try{
        if(evidence.invalid)throw Error();
        if(!seq){await finish();worker=active=start(cfg);evidence.sessions++}
        else A.equal(active,worker);
        const body=input(row,++seq,value,mode,cfg.experiment);
        const {script,before,sent,enabled,after}=await active.ask(body);
        A.equal(enabled,cfg.experiment);A.equal(after,cfg.experiment);evidence.readbacks+=2;
        evidence.previewHints+=sent.filter(m=>m.previewChoices===true).length;
        if(!evidence.embedded)evidence.embedded=script;
        A.equal(evidence.embedded,script);
        const request={session:'a543edca-61f5-4fc2-940f-ed4ee14b7182',seq,start:value.length,
          value,limit:row.surface==='title'?180:50000};
        evidence.steps++;
        return parse(sent,request,mode,before);
      }catch{evidence.invalid=true;throw Error('invalid isolated reply')}
    };
  }
  return {editor,finish,evidence};
}
module.exports={remote,allowed,decode,input,args,probe};
