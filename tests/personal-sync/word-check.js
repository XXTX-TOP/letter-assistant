// Loaded only in the isolated WebKit unit, with the production ZIP and Word reader.
async function checkWordTemplate(){
const make=makeDocx(letterTools,{});
const wordNS='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml';
const sample=text=>make.packParts([
 ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
  '<Default Extension="xml" ContentType="application/xml"/>'+
  '<Override PartName="/word/document.xml" ContentType="'+mime+'"/></Types>'],
 ['_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
 ['word/document.xml','<w:document xmlns:w="'+wordNS+'"><w:body><w:p><w:r><w:t>'+text+
  '</w:t></w:r></w:p><w:sectPr/></w:body></w:document>']
]);
const entry={title:'合成模板',type:'word',value:await sample('示例项目 {{区域名称}}')};
const journal=personalJournal.open(filing);
const session=personalSync.open({scope:'a'.repeat(64),store:journal,filing,templates:templatePreset,
 inspectWord:personalContent.wordInspector(wordSource,wordTemplate)});
const expect=async(promise,code)=>{
 try{await promise;throw Error('expected '+code)}catch(e){if(e.code!==code)throw e}
};
await expect(session.save(entry),'consent');
await expect(session.save({...entry,wholeFile:true,value:await sample('无填写项')}),'template');
const saved=await session.save({...entry,wholeFile:true});
await journal.close();
const loaded=await session.restore(saved.id);
if(await filing.digest(entry.value)!==await filing.digest(loaded.value))throw Error('DOTX bytes changed');
const model=await wordSource.open(new File([loaded.value],'合成模板.dotx'),{snapshot:true});
const names=[...wordTemplate.inspect(model).names.keys()];
if(names.length!==1||names[0]!=='区域名称'||filing.database)throw Error('slot mismatch');
await journal.close();
return 'PASS • synthetic DOTX consent, reader, field identity and byte-exact restore';
}
