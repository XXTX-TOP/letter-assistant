'use strict';
// A small parsed package in memory. Use the editor's namespace helpers with
// DOM-shaped fixtures and fail if the report opens a font or an unlinked part.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=key=>fs.readFileSync(path.join(__dirname,'../../src/'+key+'.js'),'utf8');
const {scan}=new Function(source('word-style')+'\n'+source('word-font-report')+'\nreturn wordFontReport;')();
const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const r='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rel='http://schemas.openxmlformats.org/package/2006/relationships';
const types='http://schemas.openxmlformats.org/package/2006/content-types';
const draw='http://schemas.openxmlformats.org/drawingml/2006/main';
const guid='{1E66E4F0-2C57-43A5-BFEC-6071388A3391}';
function el(ns,name,attrs={},children=[],text=''){
 const node={namespaceURI:ns,localName:name,children,textContent:text,
  getAttribute:k=>attrs[k]??null,hasAttribute:k=>Object.hasOwn(attrs,k),
  getAttributeNS:(n,k)=>attrs[n===r?'r:'+k:n===ns?k:'']??null,
  getElementsByTagNameNS:(n,k)=>children.flatMap(c=>[
   ...(c.namespaceURI===n&&c.localName===k?[c]:[]),...c.getElementsByTagNameNS(n,k)
  ])};
 for(const c of children)c.parentNode=node;
 return node;
}
const doc=root=>({documentElement:root,getElementsByTagNameNS:root.getElementsByTagNameNS});
const tag=(name,...children)=>el(w,name,{},children);
const val=(name,value)=>el(w,name,{val:value});
const font=attrs=>el(w,'rFonts',attrs);
const run=(text,...props)=>tag('r',tag('rPr',...props),el(w,'t',{},[],text));
const relation=(Id,kind,Target,overrides={})=>el(rel,'Relationship',{Id,Type:r+'/'+kind,Target,...overrides});
const relationships=(...rows)=>doc(el(rel,'Relationships',{},rows));
const style=(type,styleId,...props)=>el(w,'style',{type,styleId,default:styleId==='Normal'?'1':'0'},props);
const face=(name,...entries)=>el(w,'font',{name},entries);
const embed=(type,id,subsetted='0',fontKey=guid)=>el(w,'embed'+type,{'r:id':id,subsetted,fontKey});
function model(){
 const title=tag('p',tag('pPr',val('pStyle','Headline')),run('标题',font({ascii:'IdleLatin'})));
 const body=tag('p',run('给收件人的正文。'),run('𠀀A',val('rStyle','Em'),font({ascii:'Office Latin'})),
  run('中文混排',font({eastAsia:'正文体'})),run('西文',font({eastAsia:'混用体'})),
  run('加粗',font({eastAsia:'混用体'}),tag('b')),run('  ',font({ascii:'Empty'})),
  run('隐藏',tag('vanish'),font({eastAsia:'Hidden'})),tag('del',run('删除',font({eastAsia:'Deleted'}))));
 const themed=tag('p',run('主题字',font({eastAsiaTheme:'minorEastAsia',eastAsia:'Unused'})));
 const main=doc(tag('document',tag('body',title,body,themed,
  tag('tbl',tag('tr',tag('tc',tag('p',run('表格',font({eastAsia:'表格字'})))))),
  tag('sectPr',el(w,'headerReference',{'r:id':'h1'}),el(w,'footerReference',{'r:id':'f1'})))));
 const xml=new Map([
  ['word/document.xml',main],
  ['word/styles.xml',doc(tag('styles',
   tag('docDefaults',tag('rPrDefault',tag('rPr',font({ascii:'DefaultLatin'})))),
   style('paragraph','Normal',tag('rPr',font({eastAsia:'正文体'}))),
   style('paragraph','BaseTitle',tag('rPr',font({eastAsia:'标题体'}))),
   style('paragraph','Headline',val('basedOn','BaseTitle'),val('name','Heading 1')),
   style('character','BaseEm',tag('rPr',font({eastAsia:'注释体'}))),
   style('character','Em',val('basedOn','BaseEm'),tag('rPr',tag('i'))),
   style('paragraph','Unused',tag('rPr',font({eastAsia:'Unused style'})))))],
  ['word/_rels/document.xml.rels',relationships(relation('ft','fontTable','fontTable.xml'),
   relation('h1','header','header1.xml'),relation('h2','header','header2.xml'),
   relation('f1','footer','footer1.xml'),relation('theme','theme','theme/theme1.xml'))],
  ['word/header1.xml',doc(tag('hdr',tag('p',run('页眉',font({eastAsia:'页眉字'})))))],
  ['word/footer1.xml',doc(tag('ftr',tag('p',run('1'))))],
  ['word/settings.xml',doc(tag('settings',el(w,'themeFontLang',{eastAsia:'zh-CN'})))],
  ['word/theme/theme1.xml',doc(el(draw,'theme',{},[el(draw,'themeElements',{},[el(draw,'fontScheme',{},[
   el(draw,'minorFont',{},[el(draw,'ea',{typeface:''}),el(draw,'font',{script:'Hans',typeface:'主题体'})])
  ])])]))],
  ['word/fontTable.xml',doc(tag('fonts',face('标题体',embed('Regular','a')),
   face('正文体',val('altName','Letter Fang')),face('Letter Fang',embed('Regular','b')),
   face('注释体',embed('Italic','c','true')),face('混用体',embed('Bold','d')),
   face('Unused table',embed('Regular','unlinked'))))],
  ['word/_rels/fontTable.xml.rels',relationships(relation('a','font','fonts/a.odttf'),
   relation('b','font','/word/fonts/b.odttf'),relation('c','font','./fonts/c.odttf'),relation('d','font','fonts/d.odttf'))],
  ['[Content_Types].xml',doc(el(types,'Types',{},[el(types,'Default',{Extension:'odttf',
   ContentType:'application/vnd.openxmlformats-officedocument.obfuscatedFont'})]))]
 ]);
 const pkg={doc:main,paths:[...xml.keys(),'word/header2.xml',...['a','b','c','d'].map(s=>'word/fonts/'+s+'.odttf')],
  headers:new Map([['h1','word/header1.xml'],['h2','word/header2.xml']]),footers:new Map([['f1','word/footer1.xml']]),
  xml:path=>{assert(xml.has(path));return xml.get(path)},resource(){assert.fail('read font bytes')},read(){assert.fail('read raw part')}};
 return {pkg,xml,paras:[{node:title,role:'title'},{node:body,role:'body'}]};
}
(async()=>{
 const m=model(),report=await scan(m),rows=new Map(report.used.map(f=>[f.name,f]));
 assert.equal(report.incomplete,false);
 assert.deepEqual([...rows.keys()],['标题体','正文体','Office Latin','注释体','混用体','主题体','表格字','页眉字','DefaultLatin']);
 assert.deepEqual(rows.get('标题体').roles,['title']);
 assert.equal(rows.get('标题体').embedded,'full');
 assert.deepEqual(rows.get('正文体').scripts,['eastAsia']);
 assert.equal(rows.get('正文体').embedded,'none');
 assert.equal(rows.get('正文体').alternate,'Letter Fang');
 assert.equal(rows.get('正文体').alternateEmbedded,'full');
 assert.deepEqual(rows.get('注释体').faces,['italic']);
 assert.equal(rows.get('注释体').embedded,'subset');
 assert.equal(rows.get('混用体').embedded,'none');
 assert.equal(rows.get('混用体').embeddedFaces.bold,'full');
 assert.deepEqual(rows.get('表格字').roles,['table']);
 assert.deepEqual(rows.get('页眉字').roles,['header']);
 assert.deepEqual(rows.get('DefaultLatin').roles,['footer']);
 assert(!JSON.stringify(report).includes('给收件人的正文'));
 const invalid=model();
 invalid.pkg.paths=invalid.pkg.paths.filter(p=>p!=='word/fonts/b.odttf');
 invalid.xml.set('word/_rels/fontTable.xml.rels',relationships(relation('a','font','fonts/a.odttf',{TargetMode:'External'}),
  relation('b','font','fonts/b.odttf'),relation('c','image','fonts/c.odttf'),relation('d','font','fonts/d.odttf'),
  relation('d','font','fonts/a.odttf')));
 const broken=await scan(invalid.pkg);
 assert(broken.incomplete&&broken.used.every(row=>row.embedded==='none'&&row.alternateEmbedded==='none'&&!Object.keys(row.embeddedFaces).length));
 const damaged=model();
 damaged.xml.set('word/fontTable.xml',doc(tag('fonts',face('标题体',embed('Regular','a','0','bad')))));
 assert.equal((await scan(damaged)).used[0].embedded,'none');
 const mislinked=model(),reads=[];
 mislinked.xml.set('word/_rels/document.xml.rels',relationships(relation('ft','fontTable','fonts/a.odttf'),relation('theme','theme','fonts/b.odttf')));
 mislinked.pkg.xml=path=>{reads.push(path);return mislinked.xml.get(path)};
 assert((await scan(mislinked)).incomplete);
 assert(!reads.some(path=>path.includes('/fonts/')));
 const wrongType=model();
 wrongType.xml.set('[Content_Types].xml',doc(el(types,'Types',{},[el(types,'Default',{Extension:'odttf',ContentType:'image/jpeg'})])));
 const noFont=await scan(wrongType);
 assert(noFont.incomplete&&noFont.used.every(item=>item.embedded==='none'&&item.alternateEmbedded==='none'));
 const controller=new AbortController();controller.abort();
 await assert.rejects(scan(m,{signal:controller.signal}),e=>e.name==='AbortError');
 console.log('Used Word font families, inheritance, linked declarations, fallback, missing parts and cancellation passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
