// Shared, serializable draft and print model. All dimensions in twips except named font sizes (pt).
function createProjectDocs(publication){
 const node=typeof module!=='undefined'&&module.exports;
 const gov=()=>node?require('./government.js'):governmentFormat;
 const marks=node?require('./marks.js'):textMarks;
 const catalog=node?require('./catalog.js'):documentCatalog;
 const fix=node?require('./rectification.js'):rectification;
 const request=node?require('./request.js'):projectRequest;
 const forms=node?require('./forms.js'):workForms;
 const formPrint=node?require('./forms-layout.js'):buildWorkForm;
 const contract=node?require('./contract.js'):projectContract;
 const contractPrint=node?require('./contract-print.js'):writeContract;
 const daily=node?require('./daily.js'):dailyReport;
 const handover=daily.handover;
 const work=node?require('./maintenance.js'):maintenance;
 const {today,clean,dateOK,one,lines}=node?require('./letter.js'):{today:()=>letterTools.today(),clean:letterTools.clean,dateOK:letterTools.dateOK,one:letterTools.one,lines:letterTools.lines};
 const format='project-document/v1',fontBody='仿宋_GB2312',fontTitle='宋体';
 const standardMargins=[25,20,20,25],officialMargins=[37,26,35,28];
 const meetingWidths=[1392,3407,1348,3453],normalBox=4735,largeBox=8606;
 const taskHeaders=['序号','工作事项','责任主体','完成时限'];
 const schema={
  title:180,to:150,number:68,date:10,issuer:95,dept:80,contact:240,body:50000,closing:300,attachments:3000,
  venue:90,clock:80,host:90,recorder:90,attendees:1400,excused:1000,theme:400,recordCode:30,effective:25,
  tableTitle:100,afterTable:10000,confirmation:900,scope:500,period:250,masthead:100
 };
 const mm=n=>Math.round(n*1440/25.4);
 const choices={standard:[...Object.keys(catalog.standards),'government'],layout:Object.keys(catalog.layouts),box:['normal','large','none'],pageStyle:['none','total','dash','single'],
  family:[fontBody,fontTitle],grid:['tasks','handover','action','approval','custom']};
 const ranges={size:[10.5,18],leading:[14,42],indent:[0,4],top:[16,45],bottom:[16,45],left:[16,42],right:[16,42]};
 const grids={tasks:taskHeaders,handover:['序号','移交内容','数量 / 单位','备注'],action:['序号','事项 / 部位','处理意见','跟进人'],approval:['序号','审批环节','意见','签字与日期']};
 const isMeeting=d=>['minutes','brief'].includes(d.layout);
 function check(ok,message){if(!ok)throw Error(message)}
 function config(name){
  const c=catalog.items.get(name);check(c&&!c.privateLetter,'请选择通用文书类型。');return c;
 }
 // Keep the plan and the report as ordinary editable title/body data. A
 // non-round-tripping import stays in full-text mode, without lost lines.
 const team=(()=>{
  const plan='人员分工',report='工作日报',is=k=>k===plan||k===report;
  const labels={plan:'计划任务',done:'实际完成',pending:'未测或未完点位',impact:'异常及影响',evidence:'照片或记录编号',next:'下一步及预计时间'};
  const keys=Object.keys(labels);
  const row=()=>({name:'',...Object.fromEntries(keys.map(k=>[k,'']))});
  const initial=(kind,n=1)=>({rows:Array.from({length:n},row),when:'17:40',summary:kind===plan?
   '各人报实际完成、未测或未完点位、照片及下一步时间。影响交付或安全的事项当场报，不等汇总。':''});
  function compose(kind,q){
   const lines=[];
   q.rows.forEach((r,i)=>{
    const tag=(i+1)+'. '+(r.name.trim()||'____');
    if(kind===plan)lines.push(tag+'：'+(r.plan.trim()||'________'));
    else{
     lines.push(tag);
     for(const k of keys)lines.push(labels[k]+'：'+(r[k].trim()||'________'));
    }
   });
   lines.push((q.when||'____:____')+'汇总：'+(q.summary.trim()||'________'));
   return lines.join('\n');
  }
  function read(kind,s){
   if(!is(kind))return;
   const a=s.split('\n'),tail=/^((?:[01]\d|2[0-3]):[0-5]\d|____:____)汇总：(.+)$/.exec(a.pop());
   if(!tail||!a.length)return;
   const unmask=s=>/^_{4,}$/.test(s)?'':s;
   const out={rows:[],when:tail[1].includes('_')?'':tail[1],summary:unmask(tail[2])};
   for(let i=0;i<a.length;){
    const m=(kind===plan?/^(\d+)\. ([^：]+)：(.+)$/:/^(\d+)\. (.+)$/).exec(a[i++]);
    if(!m||+m[1]!==out.rows.length+1||out.rows.length>=80)return;
    const v=row();v.name=unmask(m[2]);
    if(kind===plan)v.plan=unmask(m[3]);
    else for(const k of keys){
     const prefix=labels[k]+'：';
     if(!a[i]?.startsWith(prefix))return;
     v[k]=unmask(a[i++].slice(prefix.length));
    }
    out.rows.push(v);
   }
   return compose(kind,out)===s?out:undefined;
  }
  function fromPlan(d){
   const tasks=read(plan,d.body);
   check(d.kind===plan&&tasks,'请先按人员逐项填写，或在全文模式核对编号、姓名和汇总行。');
   const next=blank(report),q=initial(report,0);
   q.when=tasks.when;q.rows=tasks.rows.map(v=>({...row(),name:v.name,plan:v.plan}));
   next.title=d.title.endsWith(plan)?d.title.slice(0,-plan.length)+report:d.title+' · '+report;
   next.body=compose(report,q);next.embed=d.embed;next.pageStyle=d.pageStyle;
   if(d.standard==='custom')for(const key of ['standard','size','leading','indent','family','left','right','top','bottom'])next[key]=d[key];
   if(d.typography)next.typography=d.typography;
   return normalize(next);
  }
  return {plan,report,is,labels,keys,row,initial,compose,read,fromPlan};
 })();
 const meetingNotice=(()=>{
  const kind='会议通知',heads=['一、会议基本信息','二、会议议程','三、会议要求'];
  const defaults=()=>({
   intro:'为统筹推进各项工作，明确本月工作重点，现将月度会议有关事项通知如下：',
   when:'',early:'10',venue:'',attendees:'',
   agenda:['通报各项目经营情况，说明上月预算执行情况、存在的问题及改进措施。',
    '传达近期经营目标、工作部署和相关要求，明确本月工作重点。',
    '排查各项目安全隐患，部署后续安全管控工作。',
    '解读近期行业新规及公司相关政策，明确落实时间节点和责任分工。',
    '讨论各项目其他需要重点跟进的事项。'],
   rules:['请围绕会议议程，提前梳理相关工作，做好发言准备。',
    '请遵守会议纪律，将手机调至静音或振动状态，不随意离场，不闲聊。',
    '因特殊情况无法参会的，请提前向会议组织部门请假。请勿无故缺席、迟到、早退。']
  });
  const mask='____月____日（星期____）____时____分';
  const numbered=(s,i)=>(i+1)+'. '+(s.trim()||'________');
  function sections(q){
   const sign=q.early&&q.early!=='0'?'请提前'+q.early+'分钟到场签到':'';
   const when=(q.when.trim()||mask)+(sign?(!q.when.trim()||q.when.length>20?'\n签到安排：'+sign+'。':'（'+sign+'）'):'');
   const header=[q.intro.trim(),heads[0],'会议时间：'+when,'会议地点：'+(q.venue.trim()||'________________________'),
    '参会人员：'+(q.attendees.trim()||'___________________________________'),heads[1]].filter(Boolean).join('\n');
   return [header,...q.agenda.map(numbered),heads[2],...q.rules.map(numbered)];
  }
  const compose=q=>sections(q).join('\n');
  // A single active row can change repeatedly without renumbering either
  // list. Derive both boundaries from the same sections as the full writer.
  function rowWriter(q,key,i){
   const values=sections(q),at=(key==='agenda'?1:q.agenda.length+2)+i;
   const before=values.slice(0,at).join('\n')+'\n';
   const after=at+1===values.length?'':'\n'+values.slice(at+1).join('\n');
   return {content:values.join('\n'),replace:s=>before+numbered(s,i)+after};
  }
  // Use the full text as the saved document. Only offer structured editing
  // when the entire body can be represented, including every numbered line.
  function read(s){
   const a=lines(s).map(v=>v.replace(/^#{1,3}\s+/,'')),[b,c,d]=heads.map(h=>a.indexOf(h));
   if(b<0||c<=b||d<=c||d===a.length-1||c===d-1)return;
   const base=a.slice(b+1,c).map(v=>v.replace(/^[-•]\s*/,''));
   if(base.length===4&&/^(?:签到安排[：:])?请(?:参会人员)?提前(?:\d{1,3}|____)分钟到场签到。?$/.test(base[1])){
    base[0]+='（'+base.splice(1,1)[0].replace(/^签到安排[：:]/,'').replace(/。$/,'')+'）';
   }
   if(base.length!==3||!['会议时间','会议地点','参会人员'].every((v,i)=>new RegExp('^'+v+'[：:]').test(base[i])))return;
   const parse=v=>v.slice(5).trim().replace(/^_{4,}$/,'');
   const q={intro:a.slice(0,b).join('\n'),when:parse(base[0]),venue:parse(base[1]),attendees:parse(base[2]),early:''};
   q.when=q.when.replace(/[（(]请(?:参会人员)?提前(\d{1,3}|____)分钟到场签到[）)]$/,(_,n)=>{q.early=n;return ''}).trim();
   if(q.when===mask)q.when='';
   const items=rows=>rows.map((v,i)=>{
    if(/^[-•]\s+/.test(v))return v.replace(/^[-•]\s+/,'');
    const m=/^(\d{1,3})[、．.）)](?!\d)\s*(.+)$/.exec(v);
    return m&&Number(m[1])===i+1?m[2].replace(/^_{8}$/,''):null;
   });
   q.agenda=items(a.slice(c+1,d));q.rules=items(a.slice(d+1));
   if(q.agenda.includes(null)||q.rules.includes(null))return;
   return q;
  }
  return {kind,defaults,compose,read,rowWriter};
 })();
 // Publication copies and the regular downward red-header form share one issue
 // number. This component neither allocates serials nor infers publication rights.
 const dispatch=(()=>{
  const kind='印发通知',gap='　　';
  const defaults=()=>({prefix:'',year:'',serial:'',note:false});
  // An occurrence owns its caption. Reusing an original never links captions.
  const photoLimit=12,photoBytes=10*1024*1024,captionLimit=240;
  const xmlText=s=>typeof s==='string'&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u.test(s);
  const captionOK=s=>xmlText(s)&&s.length<=captionLimit&&!/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(s);
  const validSlot=b=>b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===4&&
   b.kind==='photo'&&typeof b.id==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(b.id)&&
   captionOK(b.caption)&&
   Array.isArray(b.pics)&&b.pics.length===1;
  // Peer originals are frozen and shared across successive caption edits.
  // Reuse the validated picture without scanning megabytes on each keystroke.
  // Minimal synchronous envelope check for draft preparation, including
  // standalone JS. Decode pixels separately at I/O boundaries, never on typing.
  function checkOriginal(p){
   const invalid=()=>{throw Error('附图尺寸与原图不符，或图片不完整，请核对原稿。')};
   const data=node?Buffer.from(p.url.slice(p.url.indexOf(',')+1),'base64'):from64(p.url);
   const v=new DataView(data.buffer,data.byteOffset,data.byteLength),end=data.length;
   const u16=i=>v.getUint16(i),u32=i=>v.getUint32(i);
   let w=0,h=0;
   if(p.url.startsWith('data:image/png;')){
    if(end<57||u32(0)!==0x89504e47||u32(4)!==0x0d0a1a0a||u32(8)!==13||u32(12)!==0x49484452)invalid();
    w=u32(16);h=u32(20);
    let content=false,complete=false;
    for(let pos=33;pos+12<=end;){
     const n=u32(pos),type=u32(pos+4);
     if(n>end-pos-12||type===0x49484452||type===0x6163544c)invalid();
     if(type===0x49444154&&n)content=true;
     pos+=n+12;
     if(type===0x49454e44){complete=!n&&pos===end&&u32(pos-4)===0xae426082;break}
    }
    if(!content||!complete)invalid();
   }else{
    if(end<16||u16(0)!==0xffd8||u16(end-2)!==0xffd9)invalid();
    let scan=false,rotate=false,orientation=false;
    for(let pos=2;pos+4<=end;){
     if(data[pos]!==255)invalid();
     while(data[pos]===255)pos++;
     if(pos+3>end)invalid();
     const tag=data[pos++],n=u16(pos),next=pos+n;
     if(n<2||next>end-2)invalid();
     if(tag>=0xc0&&tag<=0xc2){
      if(n<8||w)invalid();
      h=u16(pos+3);w=u16(pos+5);
     }else if(tag===0xe1&&n>=16&&u32(pos+2)===0x45786966&&u16(pos+6)===0){
      const start=pos+8,little=u16(start)===0x4949;
      const short=i=>v.getUint16(i,little),long=i=>v.getUint32(i,little);
      if((!little&&u16(start)!==0x4d4d)||short(start+2)!==42)invalid();
      const dir=start+long(start+4);
      if(dir<start+8||dir+2>next||dir+2+short(dir)*12>next)invalid();
      for(let j=dir+2;j<dir+2+short(dir)*12;j+=12){
       if(short(j)!==274)continue;
       const value=short(j+8);
       if(orientation||short(j+2)!==3||long(j+4)!==1||value<1||value>8)invalid();
       orientation=true;rotate=value>=5;
      }
     }else if(tag===0xda){scan=n>=6&&next<end-2;break}
     pos=next;
    }
    if(!scan)invalid();
    if(rotate)[w,h]=[h,w];
   }
   if(w!==p.w||h!==p.h)invalid();
  }
  const decoded=new WeakSet();
  async function verifyImages(d,create=()=>new Image(),active=()=>true){
   if(d.kind!==kind||!d.blocks?.length)return;
   const verified=new Set();
   for(const b of photos(d.blocks)){
    if(!active())return;
    const p=b.pics[0];
    if(decoded.has(p)||verified.has(p.url))continue;
    const image=create();image.src=p.url;
    try{await image.decode()}catch(_){throw Error('附图无法完整解码，已保留原稿。')}
    if(image.naturalWidth!==p.w||image.naturalHeight!==p.h)throw Error('附图尺寸与原图不符，已保留原稿。');
    verified.add(p.url);decoded.add(p);
   }
  }
  const frozenPhotos=new WeakMap(),inspected=new WeakSet();
  function original(pic){
   if(!pic||typeof pic!=='object'||!Object.isFrozen(pic))return forms.picture(pic);
   if(!frozenPhotos.has(pic))frozenPhotos.set(pic,forms.picture(pic));
   return frozenPhotos.get(pic);
  }
  function photos(list,refs=false){
   if(!Array.isArray(list)||list.length>photoLimit)throw Error('印发通知最多附 12 张照片。');
   const ids=new Set();
   let left=photoBytes;
   return list.map((b,i)=>{
    if(!validSlot(b)||ids.has(b.id))throw Error('附图 '+(i+1)+' 的标识或图注有误，请核对原稿。');
    ids.add(b.id);
    const p=refs?b.pics[0]:original(b.pics[0]);
    if(!p||!Number.isInteger(p.w)||!Number.isInteger(p.h)||p.w<1||p.h<1||Math.max(p.w,p.h)>12000||p.w*p.h>24000000)
     throw Error('附图尺寸有误，单张不超过 2400 万像素，长边不超过 12000 像素。');
    const size=refs?p.size:(p.url.length-p.url.indexOf(',')-1)*.75-(p.url.endsWith('==')?2:p.url.endsWith('=')?1:0);
    if(!Number.isInteger(size)||size<1||size>8388608||(left-=size)<0)
     throw Error('请使用单张不超过 8 MB、合计不超过 10 MB 的 JPG 或 PNG 附图。');
    if(!refs&&!inspected.has(p)){checkOriginal(p);inspected.add(p)}
    return {kind:'photo',id:b.id,caption:b.caption,pics:[p]};
   });
  }
  let photoSequence=0;
  function appendPhotos(list,added){
   const id=()=> 'fig-'+Date.now().toString(36)+'-'+(++photoSequence).toString(36);
   return photos([...list,...added.map(p=>({kind:'photo',id:id(),caption:'',pics:[p]}))]);
  }
  const blank=()=>({dispatch:defaults(),standard:'official',layout:'plain',issuer:'',dept:'',recordCode:'',
   effective:'',branding:false,weekday:false,pageStyle:'dash',embed:false,size:16,leading:29,
   top:37,bottom:35,left:28,right:26});
  const digits=s=>s.trim().replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248));
  const prefixOK=s=>/^[\u3400-\u9fffA-Za-z0-9·]{1,36}$/.test(s);
  const cleanSerial=s=>digits(s).replace(/^0+(?=\d)/,'');
  // Text controls in Word can be temporarily empty while editing.
  // Null means invalid (no write); an empty string restores the placeholder.
  function issuePart(key,raw){
   const s=raw.trim();
   if(!s)return '';
   if(key==='prefix')return prefixOK(s)?s:null;
   const n=digits(s);
   if(key==='year')return /^[1-9]\d{3}$/.test(n)?n:null;
   if(key==='serial'&&/^\d{1,20}$/.test(n)&&/[1-9]/.test(n))return cleanSerial(n);
   return null;
  }
  // The draft retains a blank year for date-following mode. Never convert
  // the serial to a JS number or pad it when importing an old printed copy.
  function number(q,day){
   const year=issuePart('year',q.year.trim()||(day||'').slice(0,4));
   const serial=issuePart('serial',q.serial),prefix=issuePart('prefix',q.prefix);
   if(!prefix||!serial||!year)return '';
   return prefix+'〔'+year+'〕'+serial+'号';
  }
  function parseNumber(raw){
   if(typeof raw!=='string'||raw.length>96||/[\n\r\u2028\u2029]/.test(raw))return null;
   const s=digits(raw).replace(/^(?:文号|发文字号)[：:]\s*/,'').replace(/[ \t　]+/g,'');
   const m=/^([\u3400-\u9fffA-Za-z0-9·]{1,36})([〔【\[（(])([1-9]\d{3})([〕】\]）)])第?(\d{1,20})号$/.exec(s);
   if(!m||'〔【[（('.indexOf(m[2])!=='〕】]）)'.indexOf(m[4]))return null;
   const q={prefix:m[1],year:m[3],serial:cleanSerial(m[5])};
   return number(q,'')?q:null;
  }
  function normalize(d,strict){
   if(d.blocks!==undefined){
    d.blocks=photos(d.blocks);
    if(!d.blocks.length)delete d.blocks;
   }
   const q=d.dispatch;
   if(!q||typeof q!=='object'||Array.isArray(q)||typeof q.note!=='boolean'||
    Object.keys(q).some(k=>!Object.prototype.hasOwnProperty.call(defaults(),k))||
    Object.entries({prefix:36,year:4,serial:20}).some(([k,len])=>
     !xmlText(q[k])||q[k].length>len||/[\u0000-\u001f\u0085\u2028\u2029\ufffe\uffff]/.test(q[k])))
    throw Error('印发通知的发文字号或附注格式有误。');
   if(!['plain','red'].includes(d.layout)||d.standard!=='official')throw Error('印发通知请选择公开稿或红头印发稿。');
   d.dispatch={...q};
   if(d.number){
    const parsed=parseNumber(d.number);
    if(!parsed)throw Error('请核对发文字号，如示办〔2026〕12号。');
    if(q.prefix||q.year||q.serial){
     if(number(q,d.date)!==number(parsed,''))throw Error('整行文号与分项填写的文号不一致。');
    }else Object.assign(d.dispatch,parsed);
    d.number=''; // Single source of truth after import.
   }
   if(!strict)return;
   // Normalise only finished drafts. Partial edits must remain editable.
   const serial=issuePart('serial',d.dispatch.serial);
   if(serial)d.dispatch.serial=serial;
   d.dispatch.year=digits(d.dispatch.year);
   d.dispatch.prefix=d.dispatch.prefix.trim();
   const issue=number(d.dispatch,d.date);
   if(!issuePart('prefix',d.dispatch.prefix))throw Error('请填写主办机关代字，如示办。');
   if(!issuePart('year',d.dispatch.year.trim()||d.date.slice(0,4)))throw Error('请核对发文年份，留空时使用成文日期的年份。');
   if(!issue)throw Error('请填写正整数发文序号，不需要加“第”或“号”。');
   if(Array.from(issue).length>28)throw Error('发文字号过长，请核对机关代字与序号，确保文号独占一行。');
   if(fullTitle(d).length>schema.title)throw Error('组合后的标题过长，请精简文件名或直接填写完整通知标题。');
   if(!d.showDate||!d.date)throw Error('请填写并显示成文日期。');
   if(!d.to.replace(/[：:\s]/g,''))throw Error('请填写主送机关。');
   if(d.dept.trim()&&d.dept.trim()===d.issuer.trim())throw Error('联合发文机关与主办机关相同，单独发文请将联合机关留空。');
   if(d.title.trim().endsWith('通知'))checkAuthors(d);
  }
  const agencies=d=>[d.issuer.trim(),d.dept.trim()].filter(Boolean);
  const institution=s=>/^[\u3400-\u9fffA-Za-z0-9·（）()]+(?:局|厅|部|办|委|处|室|院|署|中心|政府|委员会|公司|管理所|集团|协会|学校)$/.test(s);
  // Verify the entire issuer prefix. Never infer a signature from line length
  // or accept just a prefix of the second name (e.g. 乙局 vs 乙局办公室).
  function byline(title){
   const t=title.trim(),at=t.indexOf('关于');
   return at>0&&t.endsWith('通知')?t.slice(0,at).trim():'';
  }
  function pairMatches(prefix,a,b){
   if(!a||!b||!prefix.startsWith(a)||!prefix.endsWith(b)||prefix.length<a.length+b.length)return false;
   const join=prefix.slice(a.length,-b.length);
   return join?(/^\s+$|^\s*[、和与及]\s*$/.test(join)):institution(a)&&institution(b);
  }
  function checkAuthors(d){
   const prefix=byline(d.title),[a,b]=agencies(d);
   if(!prefix||!a||(!b?prefix===a:pairMatches(prefix,a,b)))return;
   if(institution(prefix)||/[、\s]/.test(prefix)||prefix.startsWith(a)||prefix.endsWith(a))
    throw Error('通知标题中的发文机关与落款不一致，请核对机关全称和顺序。原文已保留。');
  }
  function fullTitle(d){
   const title=d.title.trim();
   if(!title||title==='{{完整标题}}'||/通知$/.test(title))return title;
   const file=title.startsWith('《')&&title.endsWith('》')?title:'《'+title+'》';
   return agencies(d).join(gap)+'关于印发'+file+'的通知';
  }
  // Supply editable tokens to Word and to the reusable import template.
  // A generated placeholder must never become an approval or a saved ledger number.
  const controls=q=>[q.prefix||'{{机关代字}}','〔',issuePart('year',q.year)||'{{年份}}','〕',issuePart('serial',q.serial)||'{{发文序号}}','号'].join('');
  const issueTemplate=controls(defaults());
  function fillable(source,model){
   const d={...source},q=d.dispatch;
   d.title||='{{完整标题}}';
   d.to||='{{主送机关}}';d.body||='{{正文}}';d.issuer||='{{发文机关}}';
   d.number=controls(q);
   const m=model(d);
   if(m.gov){m.gov.names={};m.gov.fields={}}
   const sign=m.items.find(i=>i.role==='signature');
   sign.text=agencies(d).join(gap)+'\n{{成文日期}}';
   return m;
  }
  function parse(raw,d,marker=''){
   d={...d}; // A refused conversion must leave the caller's original intact.
   const rows=raw.split(/\r\n?|\n/).map(s=>s.trim()).filter(Boolean);
   const ids=rows.map((s,i)=>parseNumber(s)?i:-1).filter(i=>i>=0);
   if(ids.length!==1)throw Error('请将一条完整发文字号单独放在一行。');
   const at=ids[0],red=at===0||at===1&&!rows[0].endsWith('通知')&&!/[：:]$/.test(rows[at+1]);
   const rest=rows.slice(at+1);
   const main=rest.findIndex(s=>/[：:]$/.test(s));
   if(main<0)throw Error('请将主送机关单列，并以冒号结尾。');
   const head=red?rest.splice(0,main):rows.slice(0,at);
   if(!red&&main!==0||!head.length)throw Error('请核对通知标题、发文字号与主送机关的顺序。');
   d.title=head.join('').replace(/^#\s+/,'');
   if(!d.title.endsWith('通知'))throw Error('请核对标题，完整标题应以“通知”结尾。');
   d.layout=red?'red':'plain';
   if(red&&at===1)d.masthead=rows[0];
   d.dispatch={...parseNumber(rows[at]),note:/^[（(]此件公开发布[）)]$/.test(rest.at(-1))};
   if(d.dispatch.note)rest.pop();
   d.to=rest.shift().replace(/[：:]+$/,'');
   const stamp=/^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日$/.exec(rest.at(-1));
   if(!stamp||rest.length<3)throw Error('请核对正文、署名和成文日期，分别单列。');
   rest.pop();
   d.date=stamp[1]+'-'+stamp[2].padStart(2,'0')+'-'+stamp[3].padStart(2,'0');
   const prefix=byline(d.title),last=rest.pop(),previous=rest.at(-1);
   const sign=last.split(/(?:　+| {2,}|\t+)/);
   if(sign.length===1){
    if(pairMatches(prefix,previous,last))sign.unshift(rest.pop());
    else if(!prefix&&institution(previous)&&institution(last))
     throw Error('日期前有两行可能是署名，无法从标题核实。请保留原文并核对正文与两家机关的分界。');
    else if(prefix===last){
     const pair=last.split(/[、 ]/);
     if(pair.length===2&&pair.every(institution))sign.splice(0,1,...pair);
    }
   }
   if(sign.length>2||!rest.length)throw Error('请核对正文与署名。');
   [d.issuer,d.dept='']=sign;
   checkAuthors(d);
   // Keep the link between both agencies and a generated title on reimport.
   // Never overwrite a manually edited title or an explicitly chosen year.
   if(marker.endsWith('AutoYear')&&stamp[1]===d.dispatch.year)d.dispatch.year='';
   const before=agencies(d).join(gap)+'关于印发《';
   if(marker.startsWith('LA_dispatchGenerated')&&d.title.startsWith(before)&&d.title.endsWith('》的通知')){
    const name=d.title.slice(before.length,-4);
    if(name&&fullTitle({...d,title:name})===d.title)d.title=name;
   }
   d.body=rest.join('\n');
   return d;
  }
  return {kind,blank,xmlText,captionOK,photos,verifyImages,appendPhotos,photoLimit,photoBytes,captionLimit,number,issuePart,issueTemplate,parseNumber,normalize,fullTitle,parse,fillable,gap};
 })();
 const noticeEnding=kind=>kind==='公告'?'的公告':kind==='对外通知'?'的通知':'';
 function completeTitle(kind,value){
  const end=noticeEnding(kind),raw=one(value);
  if(!end||!raw)return raw;
  const t=raw.replace(/[：:。]\s*$/,'').trim();
  const core=(t.startsWith('关于')?t.slice(2):t).trim();
  const topic=(core.endsWith(end)?core.slice(0,-end.length):core).trim();
  return topic?'关于'+topic+end:'';
 }
 // Stationery belongs to this draft. Brand-specific art never becomes a process-wide default.
 const noticeKinds=new Set(['通知','对外通知','公告','通告','温馨提示','会议通知','告知书',fix.kind,...forms.resident.kinds]);
 const noticeBrand=kind=>noticeKinds.has(kind);
 const logoDefaults=()=>({left:'north',right:'key'});
 const checkedLogos=new WeakMap();
 function validateLogos(q){
  const valid=(ok)=>check(ok,'页眉标识无效，请重新选择图片。');
  valid(q&&Object.keys(q).length===2);
  for(const logo of [q.left,q.right]){
   if(['none','north','key'].includes(logo))continue;
   valid(logo&&typeof logo==='object'&&Object.keys(logo).length===3);
   const {w,h,url}=logo,last=checkedLogos.get(logo);
   if(last&&last.url===url&&last.w===w&&last.h===h)continue;
   valid([w,h].every(n=>Number.isInteger(n)&&n>0&&n<=1600)&&typeof url==='string'&&url.length<=245782&&
    /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(url)&&url.length%4===2);
   const b64=url.slice(22);
   const buf=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(b64):Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
   const view=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
   const n=i=>view.getUint32(i);
   valid(buf.length>=57&&buf.length<=184320&&n(8)===13&&n(12)===0x49484452&&n(16)===w&&n(20)===h);
   let data=false,finished=false;
   for(let i=33;i+12<=buf.length;){
    const size=n(i),tag=n(i+4);
    i+=size+12;
    valid(i<=buf.length&&tag!==0x49484452&&tag!==0x6163544c);
    if(tag===0x49444154&&size)data=true;
    if(tag===0x49454e44){finished=size===0&&i===buf.length;break}
   }
   valid(data&&finished);checkedLogos.set(logo,{url,w,h});
  }
 }
 function stationery(d,m){
  if(m.gov||!noticeBrand(d.kind)||!d.branding||m.header||m.record)return m;
  const logos=d.noticeLogos||logoDefaults(),marks=[];
  const height=Math.min(29,m.geo.t/20-19);
  const mid=Math.min(39,m.geo.t/20-height/2-6);
  for(const side of ['left','right']){
   const value=logos[side];
   if(value==='none')continue;
   const source=typeof value==='string'?value:'custom';
   const ratio=source==='north'?836/194:source==='key'?1:value.w/value.h;
   const w=Math.min(source==='north'?100:116,height*ratio),h=w/ratio;
   marks.push({side,source,w,h,y:mid-h/2,...(source==='custom'?{url:value.url}:{})});
  }
  if(marks.length)m.header={notice:true,branding:true,marks};
  return m;
 }
 function blank(kind){
  const c=config(kind),record=c.layout==='minutes',brief=c.layout==='brief',publicView=c.publicNotice;
  const grid=/移交|签收|交接|档案/.test(kind)?'handover':/审批|呈批/.test(kind)?'approval':c.layout==='table'?'action':'tasks';
  return {format,kind,standard:'company',layout:c.layout,
   ...Object.fromEntries(Object.keys(schema).map(k=>[k,''])),
   date:today(),showDate:true,weekday:true,venue:record?'物业办公室':'',recordCode:'JL-XZ-06B',effective:'23-05-26',
   issuer:record||brief||publicView||c.group==='法律及合同'?'':'深圳市北方物业管理有限公司',dept:record||brief||publicView||c.group==='法律及合同'?'':'湖南分公司',
   box:record?'normal':'none',branding:true,grid,tableTitle:record?'重点工作完成节点':'',rows:[],headers:taskHeaders.slice(1),
   pageStyle:record||publicView?'none':'total',embed:true,family:fontBody,size:record?12:14,leading:record?16:26,indent:record?0:2,
   top:25,right:20,bottom:20,left:25,
   ...(team.is(kind)?{issuer:'',dept:'',date:'',showDate:false,indent:0,size:kind===team.plan?13:12,leading:kind===team.plan?21:17,left:20,right:20,top:19,bottom:19,title:'____月____日｜________'+kind,body:team.compose(kind,team.initial(kind))}:{}),
   ...(kind===dispatch.kind?dispatch.blank():{}),
   ...(kind===meetingNotice.kind?{to:'各位参会人员',showDate:false,body:meetingNotice.compose(meetingNotice.defaults())}:{}),
   ...(noticeBrand(kind)?{noticeLogos:logoDefaults()}:{}),
   ...(kind===fix.kind?{rect:fix.blank(),title:fix.titles[0],to:'业主/房屋使用人',issuer:'',dept:'',closing:c.ends,size:12,leading:20,top:20,left:20}:{}),
   ...(kind===request.kind?{request:request.blank(),to:'分公司领导',closing:c.ends,pageStyle:'none',size:12,leading:22.5}:{}),
   ...(forms.records.has(kind)?{sheet:forms.blank(kind),title:kind,date:'',showDate:false,issuer:'',dept:'',recordCode:forms.records.get(kind).code,effective:'',family:forms.records.get(kind).id?fontTitle:fontBody,pageStyle:'none'}:{}),
   ...(kind===contract.kind?{contract:contract.blank(),date:'',showDate:false,issuer:'',dept:'',family:fontTitle,pageStyle:'total'}:{}),
   ...(kind===handover.group.kind?{handover:handover.group.initial(today()),date:'',showDate:false,issuer:'',dept:'',pageStyle:'single',branding:false,embed:false,
    family:fontTitle,size:12,leading:17.5,indent:0,top:16,bottom:16,left:16.5,right:16.5,recordCode:'',effective:''}:{}),
   ...(kind===handover.kind?{handover:handover.fresh(today()),date:'',showDate:false,issuer:'',dept:'',pageStyle:'none',branding:false,
    family:fontTitle,size:11.5,leading:17.5,top:22,bottom:22,left:25,right:25,recordCode:'',effective:''}:{}),
   ...(kind===daily.kind?{daily:daily.blank(),date:'',showDate:false,issuer:'',dept:'',pageStyle:'none',branding:false,size:13,leading:24,top:22,bottom:19,left:22,right:22}:{}),
   ...(kind===work.kind?{job:work.blank(),title:kind,issuer:'',dept:'',pageStyle:'none',showDate:false,family:fontTitle,size:12,leading:23.5,left:32,right:32,top:25.5,bottom:25.5}:{})};
 }
 function normalize(input,strict=false){
  check(input&&input.format===format,'无法识别此文书草稿。');
  const base=blank(input.kind),d={...base,...input};
  if(d.standard==='government')base.gov=gov().defaults();
  for(const k of Object.keys(input))check(k==='marks'||k==='typography'||k==='generated'||(k==='blocks'&&d.kind===dispatch.kind)||Object.hasOwnProperty.call(base,k),'未知文书字段 '+k);
  for(const [k,max] of Object.entries(schema)){
   check(typeof d[k]==='string'&&d[k].length<=max,'字段缺失或过长 '+k);
   if(d.kind===dispatch.kind)check(dispatch.xmlText(d[k]),'文字含不完整字符，请核对 '+k);
   d[k]=clean(d[k]);
   if(!['body','attachments','afterTable','confirmation','attendees','excused'].includes(k))check(!d[k].includes('\n'),'请使用单行字段 '+k);
  }
  for(const [k,list] of Object.entries(choices))check(list.includes(d[k]),'无效文书选项 '+k);
  for(const [k,[a,b]] of Object.entries(ranges))check(Number.isFinite(d[k])&&d[k]>=a&&d[k]<=b&&Number.isInteger(d[k]*2),'自定义参数超出范围 '+k);
  check(d.standard!=='custom'||d.leading>=d.size+2,'行距请至少比字号大 2 磅。');
  for(const k of ['embed','weekday','branding','showDate'])check(typeof d[k]==='boolean','无效的文书开关 '+k);
  check(!d.date||dateOK(d.date),'请核对日期。');
  if(d.standard==='government')gov().normalize(d,strict);
  if(noticeBrand(d.kind))validateLogos(d.noticeLogos);
  if(d.kind===dispatch.kind)dispatch.normalize(d,strict);
  if(strict&&d.kind==='通知'&&d.layout==='plain'){
   const q=dispatch.parseNumber(d.number);
   if(q)d.number=dispatch.number(q,d.date);
  }
  if(d.kind===fix.kind)d.rect=fix.normalize(d,strict);
  if(d.kind===work.kind)d.job=work.normalize(d,strict);
  const row=(r,limit)=>Array.isArray(r)&&r.length===3&&r.every(s=>typeof s==='string'&&s.length<=limit&&(d.kind!==dispatch.kind||dispatch.xmlText(s))&&!/[\r\n]/.test(s));
  check(row(d.headers,28)&&d.headers.every(s=>s.trim()),'请填写三列表头。');
  check(Array.isArray(d.rows)&&d.rows.length<=200&&d.rows.every(r=>row(r,200)),'最多 200 行，每个单元格最多 200 字。');
  if(d.kind===request.kind)d.request=request.normalize(d,strict);
  if(handover.matches(d.kind)){d.handover=handover.normalize(d);d.title=handover.title(d.handover)}
  if(d.kind===daily.kind){d.daily=daily.normalize(d);d.title=daily.title(d.daily)}
  if(d.kind===contract.kind){d.contract=contract.normalize(d,strict);d.title=contract.title(d.contract)}
  if(forms.records.has(d.kind)){
   d.sheet=forms.normalize(d,strict);d.title=d.kind;
   check(d.recordCode===forms.records.get(d.kind).code,'表单编号与所选模板不符。');
   check(!d.recordCode||d.pageStyle==='none','编号表单沿用原表，不另加页脚。');
  }
  if(strict&&!d.daily&&!d.handover&&!d.contract&&!d.sheet){
   check(d.title.trim(),'请填写文书标题或会议名称。');
   check(d.body.trim()||d.rows.some(r=>r[0].trim()),'请填写正文或工作事项。');
   check(!d.rows.some(r=>r.some(s=>s.trim())&&!r[0].trim()),'请补全明细表第一栏的内容。');
   if(isMeeting(d)||d.showDate)check(dateOK(d.date),'请填写有效日期。');
   if(isMeeting(d))check(d.venue.trim(),'请填写会议地点。');
   if(d.layout==='minutes')check([...d.recordCode].reduce((n,x)=>n+(x.charCodeAt(0)>255?2:1),0)<=18,'页眉编号过长，请使用 18 个半角字符以内的编号。');
   if(!isMeeting(d)&&config(d.kind).recipient)check(d.to.trim(),'请填写主送对象。');
   if(!isMeeting(d)&&d.layout!=='table'&&(!d.job||d.showDate||d.dept)&&(!team.is(d.kind)||d.showDate||d.dept))check(d.issuer.trim(),'请填写署名单位或签署人。');
   if(['red','letter','order'].includes(d.layout))check(d.issuer.trim()||d.masthead.trim(),'请填写版头单位。');
   if(d.layout==='order')check(d.number.trim(),'命令式须填写完整编号。');
  }
  if(strict&&d.request)check(!request.header(d,style(d).geo).wide,'页眉文号过长，请缩短项目简称或改用简短的自定文号。');
  if(d.generated!==undefined){
   check(d.generated&&typeof d.generated==='object'&&!Array.isArray(d.generated)&&Object.keys(d.generated).length<=1000,'预览标记格式错误。');
   for(const [key,s] of Object.entries(d.generated))check(/^p\d{1,5}$/.test(key)&&typeof s==='string'&&s.length<=50000&&(d.kind!==dispatch.kind||dispatch.xmlText(s)),'预览标记内容错误。');
  }
  marks.normalize(input,d);
  if(d.generated){
   // Generated text (e.g. a calculated rate) never supplies document content.
   // Keep its formatting only when both the paragraph and its value still match.
   const items=buildModel(d).items,keep={};
   d.marks={...d.marks};
   for(const [key,s] of Object.entries(d.generated)){
    const item=items[+key.slice(1)],path='generated.'+key;
    if(d.marks[path]&&item?.type==='p'&&item.text===s)keep[key]=s;else delete d.marks[path];
   }
   if(!Object.keys(d.marks).length)delete d.marks;
   if(Object.keys(keep).length)d.generated=keep;else delete d.generated;
  }
  return d;
 }
 function style(d){
  if(d.sheet)return forms.style(d.kind);
  if(d.contract)return contract.style(d.contract);
  if(d.request)return request.style(d);
  if(handover.group.is(d.handover))return {
   geo:{w:11906,h:16838,l:935,r:935,t:879,b:822,header:340,footer:340,width:10036,printTop:879,safeBottom:822},
   size:12,line:352,family:'Noto Sans CJK SC',indent:0};
  if(d.handover){
   const side=mm(25),end=mm(22);
   return {geo:{w:11906,h:16838,l:side,r:side,t:end,b:end,header:720,footer:720,width:11906-2*side,printTop:end,safeBottom:end},
    size:11.5,line:352,family:fontTitle,indent:2};
  }
  if(d.daily){
   const side=mm(22),top=mm(22),end=mm(19);
   return {geo:{w:11906,h:16838,l:side,r:side,t:top,b:end,header:720,footer:560,width:11906-2*side,safeBottom:end,printTop:top},size:13,line:d.daily.workRates?.length?420:480,family:fontBody,indent:2};
  }
  const record=d.layout==='minutes',custom=d.standard==='custom',official=d.standard==='official'||d.standard==='government';
  const book=d.standard==='government'?gov().book:null;
  const [t,r,b,l]=(custom?[d.top,d.right,d.bottom,d.left]:book?book.margins:official?officialMargins:d.rect?[20,20,20,20]:standardMargins).map(mm);
  const header=record?851:720,footer=d.pageStyle==='none'?0:Math.min(720,b-320);
  const geo={w:11906,h:16838,l,r,t,b,header,footer,width:11906-l-r,safeBottom:b};
  if(!custom&&!official&&!d.rect){geo.l=1418;geo.t=1418;geo.width=geo.w-geo.l-geo.r}
  if(!custom&&!official&&team.is(d.kind)){
   const side=mm(20),end=mm(19);
   return {geo:{...geo,l:side,r:side,t:end,b:end,printTop:end,safeBottom:end,width:geo.w-2*side},size:d.kind===team.plan?13:12,line:d.kind===team.plan?420:340,family:fontBody,indent:0};
  }
  if(!custom&&!official&&d.job){
   Object.assign(geo,{t:1440,b:1440,safeBottom:1440,l:1800,r:1800,width:geo.w-3600});
   return {geo:{...geo,printTop:geo.t},size:12,line:468,family:fontTitle,indent:2};
  }
  if(official){
   geo.width=mm(book?.spec.pageMM.bodyWidth||156);geo.r=geo.w-geo.l-geo.width;
   geo.b=geo.safeBottom=geo.h-geo.t-mm(book?.spec.pageMM.bodyHeight||225);
  }
  geo.printTop=record?Math.max(geo.t,header+980):geo.t;
  const size=custom?d.size:official?16:record||d.rect?12:14;
  const line=custom?d.leading*20:official?Math.floor((geo.h-geo.t-geo.b)/(book?book.gridOf(d).rows:22)):record?312:d.rect?400:520;
  return {geo,size,line,family:custom?d.family:fontBody,indent:custom?d.indent:record?0:2};
 }
 const cnDate=(s,weekday=false)=>{
  if(!dateOK(s))return '';
  const [year,month,day]=s.split('-').map(Number);
  return year+'年'+month+'月'+day+'日'+(weekday?'星期'+'日一二三四五六'[new Date(Date.UTC(year,month-1,day)).getUTCDay()]:'');
 };
 const normalizeTo=s=>one(s).replace(/[：:]\s*$/,'');
 function titleLevel(text){
  if(text.length>65||/[，。；！？]$/.test(text))return 0;
  return /^(?:[一二三四五六七八九十百]+[、．]|第.{1,6}[章节部分])/.test(text)?1:/^[（(][一二三四五六七八九十百]+[)）]/.test(text)?2:0;
 }
 function model(d,trace=false,paper=false){
  const m=buildModel(d,paper);
  if(d.standard==='government'&&gov().available(d))gov().apply(d,m);
  const result=marks.project(d,stationery(d,m),trace);
  if(m.gov){
   const ids=new Set(result.faceIDs||[]);
   for(const item of m.items){
    for(const name of [item.font,item.issue?.font]){
     const row=name&&marks.faces.fromName(name);
     if(row)ids.add(row.id);
    }
   }
   result.faceIDs=Array.from(ids);
  }
  return result;
 }
 function buildModel(d,paper=false){
  if(publication&&d.kind===dispatch.kind)return publication.render(d,view=>contentModel(view,paper));
  return contentModel(d,paper);
 }
 function contentModel(d,paper){
  const c=config(d.kind),{geo:g,size,line,family,indent}=style(d);
  const meeting=isMeeting(d),record=d.layout==='minutes',items=[];
  const text=(s,field,opts={})=>{
   if(s)items.push({type:'p',text:s,field,size,line,font:family,align:'both',indent:0,before:0,after:0,...opts});
  };
  if(d.sheet)return formPrint(d,forms,{text,items,cnDate});
  if(d.contract)return contractPrint(d,contract,{text,items,cnDate});
  if(handover.group.is(d.handover)){
   const q=d.handover,day=(q.month||'__')+'月'+(q.day||'__')+'日';
   const code=(q.project.trim()||'______')+'  /  '+day+'整改进度';
   handover.group.write(q,text,item=>items.push(item),paper);
   return {project:true,kind:d.kind,subject:handover.title(q),embed:d.embed,geo:g,size,line,family,items,no:'',record:false,
    header:{groupReport:true,code:typeof paper==='function'?d.kind:code},groupReport:{department:q.department.trim()},
    pageStyle:d.pageStyle,date:''};
  }
  if(d.handover){
   handover.write(d.handover,text,paper);
   return {project:true,kind:d.kind,subject:handover.title(d.handover),embed:d.embed,geo:g,size,line,family,items,no:'',record:false,header:null,pageStyle:d.pageStyle,date:''};
  }
  if(d.daily){
   daily.write(d.daily,text,item=>items.push(item));
   return {project:true,kind:d.kind,subject:daily.title(d.daily),embed:d.embed,geo:g,size,line,family,items,no:'',record:false,header:null,pageStyle:d.pageStyle,date:''};
  }
  if(d.request){
   const header=request.header(d,g);
   request.write(d,{text,items,g,line,cnDate});
   return {project:true,request:true,kind:d.kind,subject:one(d.title),embed:d.embed,geo:g,size,line,family,items,
    no:header.code,header,pageStyle:d.pageStyle,date:d.date};
  }
  const structured=d.kind==='通知'&&d.layout==='plain'?dispatch.parseNumber(d.number):null;
  const r=d.rect,title=r?fix.label(d):d.dispatch?dispatch.fullTitle(d):one(d.title)||(noticeEnding(d.kind)?'关于________'+noticeEnding(d.kind):''),issuer=one(d.issuer),dept=one(d.dept);
  const no=r?fix.number(d):d.dispatch?dispatch.number(d.dispatch,d.date)||d.number:
   structured?dispatch.number(structured,d.date):one(d.number);
  const meetingTime=[cnDate(d.date,d.weekday),one(d.clock)].filter(Boolean).join('　');
  const stamp=cnDate(d.date),prefix=one(d.masthead)||issuer;
  const heading=(s,field,opts={})=>text(s,field,{role:'heading',bold:true,before:130,after:50,keep:true,together:true,...opts});
  if(d.job){
   work.write(d,{text,heading,cnDate,size,line,indent});
   // Match Word's Chinese punctuation compression only in the original report style.
   if(d.standard==='company')for(const item of items)if(item.role!=='title')item.reportSpacing=true;
  }else if(r){
   text(title,'title',{role:'title',font:fontTitle,bold:true,size:20,line:620,align:'center',after:180,keep:true,together:true});
   text('编号：'+no,'number',{size:11,line:360,align:'right',keep:true,together:true,after:60});
   const recipient=one(d.to).replace(/^致\s*[：:]\s*/,'');
   text('致：'+[fix.unit(r.room).address,recipient].filter(Boolean).join(' '),'to',{bold:true,keep:true,together:true});
   if(one(r.phone))text('联系电话：'+one(r.phone),'phone',{keep:true,together:true});
  }else if(record){
   const form=[
    ['会议名称',title,'会议地点',one(d.venue)],
    ['会议时间',meetingTime],
    ['主持人',one(d.host),'记录人',one(d.recorder)]
   ];
   items.push({type:'form',field:'title',rows:form,widths:meetingWidths,heights:[526,531,516]});
   heading('一、会议内容','body',{font:fontTitle,size:12,line:330,before:20,after:0});
  }else{
   const red=['red','order','brief'].includes(d.layout),letter=d.layout==='letter';
   if((red||letter)&&prefix){
    const suffix=({red:'文件',order:'命令',brief:'纪要'})[d.layout]||'';
    const s=prefix+(one(d.masthead)||!suffix||prefix.endsWith(suffix)?'':suffix);
    text(s,'masthead',{role:'masthead',font:fontTitle,bold:true,size:s.length>18?21:25,line:780,align:'center',color:red?'B02024':'111111',keep:true,rule:letter||!no,after:150});
   }
   // The shared paragraph order drives the preview and DOCX writer.
   // Keep legacy custom IDs and all other template layouts unchanged.
   const below=!publication&&no&&d.layout==='plain'&&(d.dispatch||structured||d.kind==='通知'&&no===dispatch.issueTemplate);
   const issue=d.dispatch?{size,line,together:true,noticeKey:
    ((publication?d.originalTitle:d.title.trim())===title?'LA_dispatchManual':'LA_dispatchGenerated')+(d.dispatch.year?'FixedYear':'AutoYear')}:structured?{noticeKey:'LA_noticeNumber'}:{};
   if(no&&!below)text(no,'number',{align:letter?'right':'center',size:13,line:430,rule:red,keep:true,after:100,...issue});
   text(title,'title',{role:'title',handLines:(d.kind===meetingNotice.kind||team.is(d.kind))&&title.includes('____'),font:fontTitle,bold:true,size:d.layout==='report'?22:d.standard==='official'?22:20,line:650,align:'center',before:red||letter?380:80,after:below?0:340,keep:true,together:true});
   if(below)text(no,'number',{align:'center',size,line,keep:true,together:true,after:line,...issue});
   if(meeting){
    for(const [label,s,k] of [['会议时间',meetingTime,'date'],['会议地点',d.venue,'venue'],['主持人',d.host,'host'],['记录人',d.recorder,'recorder']]){
     if(one(s))text(label+'：'+one(s),k,{keep:true});
    }
   }else if(normalizeTo(d.to))text(normalizeTo(d.to)+'：','to',{keep:true,together:true});
  }
  if(meeting){
   for(const [label,k] of [['会议主题','theme'],['参会人员','attendees'],['请假人员','excused']])if(d[k].trim())text(label+'：'+lines(d[k]).join('、'),k,{strong:true});
  }else{
   for(const [label,k] of [['涉及范围','scope'],['时间安排','period']])if(one(d[k]))text(label+'：'+one(d[k]),k,{strong:true,indent});
  }
  const teamRows=team.read(d.kind,d.body);
  const lastBreak=teamRows?d.body.lastIndexOf('\n'):-1;
  function paragraphs(raw,field){
   let search=0;
   for(const s of lines(raw)){
    const at=raw.indexOf(s,search);search=at+s.length;
    // Explicit Markdown headings and ordinary Chinese outline labels share the same typography.
    const marked=s.match(/^(#{1,3})\s+(.+)$/),title=marked?marked[2]:s;
    const level=marked?Math.min(2,marked[1].length):titleLevel(s);
    const offset=at+(s.length-title.length);
    if(level)heading(title,field,{role:level===1?'heading':'subheading',size:size+(record?level===1?3:1:0),line:record?Math.max(line,level===1?480:400):line,offset});
    else{
     const strong=/^[\u3400-\u9fff]{2,8}：\S/.test(s)&&c.publicNotice;
     const list=/^(?:\d{1,3}[、．.）)](?!\d)|[（(]\d{1,3}[）)]|[•●])/.test(s);
     const notice=d.kind===meetingNotice.kind||team.is(d.kind),numbered=notice&&list;
     if(field==='body'&&teamRows){
      const summary=/^(?:\d\d:\d\d|____:____)汇总：/.test(s),group=d.kind===team.report;
      const next=s.startsWith(team.labels.next+'：');
      const last=raw.indexOf('\n',search)===lastBreak;
      const written=group&&!list&&/：________$/.test(s)?s+'________________________':s;
      text(written,field,{indent:0,left:group&&!summary&&!list?size*30:0,handLines:s.includes('____'),offset,
       strong:!group||!list,bold:group&&list,before:summary?100:group&&list?80:0,
       keep:!summary&&(group&&!next||last),together:s.length<340});
      continue;
     }
     text(s,field,{indent:numbered?-1.5:list?0:indent,left:numbered?size*30:0,handLines:notice&&s.includes('____'),strong,offset});
    }
   }
  }
  if(r){
   fix.sections(d).forEach(([name,key,value],i)=>{
    if(name)heading('一二三四五六七八九'[i]+'、'+name,key,{before:70,after:0});
    paragraphs(value,key);
   });
  }else if(!d.job)paragraphs(d.body,'body');
  const indices=[];
  const data=d.rows.filter((r,i)=>{if(r.some(s=>one(s))){indices.push(i);return true}return false});
  if(data.length||d.layout==='table'){
   if(one(d.tableTitle))heading(one(d.tableTitle),'tableTitle');
   const headers=d.grid==='custom'?['序号',...d.headers]:grids[d.grid];
   const body=data.length?data:Array.from({length:4},()=>['','','']);
   items.push({type:'grid',field:'rows',indices,rows:[headers,...body.map((r,i)=>[String(i+1),...r.map(one)])],
    widths:[706,3336,2136,2196],heights:[500,...body.map(()=>data.length?460:720)]});
  }
  paragraphs(d.afterTable,'afterTable');
  if(meeting){
   if(d.confirmation.trim()){
    heading('参会人员确认','confirmation',{size:13,line:410});
    paragraphs(d.confirmation,'confirmation');
   }
   if(d.box!=='none'){
    items.push({type:'signBox',field:'box',label:record?'二、会议签到区：':'会议签到区：',height:d.box==='large'?largeBox:normalBox});
   }
  }else{
   if(r&&items.length&&items[items.length-1].type==='p'){
    // Keep a short final subsection with the sign-off, not only its closing sentence.
    const end=items.length-1;
    let last=end;
    for(let j=end;j>=Math.max(0,end-4)&&items[j].type==='p';j--){
     if(items[j].role==='heading'){last=j;break}
    }
    if(items.slice(last).reduce((n,b)=>n+b.text.length,0)>350)last=end;
    for(let j=last;j<=end;j++)items[j].keep=true;
   }
   const closing=one(d.closing);
   if(closing){
    const raw=d.body.trimEnd();
    if(raw.slice(raw.lastIndexOf('\n')+1).trim()!==closing)text(closing,'closing',{indent,keep:true,together:true});
   }
   const attached=lines(d.attachments);
   attached.forEach((s,i)=>text((i?'':'附件：')+(attached.length>1?(i+1)+'、':'')+s.replace(/^附件[：:]\s*/,''),'attachments',{indent,keep:i===attached.length-1}));
   if(!r&&one(d.contact))text('联系方式：'+one(d.contact),'contact',{indent,keep:true});
   const receipt=r?fix.receipt(r):[];
   const sign=[issuer+(r?.seal&&!/盖章[）)]$/.test(issuer)?'（盖章）':''),dept,r&&one(d.contact)?'联系电话：'+one(d.contact):'',d.showDate?stamp:r?.handDate].filter(Boolean);
   if(d.dispatch&&dept&&issuer)sign.splice(0,2,issuer+dispatch.gap+dept);
   if(sign.length){
    if(d.kind===meetingNotice.kind&&items.length)items[items.length-1].keep=true;
    const width=Math.min(g.width,Math.max(...sign.map(s=>Array.from(s).length),10)*size*20+10);
    text(sign.join('\n'),'issuer',{role:'signature',handLines:d.kind===meetingNotice.kind&&issuer.includes('____'),align:'center',left:g.width-width,before:line*.8|0,together:true,keep:!!receipt.length||!!d.dispatch?.note,line:Math.max(line-40,size*24)});
    if(!publication&&d.dispatch?.note)text('（此件公开发布）','publicationNote',{align:'left',indent:2,together:true});
   }
   // One figure and its caption form an appendix on a new page.
   if(d.dispatch)d.blocks?.forEach(({id,caption,pics:[photo]},i)=>{
    const scale=Math.min(g.width/photo.w,(g.h-g.printTop-g.safeBottom-4400)/photo.h);
    const w=Math.max(1,Math.floor(photo.w*scale)),h=Math.max(1,Math.floor(photo.h*scale));
    const label='附图 '+(i+1);
    items.push({type:'photoLine',photoId:id,field:'dispatchPhoto'+i,label,pageBefore:true,
     pics:[{photo,w,h}],line:h+120,keep:true,together:true});
    text(label+(caption?'　'+caption:''),'dispatchPhoto'+i,{align:'center',size:12,line:400,together:true,
     paths:['blocks.'+i+'.caption'],fieldStart:label.length+1});
   });
   if(receipt.length)text(receipt.join('\n'),'receipt',{role:'receipt',font:fontTitle,align:'left',together:true,size:11,line:470,before:220});
  }
  return {project:true,kind:d.kind,subject:title,embed:d.embed,geo:g,size,line,family,items,no,record,
    listCount:d.job?d.job.areas.length+1:0,
    header:record?{branding:d.branding,effective:one(d.effective),code:one(d.recordCode)}:null,pageStyle:d.pageStyle,date:d.date};
 }
 function prepare(raw){
  const d=normalize(raw,true);
  return {d,m:model(d)};
 }
 function nextRequest(src){
  const d=blank(request.kind),q=src.request;
  d.issuer=one(src.issuer);d.dept=one(src.dept);d.branding=src.branding;d.embed=src.embed;
  Object.assign(d.request,{project:one(q.project),center:one(q.center),paper:q.paper,category:q.category});
  d.title=request.title(d.request);
  return d;
 }
 // Start from a clean draft. Neither the historical body nor old counts, contacts or signatures
 // are copied to a blank form. Handwriting rules only exist in the printable model.
 function emptyForm(input){
  const src=normalize(input),d=src.request?nextRequest(src):blank(src.kind);
  check(catalog.pins.includes(d.kind),'此文种请使用普通导出。');
  d.date='';d.embed=src.embed;
  if(d.noticeLogos){
   d.branding=src.branding;
   d.noticeLogos=Object.fromEntries(Object.entries(src.noticeLogos).map(([k,v])=>[k,typeof v==='string'?v:{...v}]));
  }
  if(src.typography)d.typography=src.typography;
  if(team.is(d.kind)){
   const q=team.initial(d.kind,d.kind===team.plan?7:2);
   d.body='';
   return {d,m:model({...d,body:team.compose(d.kind,q)})};
  }
  if(d.kind===dispatch.kind){
   d.layout=src.layout;
   const m=model({...d,title:'________________关于印发《________________》的通知',
    number:'______〔____〕____号',to:'________________',issuer:'________________',date:'',
    masthead:'________________文件',body:Array(8).fill('____________________________').join('\n')});
   const signature=m.items.find(p=>p.role==='signature');
   signature.text='________________\n______年____月____日';signature.left=m.geo.width-16*320-20;
   if(m.gov){m.gov.names={};m.gov.fields={}}
   return {d,m};
  }
  if(d.kind===meetingNotice.kind){
   const q=meetingNotice.defaults();q.early='____';d.body='';
   return {d,m:model({...d,title:'______________月度会议通知',body:meetingNotice.compose(q),issuer:'________________'})};
  }
  if(d.sheet){d.sheet=forms.blank(d.kind,true);d.branding=src.branding;return {d,m:model(d)}}
  if(d.contract){
   d.contract=contract.blank(src.contract.type);
   d.contract.watermark=src.contract.watermark;d.branding=src.branding;d.pageStyle=src.pageStyle;
   d.title=contract.title(d.contract);
   return {d,m:model(d)};
  }
  if(d.handover){
   d.handover=handover.reset(src.handover,{organization:false});
   d.handover.project=src.handover.project;
   if(handover.group.is(d.handover))d.handover.department=src.handover.department;
   d.pageStyle=src.pageStyle;d.title=handover.title(d.handover);
   return {d,m:model(d,false,true)};
  }
  if(d.daily){
   d.daily.project=src.daily.project;d.pageStyle=src.pageStyle;d.title=daily.title(d.daily);
   // Retain the requested amount of writing space. Never copy rooms, points, counts or free text.
   if(src.daily.workRates?.length)d.daily.workRates=src.daily.workRates.map(()=>daily.workRate());
   else if(daily.salesInput.some(k=>src.daily[k])||src.daily.urgentFull)d.daily.workRates=[daily.workRate()];
   if(src.daily.omitCoordination){d.daily.omitCoordination=true;d.daily.firms=[]}
   if(src.daily.urgentUnits?.length)d.daily.urgentUnits=src.daily.urgentUnits.map(()=>daily.urgentUnit());
   if(src.daily.trades?.length)d.daily.trades=src.daily.trades.map(r=>daily.trade(daily.trades.includes(r.trade)?r.trade:''));
   return {d,m:model(d)};
  }
  if(d.request){
   const f=normalize(d),fill=n=>Array(n).fill('＿'.repeat(f.request.paper==='original'?30:31)).join('\n');
   f.title=d.title||'关于'+(d.request.project||'________')+'________的请示';
   f.body=fill(3);f.request.terms=fill(4);f.request.decision=fill(2);
   if(!f.request.project&&!f.request.center)f.request.center='________客户服务中心';
   f.issuer=f.issuer||'________________';
   const m=model(f);
   for(const b of m.items){
    if(b.role==='signature')b.text+='\n______年____月____日';
    if(/^＿+$/.test(b.text)){b.font=fontTitle;b.color='777777';b.tracking=0}
   }
   return {d,m};
  }
  if(d.job){
   d.job.project=src.job.project;
   d.job.areas=src.job.areas.map(a=>({...work.area(a.name),range:a.range}));
   d.title=one(d.job.project)+d.kind;
  }else if(d.layout==='minutes'){
   d.venue='';d.branding=src.branding;d.recordCode=src.recordCode;d.effective=src.effective;
  }else{
   d.issuer=one(src.issuer);d.dept=one(src.dept);
   if(d.rect){
    if(fix.titles.includes(src.title))fix.chooseTitle(d,src.title);
    d.rect.receipt=src.rect.receipt;d.rect.log=src.rect.log;d.rect.seal=src.rect.seal;
   }else d.showDate=src.showDate;
  }
  const f=normalize(d),fill=(n,w)=>Array(n).fill('＿'.repeat(w)).join('\n');
  if(f.job){
   f.title=(one(f.job.project)||'________')+f.kind;
   for(const a of f.job.areas)a.progress=fill(3,29);
   f.body=fill(3,29);
  }else if(f.layout==='minutes'){
   f.body=fill(5,36);
   f.rows=Array.from({length:3},()=>['______________','________','________']);
  }else{
   f.showDate=false;f.issuer=f.issuer||'________________';
   if(f.rect){
    f.rect={...f.rect,room:'____栋____室',basis:fill(2,35),actions:fill(3,35),reply:fill(1,28),due:fill(1,28),review:fill(2,35)};
    f.contact='________________';f.body=fill(3,35);
   }else{
    f.title='关于____________的'+(d.kind==='对外通知'?'通知':d.kind);
    if(d.kind!=='公告')f.to='尊敬的各位业主';
    f.body=fill(12,30);f.closing=config(f.kind).ends;
   }
  }
  const m=model(f);
  for(const b of m.items){
   if(b.type==='grid'){
    b.heights=b.heights.map((h,i)=>i?660:h);
    b.rows.slice(1).forEach(row=>row.fill('',1));
   }
   if(b.field==='body'&&m.record)b.line=470;
   if(b.type==='p'&&/^＿+$/.test(b.text)){b.font=fontTitle;b.color='777777'}
   if(b.role==='signature'&&d.showDate&&!d.rect)b.text+='\n______年____月____日';
   if(d.job&&b.type==='p')b.text=b.text.replace(/闭环率—/g,'闭环率____%');
  }
  return {d,m};
 }
 function filenameWarning(name,day){
  const stamp=name.match(/(?:^|[^\d])((?:19|20)\d{2})(\d{2})(\d{2})(?!\d)/);
  const fileDay=stamp&&stamp.slice(1).join('-');
  return fileDay&&dateOK(fileDay)&&day&&fileDay!==day?'文件名日期 '+fileDay+' 与表内会议日期 '+day+' 不同，请核对。':'';
 }
 return {format,catalog,dispatch,team,meetingNotice,noticeBrand,logoDefaults,validateLogos,noticeEnding,completeTitle,blank,config,normalize,model,prepare,emptyForm,nextRequest,style,schema,choices,cnDate,grids,ranges,isMeeting,taskHeaders,filenameWarning};
}
// Linux uses the fixed-grid publication layout. All hosts share the same
// draft, issue validation, photo validation and collaboration interfaces.
const projectDocs=createProjectDocs(typeof dispatchNotice==='undefined'?null:dispatchNotice);
if(typeof module!=='undefined'){
 module.exports=projectDocs;
 module.exports.createProjectDocs=createProjectDocs;
}
