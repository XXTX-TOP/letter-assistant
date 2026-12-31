// On-demand adapters over the existing regional registry. No address, signature,
// template example or value from a live form is ever a default for an imported row.
;(()=>{
 'use strict';
 const need=(ok,why)=>{if(!ok)throw Error(why)};
 const source=Symbol('regional writer');
 const version='region-2027.01.1';
 const keyOf=f=>'region_'+f.key.replace(/\./g,'_');
 const nameOf=s=>s.normalize('NFKC').trim().toLowerCase();
 const titleOf=(words,spec)=>(spec.group==='general'?'':spec.group+' · ')+words.title(spec);
 function describe(catalog,words,prefs,preview,rules,spec){
  const id='region/'+spec.id,title=titleOf(words,spec);
  const base={id,title,group:spec.group,version,mode:'regional',help:'',manualOnly:true,fields:[]};
  try{
   const rule=rules[spec.group](spec,prefs);
   if(rule.blocked)return {...base,blocked:rule.blocked};
   const {number,example,required}=rule;
   need(Array.isArray(required)&&required.every(k=>spec.keys.includes(k))&&
    (number===''||spec.keys.includes(number))&&typeof rule.validate==='function'&&typeof rule.probes==='function',
    '文种的必填和编号规则需要核对。');
   catalog.check(spec,example);
   const C=letterBatchCatalog;
   const fields=[C.identity()],keys=new Set(['recordid']),labels=new Set(['记录id']);
   const pairs=[];
   for(const f of spec.fields){
    const key=f.key===number?'docNo':keyOf(f);
    need(!keys.has(nameOf(key))&&!labels.has(nameOf(key)),'该模板的列标识冲突。');
    keys.add(nameOf(key));
    let label=words.label(f.label);
    if(f.part)label=words.t(f.part)+' · '+label;
    if(f.twin)label=f.lang+' · '+label;
    need(typeof label==='string'&&label.trim(),'缺少字段标题。');
    if(labels.has(nameOf(label))||keys.has(nameOf(label)))label+=' ('+f.key+')';
    need(!labels.has(nameOf(label))&&!keys.has(nameOf(label)),'列名冲突，请核对原模板。');
    labels.add(nameOf(label));
    const choices=Object.keys(f.options||{}).filter(k=>k!=='');
    const noEmpty=f.options&&!Object.hasOwn(f.options,'');
    const mandatory=!!(required.includes(f.key)||noEmpty||f.required&&f.part!=='second');
    const descriptions=choices.map(k=>[k,words.label(f.options[k])]).filter(([k,v])=>k!==v)
     .map(([k,v])=>k+' = '+v).join(' · ');
    const help=[key==='docNo'?'只填本单位已核发文字号，续改请保留原号。':'',
     f.type==='month'?'YYYY-MM':'',f.help,descriptions].filter(Boolean).join(' ');
    const item=C.field(key,label,mandatory,help,example[f.key],f.type==='date'?'date':'text',choices);
    fields.push(descriptions&&choices.every(k=>k!==words.label(f.options[k]))?{...item,choicesExplained:true}:item);
    pairs.push([f.key,key]);
   }
   const api={spec,catalog,preview,rule,pairs,words};
   return {...base,fields,numbered:!!number,help:rule.help,[source]:api};
  }catch(e){
   return {...base,blocked:'请在原地区编辑器核对模板。'+String(e.message||'').slice(0,150)};
  }
 }
 function register(catalog,words,prefs,preview,rules){
  return Array.from(catalog.templates.values(),spec=>describe(catalog,words,prefs,preview,rules,spec));
 }
 function adapter(t){
  const a=t[source];
  need(a&&t.id==='region/'+a.spec.id&&t.version===version&&!t.blocked&&t.manualOnly&&!t.series,
   '请重新选择该地区模板，核对字段和文号。');
  return a;
 }
 function readback(t,text,expected){
  const {catalog,spec}=adapter(t),again=catalog.open(text);
  need(again.spec===spec&&spec.keys.every(k=>again.values[k]===expected[k]),
   '该地区模板保存后字段有变化。请先在原编辑器核对。');
 }
 function prepare(t,v,number){
  const {catalog,spec,rule,pairs}=adapter(t);
  need(t.numbered||!number,'该地区模板不使用公文编号。');
  const values=Object.fromEntries(pairs.map(([k,f])=>[k,f==='docNo'?number||'':v[f]??'']));
  catalog.check(spec,values);
  for(const [i,[k]] of pairs.entries()){
   const f=t.fields[i+1];
   if(f.required)need(values[k].trim(),'缺少必填项：'+f.label);
  }
  rule.validate(Object.freeze(values));
  const text=catalog.save(spec,values);
  readback(t,text,values);
  const d=JSON.parse(text);
  return {d,m:{values}};
 }
 // A hidden, transient copy of the actual page styles supports page and font
 // checks. Never touch the selected template, draft buffer or visible preview.
 function inspect(api,values,model){
  const wrap=document.createElement('div');
  wrap.setAttribute('aria-hidden','true');wrap.inert=true;
  wrap.style.cssText='position:fixed;left:-5000px;top:0;width:1200px;height:1200px;overflow:hidden;visibility:hidden;pointer-events:none';
  const layer=wrap.attachShadow({mode:'closed'});
  const style=document.getElementById('laRegionShell').content.querySelector('style');
  const region=document.createElement('div'),pages=document.createElement('div');
  region.className='viewport';pages.id='laR-pages';region.append(pages);
  layer.append(style.cloneNode(true),region);
  try{
   document.body.append(wrap);
   const view=api.preview(pages).show(api.spec,values,model);
   need(pages.firstElementChild?.offsetWidth>0&&!view.overflow,'该稿件超出版心或无法检查分页，请转到地区文书核对。');
   need(!view.absent.length,'请在地区编辑器核实缺少的字体或字形：'+view.absent.join('、'));
  }finally{wrap.remove()}
 }
 async function output(t,v,number){
  const api=adapter(t),{d,m}=prepare(t,v,number);
  if(document.fonts)await document.fonts.ready;
  const model=api.spec.plan(m.values);
  need(!model.issues?.length,'原模板检查未通过，请核对语言和必填项。');
  inspect(api,m.values,model);
  const blob=await api.spec.word(m.values);
  return {blob,draft:d,model:m};
 }
 function verify(t,draft,model,full,norm){
  const api=adapter(t),parts=api.rule.probes(model.values);
  need(Array.isArray(parts)&&parts.length>=2,'缺少可比对的原文。');
  let checks=0;
  for(const s of parts){
   need(typeof s==='string','该文书的核对内容无效。');
   for(const line of s.split(/\r?\n/)){
    const probe=norm(line);if(!probe)continue;
    need(full.includes(probe),'未在地区 Word 副本中读回完整内容，请在原文书中核对。');checks++;
   }
  }
  need(checks>=2,'可核对内容不足，请改用原地区编辑器。');
  return true;
 }
 globalThis.letterBatchRegional=Object.freeze({register,prepare,output,verify,readback});
})();
