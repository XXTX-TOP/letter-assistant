'use strict';
// Synthetic Word body and optional Flat OPC settings. Execute on the hosted
// test's loaded Word pane, without inserting a document or calling Word APIs.
module.exports=async function(page){
 await page.evaluate(()=>{
  const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const pkg='http://schemas.microsoft.com/office/2006/xmlPackage';
  const check=(ok,reason)=>{if(!ok)throw Error('Word recognition: '+reason)};
  const run=(s,bold=false)=>'<w:r>'+(bold?'<w:rPr><w:b/></w:rPr>':'')+'<w:t>'+s+'</w:t></w:r>';
  const para=inner=>'<w:p>'+inner+'</w:p>',p=s=>para(run(s)),br='<w:r><w:br/></w:r>';
  const row=cols=>'<w:tr>'+cols.map(c=>'<w:tc>'+c+'</w:tc>').join('')+'</w:tr>';
  const address='示例协作单位';
  const issued='2025 年 2 月 23 日',code='ABC/Q-2024-07-008';
  const meta=para(run('文号：',true)+run(code)+run(' 紧急程度：☑普通 发文日期：',true)+run(issued));
  const issuer=row([p('发文部门'),p('示例公司'),p('经办人'),p('示例经办'),p('签发'),p('已签发示例')]);
  const recipient=items=>row([p('收文部门'),items,p('经办人'),p('示例接收'),p('签收'),p('已签收示例')]);
  const build=({header=meta,cell=p(address),greeting=p('主送：'+address+'：'),content='',extra='' }={})=>
   p('工作联系函')+header+'<w:tbl>'+issuer+recipient(cell)+extra+'</w:tbl>'+p('主题：示例标题')+
   '<w:p/><w:p/>'+greeting+p('请核对现场记录。')+content+
   para(run('示例公司')+br+run('第一分公司'))+p('2025-02-26')+'<w:p/>'.repeat(12);
  function inspect(body,protect=false){
   const documentXml='<w:document xmlns:w="'+w+'"><w:body>'+body+'</w:body></w:document>';
   const xml=new DOMParser().parseFromString(documentXml,'application/xml');
   const host=Array.from(xml.getElementsByTagNameNS(w,'p'),n=>Array.from(n.getElementsByTagName('*'),e=>
    e.localName==='t'?e.textContent:e.localName==='br'?'\v':'').join(''));
   const part=(name,content)=>'<pkg:part pkg:name="/word/'+name+'.xml"><pkg:xmlData>'+content+'</pkg:xmlData></pkg:part>';
   const source=protect?'<pkg:package xmlns:pkg="'+pkg+'">'+part('document',documentXml)+
    part('settings','<w:settings xmlns:w="'+w+'"><w:documentProtection w:enforcement="1"/></w:settings>')+'</pkg:package>':documentXml;
   return letterWordTemplates.originalFields(source,host);
  }
  const {fields,anchors}=inspect(build());
  const find=label=>fields.find(f=>f.label===label);
  check(find('文件编号')?.value===code&&find('发文时间')?.value===issued,'code and issue date across formatted labels');
  const pair=find('收文单位');
  check(pair?.targets.length===2&&pair.value===address&&pair.targets[0].index!==pair.targets[1].index&&!pair.targets[1].full,'one exact, linked recipient');
  check(anchors.length===2&&pair.targets.every(t=>anchors.some(a=>a.index===t.index&&a.text===t.text)),'both recipient references must be checked');
  check(fields.filter(f=>f.label==='落款日期').length===1&&find('落款日期').value==='2025-02-26'&&find('署名 2')?.value==='第一分公司','signature and trailing blanks');
  check(!fields.some(f=>f.value.includes('已签')),'signature cell');
  const noAddress=opt=>!inspect(build(opt)).fields.some(f=>['收文单位','主送称谓'].includes(f.label));
  check(noAddress({greeting:''}),'first body paragraph became a greeting');
  check(noAddress({extra:recipient(p(address))})&&noAddress({cell:p(address)+p(address)}),'duplicate table addressee');
  check(noAddress({content:p('致：'+address)})&&noAddress({cell:p('另一示例单位')}),'duplicate or conflicting addressee');
  check(noAddress({cell:para(run('示例',true)+run('协作单位'))}),'mixed formatting caused partial recipient update');
  check(noAddress({cell:para('<w:ins>'+run(address)+'</w:ins>')}),'tracked recipient caused partial update');
  const malformed=inspect(build({header:meta.replace(issued,'2025.2.231')})).fields;
  check(!malformed.some(f=>f.label==='发文时间'),'partial date');
  check(!inspect(build({header:meta+meta})).fields.some(f=>f.value===code),'duplicate metadata');
  const unsafe=para(run('保护甲',true)+run('保护乙'))+para(run('保护丙')+'<w:r><w:drawing/></w:r>')+
   para(run('保护丁')+'<w:r><w:br w:type="page"/></w:r>')+para('<w:fldSimple>'+run('保护戊')+'</w:fldSimple>')+
   para('<w:del>'+run('保护己')+'</w:del>')+para('<w:pPr><w:pPrChange/></w:pPr>'+run('保护庚'));
  check(!inspect(build({content:unsafe})).fields.some(f=>f.value.includes('保护')),'unsafe replacement range');
  check(!inspect(build(),true).fields.length,'restricted document');
  const safe=letterWordTemplates.originalRangeSafe;
  const root=markup=>new DOMParser().parseFromString('<w:body xmlns:w="'+w+'">'+markup+'</w:body>','application/xml').documentElement;
  check(safe(root(p('正文')),null,'正文',true)&&!safe(root(para(run('正文')+br)),null,'正文',true),'manual break is not a host terminator');
  check(safe(root(p('标题')+para(run('正文',true))),null,null,true)&&
   !safe(root(para(run('正')+run('文',true))),null,null,true),'block formatting changed');
  check(!inspect(build({content:'<w:permStart w:id="1"/>'+p('限制位置')+'<w:permEnd w:id="1"/>'})).fields.length,'permission range');
 });
};
