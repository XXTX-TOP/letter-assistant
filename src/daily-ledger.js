// Read a pasted, complete issue register once. Keep only counts and a temporary
// per-home review. Neither clipboard text nor individual IDs belong in a draft.
const dailyLedger=(()=>{
 const node=typeof module!=='undefined'&&module.exports;
 const report=node?require('./daily.js'):dailyReport;
 const marks=node?require('./marks.js'):textMarks;
 const {roomKey,pastedRows,projectKey,uncertainRoom}=node?require('./letter.js'):letterTools;
 const headings=['问题编号','房号','销售状态','是否加急','施工单位','工种','销项状态'];
 const limit=4000000;
 // Self-contained for the offline worker. Code is fixed at build time; the
 // pasted data is passed as a message, never evaluated as source.
 function scan(raw,project,keyForRoom,required,maxLength,maxRows,records=pastedRows){
  function need(ok,why){if(!ok)throw Error(why)}
  need(typeof raw==='string'&&raw.length<=maxLength,'完整台账最多 400 万字。请仅复制需要的列，勿拆成多次覆盖。');
  const key=v=>v.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  const ident=projectKey(project);
  need(ident&&!/^(?:[-_—]+|待核实?|待定|未知|未确认|待确认)$/.test(ident),'请先填写日报项目名称。');
  const cols={
   id:['问题编号','问题序号','问题id','编号','报事编号','工单编号','工单号','问题单号'],
   room:['房号','户号','完整房号','楼栋房号','房间号','房屋编号','房间编号','楼栋单元房号'],
   sale:['销售状态','销售情况','已售/未售','已售未售','房源状态','是否已售','是否销售'],
   rush:['是否加急','加急','加急标记','是否加急户','加急户','加急事项'],
   company:['施工单位','整改单位','责任单位','责任施工单位'],trade:['工种','专业','责任工种','专业工种','整改工种'],
   state:['销项状态','整改状态','当前状态','问题状态','是否销项','是否正式销项','状态'],
   site:['项目','项目名称','项目名','所属项目','所属项目名称'],building:['楼栋','楼栋号','栋号','楼号','栋'],unit:['单元','单元号'],
   floor:['楼层','所在楼层','楼层号','层号'],
   amount:['条数','数量(条)','问题数量','问题条数']
  };
  const byName=new Map();
  for(const [k,names]of Object.entries(cols))for(const n of names)byName.set(n,k);
  const rows=records(raw),head=rows.next().value?.row.map(key),index={};
  need(head,'请从 Excel 复制表头和问题明细。');
  for(const [j,name]of head.entries()){
   const k=byName.get(name);
   if(!k)continue;
   need(index[k]===undefined,'表头有两列表示“'+cols[k][0]+'”，请保留一列。');
   index[k]=j;
  }
  const missing=required.filter(name=>index[byName.get(name)]===undefined);
  need(!missing.length,'请带表头复制，还缺 '+missing.join('、')+'。');
  const boolSale=head[index.sale].startsWith('是否'),boolClose=head[index.state].startsWith('是否');
  const byHome=head[index.rush].endsWith('户');
  const stateKeys=['unassigned','assigned','waiting','rework'];
  const states=new Map();
  for(const [k,options]of [
   ['closed',['正式销项','已正式销项','已销项','复查通过并销项','通过并销项','复查通过已销项','已复查销项']],
   ['unassigned',['未安排','未安排整改']],
   ['assigned',['已安排未返单','已安排但未返单','已安排整改未返单']],
   ['waiting',['已返单待复查','已返单待复核','已返单未复查']],
   ['rework',['复查未通过待返修','未通过待返修','退回返修','复查未通过退回返修']],
   ['unknownOpen',['未销项','未正式销项','未整改','待整改','整改中','已返单','返单','待复查','未通过','待返修','已整改待复查','复查未通过']]
  ])for(const name of options)states.set(name,k);
  if(boolClose){states.set('是','closed');states.set('否','unknownOpen')}
  const issueIDs=new Map(),homes=new Map(),businesses=new Map(),urgent=[];
  // The worker serializes scan alone. Match dailyRoomKey before separators
  // collapse, and normalize only the floor, never the room's leading zeroes.
  const level=(sign,n)=>(sign&&sign!=='+'?'负':'')+(/^[一二三四五六七八九]$/.test(n)?'〇一二三四五六七八九'.indexOf(n):n)+'层';
  const inlineLevel=/(^|栋|幢|号楼|单元|[-#~—])([+负−-]?)([\d一二三四五六七八九十]+)[层楼]/g;
  const location=s=>keyForRoom(/[层楼]/.test(s)?key(s).replace(inlineLevel,(_,start,sign,n)=>start+level(sign,n)).replace(/层(?=[^-])/g,'层-'):s);
  const data={total:0,closed:0,homes:0,full:0,urgentHomes:0,urgentFull:0,urgentTotal:0,urgentClosed:0,
   soldTotal:0,soldClosed:0,unsoldTotal:0,unsoldClosed:0,unassigned:0,assigned:0,waiting:0,rework:0};
  let unknown=0,workCount=0;
  for(const {row,at}of rows){
   const prefix='第 '+at+' 行';
   need(data.total<20000,'完整台账最多 20000 条，未写入任何数据。');
   need(row.length===head.length,prefix+'列数与表头不符，请复制完整的行。');
   const cell=k=>{
    const v=row[index[k]];
    need(v&&v.length<=180&&!/^[\s_＿—-]+$/.test(v)&&!/[<>\x00-\x1f\ufffe\uffff]/.test(v)&&
     !/^(?:#(?:N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!)|待核|待定|未知)$/i.test(v),prefix+'的“'+cols[k][0]+'”缺失或有误。');
    return v;
   };
   if(index.site!==undefined)need(projectKey(cell('site'))===ident,prefix+'项目与当前日报不同，请按项目分别汇总。');
   if(index.amount!==undefined)need(key(cell('amount'))==='1',prefix+'包含汇总数量，请按每个编号一条问题粘贴。');
   const id=key(cell('id'));
   need(!issueIDs.has(id),prefix+'与第 '+issueIDs.get(id)+' 行问题编号重复，请只保留核实后的当前记录。');
   issueIDs.set(id,at);
   const component=k=>{
    if(index[k]===undefined)return '';
    const v=keyForRoom(cell(k)).replace(/-$/,'');
    need(!uncertainRoom(v)&&v!=='待确认',prefix+'请核对楼栋和单元。');
    return v;
   };
   const building=component('building'),unit=component('unit');
   const room=cell('room'),normalized=location(room);
   need(!uncertainRoom(normalized)&&!/(?:^|-)待确认(?:-|$)/.test(normalized),prefix+'房号有误，请核对楼栋和单元。');
   let roomID=normalized;
   if(building||unit||index.floor!==undefined){
    // Resolve from the right. A separate unit goes AFTER a building already
    // present in the room cell. Strip an inline floor before checking units.
    const address=normalized.split('-'),number=address.pop();
    let floor=address.length&&address[address.length-1].endsWith('层')?address.pop():'';
    need(!address.some(v=>v.endsWith('层')),prefix+'房号有误，请核对楼层。');
    if(index.floor!==undefined){
     const parts=/^([+负−-]?)([\d一二三四五六七八九十]+)(?:层|楼)?$/.exec(key(cell('floor')));
     need(parts,prefix+'楼层有误，请核对正负楼层。');
     const stated=level(parts[1],parts[2]);
     need(!floor||floor===stated,prefix+'房号中的楼层与分列信息不符。');
     floor=stated;
    }
    if(building||unit){
     const rawRoom=key(room),hasBuilding=/(?:栋|幢|号楼|#)/.test(rawRoom),hasUnit=rawRoom.includes('单元');
     const mismatch=prefix+'房号中的楼栋或单元与分列信息不符，请核对楼栋和单元。';
     need(address.length<=2&&address.length>=Number(hasBuilding)+Number(hasUnit),mismatch);
     // With both columns, a compact N-room can only repeat unit N.
     const unitOnly=address.length===1&&!hasBuilding&&(hasUnit||unit||address[0]!==building);
     const [roomBuilding,roomUnit]=unitOnly?['',address[0]]:address;
     need(!roomBuilding||!building||roomBuilding===building,prefix+'房号中的楼栋与分列信息不符。');
     need(!roomUnit||!unit||roomUnit===unit,mismatch);
     roomID=[roomBuilding||building,roomUnit||unit,floor,number].filter(Boolean).join('-');
    }else roomID=[...address,floor,number].filter(Boolean).join('-');
   }
   // Only synthesize a review label if separate columns supplied extra parts.
   const label=roomID===normalized?room:roomID.endsWith('-'+normalized)?roomID.slice(0,-normalized.length)+room:roomID;
   need(!uncertainRoom(roomID)&&label.length<=60,prefix+'房号有误，请使用含楼栋、单元的唯一房号。');
   let sale=key(cell('sale'));
   if(boolSale&&['是','否'].includes(sale))sale=sale==='是'?'已售':'未售';
   need(['已售','未售'].includes(sale),prefix+'销售状态请填已售或未售。');
   const rush=key(cell('rush')),hot=['是','加急','加急户'].includes(rush);
   need(hot||['否','普通','非加急','非加急户','不加急'].includes(rush),prefix+'加急栏请明确填是或否。');
   const state=states.get(key(cell('state')));
   need(state,prefix+'销项状态不明确。请区分正式销项、未销项与待复查。仅写“已整改”无法判定。');
   const done=state==='closed'?1:0;
   if(!done){if(state==='unknownOpen')unknown++;else data[state]++}
   let home=homes.get(roomID);
   if(!home){
    home={room:label,at,sale,hot,open:0,total:0,closed:0};
    homes.set(roomID,home);
   }
   need(home.sale===sale,prefix+'与第 '+home.at+' 行为同一户，销售状态不一致。');
   need(!byHome||home.hot===hot,prefix+'与第 '+home.at+' 行的加急户标记不一致。若按条标记，请用表头“是否加急”。');
   home.open+=1-done;
   if(hot){home.total++;home.closed+=done;data.urgentTotal++;data.urgentClosed+=done}
   const kind=sale==='已售'?'sold':'unsold';
   data[kind+'Total']++;data[kind+'Closed']+=done;
   data.total++;data.closed+=done;
   const company=cell('company'),trade=cell('trade'),org=key(company),type=key(trade);
   need(company.length<=100&&trade.length<=48&&!/[：:｜|]/.test(company+trade),prefix+'单位或工种过长，或包含冒号、竖线。');
   if(!businesses.has(org))businesses.set(org,{company,types:new Map()});
   const group=businesses.get(org);
   if(!group.types.has(type)){
    need(++workCount<=maxRows,'施工单位与工种组合超过 '+maxRows+' 行，未写入任何数据。');
    group.types.set(type,{company:group.company,trade,total:0,closed:0});
   }
   const item=group.types.get(type);
   item.total++;item.closed+=done;
  }
  need(data.total,'仅有表头。请复制包含已销项和未销项的完整台账。');
  data.homes=homes.size;
  for(const {room,total,closed,open}of homes.values()){
   if(!open)data.full++;
   if(!total)continue;
   data.urgentHomes++;
   if(!open)data.urgentFull++;
   urgent.push({room,total,closed,open});
  }
  if(unknown)for(const k of stateKeys)delete data[k];
  const counts=Object.fromEntries(Object.entries(data).map(([k,n])=>[k,String(n)]));
  counts.workRates=[];
  for(const {types}of businesses.values())for(const r of types.values())
   counts.workRates.push({...r,total:String(r.total),closed:String(r.closed)});
  return {counts,urgent,unknown,project:ident,checkedProject:index.site!==undefined,byHome,companies:businesses.size};
 }
 const parse=(raw,project)=>scan(raw,project,roomKey,headings,limit,report.maxRows);
 function propose(d,result){
  const {counts,companies,unknown,checkedProject,byHome}=result;
  const current=d.daily;
  if(!current||d.kind!==report.kind)throw Error('请在户内整改日报中汇总台账。');
  if(!result.project||result.project!==projectKey(current.project))throw Error('项目已变更或缺失，请在当前日报重新汇总台账。');
  const q={...current,...counts,salesAuto:true,sourceRate:''};
  for(const [,,,field]of report.balances)q[field]='';
  // Recompute before normalization so earlier derived values cannot appear
  // as conflicting manually-entered quantities from a different register.
  report.calculate(q);
  const notes=[];
  if(!checkedProject)notes.push('台账没有项目列，请确认所有行都属于本项目。');
  if(unknown)notes.push(unknown+' 条未销项尚不能细分状态，保留原有四项分布，请另行核对。');
  if(q.urgentUnits?.length){
   const indexed=new Map(result.urgent.map(x=>[report.dailyRoomKey(x.room),x]));
   const diff=q.urgentUnits.filter(x=>{
    const r=indexed.get(report.dailyRoomKey(x.room));
    return !r||!r.open||x.count!==String(r.total-r.closed);
   }).length;
   notes.push(diff?'原加急清单有 '+diff+' 户与本次待销项数不同，请核对原文。':'原有加急户说明保留，请核对是否齐全。');
  }else if(q.urgentUnits&&+q.urgentPartial){
   delete q.urgentUnits;
   notes.push('仍有加急户未整户销项，将取消“无加急户待整改”标记。');
  }
  const next={...d,daily:report.normalize({...d,daily:q})};
  next.title=report.title(next.daily);
  // Keep marks attached to their original company and trade when the order changes.
  if(d.marks){
   const kept={},id=r=>JSON.stringify([r.company,r.trade]);
   for(const [path,ranges]of Object.entries(d.marks)){
    let dest=path;
    const row=/^daily\.workRates\.(\d+)\.(\w+)$/.exec(path);
    if(row){
     const prior=current.workRates?.[row[1]];
     if(!prior)continue;
     const i=q.workRates.findIndex(r=>id(r)===id(prior));
     if(i<0)continue;
     dest='daily.workRates.'+i+'.'+row[2];
    }
    if(marks.lookup(d,path)===marks.lookup(next,dest))kept[dest]=ranges;
   }
   if(Object.keys(kept).length)next.marks=kept;else delete next.marks;
   marks.validate(next);
  }
  const summary=[
   ['整体',q.total,q.closed,q.open,q.rate],
   ['已售',q.soldTotal,q.soldClosed,q.soldOpen,q.soldRate],
   ['未售',q.unsoldTotal,q.unsoldClosed,q.unsoldOpen,q.unsoldRate],
   ['加急',q.urgentTotal,q.urgentClosed,q.urgentOpen,q.urgentRate],
   ['加急户',q.urgentHomes,q.urgentFull,q.urgentPartial,q.urgentHomeRate]
  ];
  const scope=q.homes+' 户，整户销项 '+q.full+' 户，'+companies+' 家单位、'+q.workRates.length+' 组工种。';
  const mode=byHome?'按加急户统计该户全部问题。':'加急条数按标记统计，整户销项核对同户全部问题。';
  const effect='更新总体、已售、未售、加急、单位工种'+(unknown?'':'和未销项分布')+'。保留日期、当日实绩、文字说明和计划。';
  return {next,summary,scope,mode,effect,notes};
 }
 function describe(plan){
  const {next,summary,scope,mode,effect,notes}=plan;
  return [next.title,scope,...summary.map(([name,total,closed,open,pct],i)=>
    name+'　'+closed+' / '+total+(i===4?' 户，销户率 ':' 条，销项率 ')+pct),mode,effect,...notes].join('\n');
 }
 return {headings,scan,parse,propose,describe,limit};
})();
if(typeof module!=='undefined')module.exports=dailyLedger;
