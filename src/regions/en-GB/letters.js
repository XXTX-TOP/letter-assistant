// UK service correspondence. Keep UI translations separate from the language of the letter.
const letterGB = (() => {
  'use strict';
  const locale = 'en-GB';
  const fonts = ['Arial', 'Liberation Sans', 'Noto Sans', 'DejaVu Sans'];
  const templates = {
    reply: {title:['Reply to an enquiry','咨询答复函'], sections:[
      ['answer','Our answer','答复内容'], ['detail','What we found','核查情况'], ['action','What happens next','后续安排']]},
    notice: {title:['Service notice','服务通知函'], sections:[
      ['change','What is changing','变更事项'], ['when','When and where','时间和地点'], ['action','What you need to do','收件人需要做什么']]},
    decision: {title:['Decision letter','决定函'], sections:[
      ['outcome','Our decision','决定内容'], ['reasons','Why we made this decision','决定理由'],
      ['action','What happens next','后续安排'], ['review','If you disagree','复核方式和时限（按实际政策填写）']]}
  };
  const common = [
    ['sender','Service or organisation','发函机构'], ['returnAddress','Return address','回邮地址'],
    ['contact','How to get in touch','联系方式'], ['date','Letter date','发函日期'],
    ['reference','Reference','参考号'], ['recipient','Recipient','收件人'],
    ['address','House number and street','门牌和街道'], ['town','Post town','邮镇'], ['postcode','Postcode','邮编'],
    ['name','Name after “Dear”','称呼（不含 Dear）'], ['subject','Subject','主题']
  ];
  function fields(kind) {
    if (!Object.hasOwn(templates,kind)) throw Error('Unknown UK letter type');
    return [...common, ...templates[kind].sections, ['signer','Sender’s name or team','署名人或团队']];
  }
  function create(kind, now = new Date()) {
    const values = Object.fromEntries(fields(kind).map(([k])=>[k,'']));
    values.date = [now.getFullYear(),now.getMonth()+1,now.getDate()].map(v=>String(v).padStart(2,'0')).join('-');
    return {kind,values};
  }
  function date(s) {
    const d = new Date(s+'T00:00:00Z');
    if (!/^\d{4}-\d\d-\d\d$/.test(s) || !Number.isFinite(+d) || d.toISOString().slice(0,10)!==s)
      throw Error('Invalid letter date');
    return d.toLocaleDateString(locale,{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  }
  function fontFor(names) {
    const name = fonts.find(f=>names.includes(f));
    if (!name) throw Error('No supported sans-serif font. Install Arial, Liberation Sans, Noto Sans or DejaVu Sans.');
    return name;
  }
  // Produce the same ordered blocks for print and editable Word. No implicit decision or deadline.
  function blocks({kind,values}, preview=false) {
    const v = {};
    for (const [key,label] of fields(kind)) {
      const s = values[key];
      if (typeof s !== 'string' || /[\u0000-\u0009\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Cs}]/u.test(s))
        throw Error('Invalid character in '+label);
      if (!s.trim() && !preview) throw Error('Complete '+label);
      v[key]=s.trim().replace(/\r\n?/g,'\n');
    }
    const rows=[];
    function add(style,text) {
      for (const line of text.split('\n')) if (line.trim()) rows.push({style,text:line});
    }
    add('Sender',v.sender);
    add('Address',v.returnAddress);
    add('EndBlock',v.contact);
    add('Address',v.recipient);
    add('Address',v.address);
    add('Address',v.town.toUpperCase());
    add('EndBlock',v.postcode.toUpperCase());
    if (v.date) add('Normal',date(v.date));
    if (v.reference) add('Normal','Please quote '+v.reference+' when you contact us.');
    if (v.name) add('Greeting','Dear '+v.name);
    add('Heading1',v.subject);
    for (const [key,title] of templates[kind].sections) {
      if (key==='review' && !v.review && preview) continue;
      if (key!==templates[kind].sections[0][0]) add('Heading2',title);
      add('Normal',v[key]);
    }
    add('Greeting','Yours sincerely,');
    add('Normal',v.signer);
    return rows;
  }
  const styles = {
    Normal:[12,0,7], Sender:[15,0,3,true,true], Address:[12,0,0,false,true],
    EndBlock:[12,0,8], Greeting:[12,4,5,false,true],
    Heading1:[18,5,7,true,true,0], Heading2:[14,5,4,true,true,1]
  };
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  function parts(draft,font) {
    const rows=blocks(draft);
    fontFor([font]);
    const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const r='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const pkg='http://schemas.openxmlformats.org/package/2006';
    const rels=items=>xml+'<Relationships xmlns="'+pkg+'/relationships">'+items.map(([type,target],i)=>
      `<Relationship Id="rId${i+1}" Type="${type}" Target="${target}"/>`).join('')+'</Relationships>';
    const types={'word/document.xml':'document.main','word/styles.xml':'styles','word/footer1.xml':'footer'};
    const manifest=xml+`<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>`+
      Object.entries(types).map(([part,t])=>`<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${t}+xml"/>`).join('')+'</Types>';
    const properties=xml+`<cp:coreProperties xmlns:cp="${pkg}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escape(draft.values.subject)}</dc:title><dc:language>en-GB</dc:language></cp:coreProperties>`;
    const styleXML=Object.entries(styles).map(([id,[size,before,after,bold,keep,level]])=>{
      const name=level===undefined?id:'heading '+(level+1);
      return `<w:style w:type="paragraph" w:styleId="${id}"${id==='Normal'?' w:default="1"':''}><w:name w:val="${name}"/>`+
        (id==='Normal'?'':'<w:basedOn w:val="Normal"/>')+'<w:next w:val="Normal"/><w:qFormat/><w:pPr>'+
        (keep?'<w:keepNext/><w:keepLines/>':'')+`<w:widowControl/><w:spacing w:before="${20*before}" w:after="${20*after}" w:line="288" w:lineRule="auto"/><w:jc w:val="left"/>`+
        (level===undefined?'':`<w:outlineLvl w:val="${level}"/>`)+
        `</w:pPr><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${bold?'<w:b/>':''}<w:sz w:val="${size*2}"/><w:lang w:val="en-GB"/></w:rPr></w:style>`;
    }).join('');
    const content=rows.map(({style,text})=>`<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${escape(text)}</w:t></w:r></w:p>`).join('');
    const sect='<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1247" w:bottom="1134" w:left="1247" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>';
    const page=key=>`<w:fldSimple w:instr="${key}" w:dirty="true"><w:r><w:t>1</w:t></w:r></w:fldSimple>`;
    const footer=xml+`<w:ftr xmlns:w="${w}"><w:p><w:r><w:t xml:space="preserve">Page </w:t></w:r>${page('PAGE')}<w:r><w:t xml:space="preserve"> of </w:t></w:r>${page('NUMPAGES')}</w:p></w:ftr>`;
    return [
      ['[Content_Types].xml',manifest],['_rels/.rels',rels([[r+'/officeDocument','word/document.xml'],[pkg+'/relationships/metadata/core-properties','docProps/core.xml']])],
      ['docProps/core.xml',properties],['word/_rels/document.xml.rels',rels([[r+'/styles','styles.xml'],[r+'/footer','footer1.xml']])],
      ['word/styles.xml',xml+`<w:styles xmlns:w="${w}">${styleXML}</w:styles>`],['word/footer1.xml',footer],
      ['word/document.xml',xml+`<w:document xmlns:w="${w}" xmlns:r="${r}"><w:body>${content}${sect}</w:body></w:document>`]
    ];
  }
  return {locale,templates,fields,create,blocks,styles,fonts,fontFor,parts};
})();
if (typeof module!=='undefined') module.exports=letterGB;
