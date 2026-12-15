// The full editor and the Word pane render the same form. Unselected
// audience fields live in this window only and never enter a generated file.
function issueEditor(root,{changed,prepare,action}){
 const api=issueDrafts,el=(tag,cls='',text='')=>{
  const node=document.createElement(tag);node.className=cls;node.textContent=text;return node;
 };
 const line=(cls,text)=>el('p',cls,text);
 const btn=(label,cls='')=>{const b=el('button',cls,label);b.type='button';return b};
 const form=el('div','issueForm'),common=el('div','issueCommon'),switcher=el('div','issueModes'),
  tip=line('issueTip',''),fields=el('div','issueFields'),preview=el('div','issuePreview'),
  note=line('issueStatus',''),run=btn(action,'primary'),clear=btn('另起事项','issueClear');
 const top=el('div','issueBar'),commands=el('div','issueSubmit');
 const defaults=()=>({date:letterTools.today(),stem:letterTools.defaults().stem,salutation:'尊敬的各位业主'});
 let mode='developer',values=defaults(),ask=false,sequence=0,inflight=false;
 const roles=new Map();
 preview.setAttribute('aria-label','拟稿内容');preview.tabIndex=0;
 switcher.setAttribute('role','group');switcher.setAttribute('aria-label','选择接收对象');
 note.setAttribute('role','status');
 top.append(el('strong','','同一事项分对象起草'),clear);
 commands.append(note,run);
 form.append(top,common,switcher,tip,fields,preview,commands,
  line('issueHelp','每次只生成当前对象的草稿。其他输入只留在本窗口，退出前请分别保存。'));
 root.replaceChildren(form);
 function lockProject(){
  const base=defaults();
  const hasDetails=Object.keys(values).some(k=>!['project','topic','date'].includes(k)&&values[k]&&values[k]!==base[k]);
  const project=common.querySelector('[data-issue="project"]');
  project.readOnly=!!(hasDetails&&project.value.trim()&&document.activeElement!==project);
  project.title=project.readOnly?'更换项目请点“另起事项”，以免沿用收件方等信息。':'';
 }
 function refresh(){
  ask=false;clear.textContent='另起事项';sequence++;changed();lockProject();
  try{
   const draft=api.make(mode,values);
   preview.textContent=api.preview(draft);preview.hidden=false;
   note.textContent='核对'+api.modes[mode].kind+'内容后继续。';run.disabled=inflight;
  }catch(e){
   note.textContent=e.message||'请检查填写内容。';
   preview.textContent='';preview.hidden=run.disabled=true;
  }
 }
 function controls(descriptors){
  return descriptors.map(([key,name,length,type='text',optional=false])=>{
   const row=el('label','issueField'),box=el(type==='area'?'textarea':'input');
   if(type==='area'){box.rows=3;row.classList.add('long')}else box.type=type;
   if(type!=='date')box.maxLength=length;
   box.required=!optional;box.autocomplete='off';box.value=values[key]||'';box.dataset.issue=key;
   box.oninput=()=>{values[key]=box.value;refresh()};
   if(key==='project')box.onblur=()=>{if(values.project?.trim())lockProject()};
   row.append(el('span','',name+(optional?'（可选）':'')),box);
   return row;
  });
 }
 function choose(next){
  mode=next;
  for(const [key,node] of roles)node.setAttribute('aria-pressed',String(key===mode));
  tip.textContent=api.modes[mode].tip;
  fields.replaceChildren(...controls(api.modes[mode].fields));
  refresh();
 }
 for(const [key,entry] of Object.entries(api.modes)){
  const b=btn(entry.label);b.dataset.audience=key;b.onclick=()=>choose(key);
  roles.set(key,b);switcher.append(b);
 }
 clear.onclick=()=>{
  if(!ask){
   ask=true;clear.textContent='确认清空';
   note.textContent='将清空本事项的三组输入。已另存或已打开的文稿不受影响。';return;
  }
  values=defaults();common.replaceChildren(...controls(api.common));choose('developer');
  common.querySelector('input').focus();
 };
 run.onclick=async()=>{
  if(inflight)return;
  const ticket=sequence;
  try{
   const draft=api.make(mode,values);
   inflight=run.disabled=true;
   const status=await prepare(draft,mode,()=>ticket===sequence);
   if(ticket===sequence&&status)note.textContent=status;
  }catch(e){if(ticket===sequence)note.textContent=e.message||'请核对当前填写项。'}
  finally{
   inflight=false;
   if(ticket===sequence)run.disabled=false;else refresh();
  }
 };
 common.append(...controls(api.common));choose(mode);
 return {focus:()=>common.querySelector('input:not([readonly])')?.focus(),refresh};
}
