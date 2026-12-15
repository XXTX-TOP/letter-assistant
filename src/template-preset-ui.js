// One entry point for all built-in document types and their typed defaults.
function makePersonalPresets({store,guard}){
 const lib=$('templateLibrary'),d=$('presetDialog'),status=$('presetNote'),name=$('presetName');
 const opts={rows:$('presetRows'),organization:$('presetOrg'),wording:$('presetText')};
 const current=()=>projectUI.active?projectUI.get():getDraft();
 const read=()=>Object.fromEntries(Object.entries(opts).map(([k,x])=>[k,x.checked]));
 prepareTemplateDialog(d);
 const issue=$('issueWindow');let desk;
 prepareTemplateDialog(issue);
 issue.addEventListener('keydown',e=>e.stopPropagation());
 $('issueClose').onclick=()=>issue.close();
 $('startIssue').onclick=()=>{
  if(!guard()||document.body.classList.contains('reading')||!projectUI.readyLogos())return;
  if(!desk)desk=issueEditor($('issueMount'),{
   action:'在编辑器中起草',changed:()=>{},
   prepare(draft){
    if(!guard()||!projectUI.readyLogos()||!ready(true))return '请等当前文件处理完毕。';
    if(draft.version===1){
     photoDrafts.checkWriter('工作联系函');
     if(!canReplace()||!projectUI.choose('工作联系函'))return '已取消，保留当前文稿。';
     restore(draft);revision++;remember();render();
    }else if(!projectUI.openDraft(draft))return '已取消，保留当前文稿。';
    issue.close();
    notify('已打开'+templatePreset.kind(draft)+'。请核对内容并另存，其他对象可回到“我的模板”继续起草。');
   }
  });
  hide();issue.showModal();desk.focus();
 };
 function hide(){lib.close();if(d.open)d.close()}
 function info(){
  const doc=current();
  let text='沿用“'+templatePreset.kind(doc)+'”的版式和字体。';
  if(opts.rows.checked)text+=doc.daily?'保留工种及明细行数，数量和比例重算。':doc.job?'保留各板块名称，清空进度。':'保留适用的明细行数，行内记录清空。';
  if(doc.noticeLogos&&Object.values(doc.noticeLogos).some(v=>typeof v!=='string'))text+=opts.organization.checked?'自定义页眉图片将一同保留。':'自定义页眉图片不会保留，勾选单位信息后可沿用。';
  if(opts.organization.checked)text+='请核对项目和单位，避免跨项目沿用。';
  if(opts.wording.checked)text+='即使未勾选单位信息，文字中的项目、签字、电话及地址仍会保留，请一并核对人名、时间和数字。';
  status.textContent=text;
 }
 $('presetStart').onclick=()=>{
  if(!guard()||document.body.classList.contains('reading')||!projectUI.readyLogos())return;
  const raw=current();
  hide();name.value='';
  name.placeholder='例　常用'+templatePreset.kind(raw);
  opts.rows.checked=true;opts.organization.checked=opts.wording.checked=false;
  opts.wording.parentElement.hidden=!templatePreset.allowsText(raw);
  $('presetKind').textContent=templatePreset.kind(raw);
  $('presetTextLabel').textContent=raw.rect?'保留通用整改依据和要求':raw.sheet?'保留通知称呼、提示和注意事项':'保留标题、正文和结语';
  info();d.showModal();name.focus();
 };
 for(const el of Object.values(opts))el.onchange=info;
 $('presetCancel').onclick=hide;
 d.onkeydown=e=>{e.stopPropagation()};
 const save=async local=>{
  if(!guard())return;
  const buttons=[$('presetStore'),$('presetExport')];
  try{
   const file=templatePreset.create(current(),name.value.trim(),read());
   const bytes=new Blob([JSON.stringify(file,null,2)],{type:'application/json'});
   if(bytes.size>2*1024*1024)throw Error('模板过大，请缩短固定文字。');
   templatePreset.start(JSON.parse(await bytes.text()));
   for(const btn of buttons)btn.disabled=true;
   if(local)await store(file.name,bytes,[templatePreset.kind(file.draft)],'preset');
   else download(bytes,file.name+'.模板.json');
   hide();notify(local?'已存入“我的模板”，当前文稿未改动。':'已生成模板文件。可用“我的模板”在另一台电脑导入。');
  }catch(e){status.textContent=e.message||'保存失败，请确认当前内容和模板名称。'}
  finally{for(const btn of buttons)btn.disabled=false}
 };
 $('presetStore').onclick=()=>save(true);
 $('presetExport').onclick=()=>save(false);
 function open(data){
  if(!guard()||document.body.classList.contains('reading'))return;
  const draft=templatePreset.start(data);
  const warning=templatePreset.reuseWarning(draft,current());
  if(warning&&!confirm(warning+'\n\n是否按模板原文新建？取消将保留当前稿。'))return;
  if(draft.version===1){
   if(!canReplace()||!projectUI.choose('工作联系函'))return;
   restore(draft);revision++;remember();render();
  }else if(!projectUI.openDraft(draft))return;
  notify('已从“'+data.name+'”新建'+templatePreset.kind(draft)+'，请核对项目、日期和固定文字。');
 }
 async function readFile(file){
  if(file.size>2*1024*1024)throw Error('模板文件过大，请选择 2 MB 以内的 .模板.json。');
  let data;
  try{data=JSON.parse(await file.text())}
  catch(_){throw Error('模板文件读取失败，请核对格式。')}
  if(data?.format!==templatePreset.format)throw Error('请选择 .模板.json 文件。普通草稿请用“打开草稿”。');
  return data;
 }
 async function load(file){
  if(!guard())return;
  try{open(await readFile(file))}catch(e){notify(e.message)}
 }
 $('loadPreset').onclick=()=>{hide();$('presetFile').click()};
 $('presetFile').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)load(f)};
 return {load,open,readFile};
}
