// Independent English (Singapore) pack. No external assets or agency identifiers.
const letterEnSG = (() => {
  const locale = 'en-SG';
  const fonts = ['Arial', 'Liberation Sans', 'Noto Sans'];
  const templates = {
    letter: 'Letter', notification: 'Notification', certificate: 'Certificate of participation'
  };
  // Key, label, control, optional. Store dates and postcodes as strings.
  const issuer = ['issuer', 'Issuing organisation'];
  const issued = ['issued', 'Date of issue', 'date'];
  const contact = ['contact', 'How to get help', 'textarea'];
  const fields = {
    letter: [issuer, issued, ['reference','Reference','text',true], ['name','Recipient'],
      ['street','Block and street'], ['unit','Unit and building','text',true],
      ['postcode','Singapore postal code'], ['greeting','Greeting'], ['subject','Subject'],
      ['body','Message','textarea'], contact, ['closing','Closing'], ['sender','Name or team']],
    notification: [issuer, issued, ['subject','What is changing?'], ['audience','Who is affected?'],
      ['when','When?'], ['where','Where?'], ['body','What you need to know','textarea'],
      ['action','What you can do','textarea'], contact],
    certificate: [issuer, issued, ['name','Participant'], ['programme','Programme'],
      ['event','Date of participation','date'], ['where','Venue'], ['detail','Activity','textarea',true],
      ['reference','Reference','text',true]]
  };
  function schema(kind) {
    if (!Object.hasOwn(fields,kind)) throw Error('Choose a supported template.');
    return fields[kind].map(([key,label,type='text',optional=false]) =>
      ({key,label,type,required:!optional}));
  }
  function date(value) {
    if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) return '';
    const d = new Date(value+'T00:00:00Z');
    if (!Number.isFinite(+d) || d.toISOString().slice(0,10)!==value) return '';
    return new Intl.DateTimeFormat('en-GB',{
      day:'numeric',month:'long',year:'numeric',timeZone:'UTC'
    }).format(d);
  }
  function read(kind, values) {
    const data = {}, errors = {};
    for (const {key,label,type,required} of schema(kind)) {
      const raw = values?.[key] ?? '';
      if (typeof raw !== 'string' || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Cs}]/u.test(raw)
          || (type!=='textarea' && /[\r\n\u2028\u2029]/u.test(raw))) {
        errors[key]='Enter valid text for '+label.toLowerCase()+'.';
        continue;
      }
      const value=raw.trim().replace(/\r\n?|[\u2028\u2029]/g,'\n');
      if (!value && required) errors[key]='Complete this field.';
      if (value && type==='date' && !date(value)) errors[key]='Enter a valid date.';
      if (key==='postcode' && !/^\d{6}$/.test(value)) errors[key]='Enter all six digits, including any leading zero.';
      data[key]=type==='date'?date(value):value;
    }
    return {data,errors};
  }
  const styles = {
    issuer:[13,true,14], title:[20,true,12], recipient:[24,true,10],
    sub:[14,true,5], meta:[11,false,7], line:[12,false,0], body:[12,false,9]
  };
  function compose(kind, values) {
    const {data:d,errors}=read(kind,values);
    const blocks=[];
    function add(text, style='body', keep=false) {
      if (!text) return;
      const [size,bold,gap]=styles[style];
      const lines=text.split('\n');
      lines.forEach((s,i)=>blocks.push({text:s,size,bold,gap,style,keep:keep || (i+1<lines.length && style==='line'),
        centre:kind==='certificate'}));
    }
    const ref=d.reference?'Reference '+d.reference:'';
    add(d.issuer,'issuer',true);
    if (kind==='certificate') {
      add(templates.certificate,'title',true);
      add('Presented to','body',true);
      add(d.name,'recipient',true);
      add('for taking part in','body',true);
      add(d.programme,'sub',true);
      add([d.event,d.where].filter(Boolean).join(' · '));
      add(d.detail);
      if (d.issued) add('Issued on '+d.issued,'meta',!!ref);
      add(ref,'meta');
    } else {
      add(d.issued,'meta',true);
      if (kind==='letter') {
        add(ref,'meta',true);
        add(d.name,'line',true);
        add(d.street,'line',true);
        add(d.unit,'line',true);
        if (d.postcode) add('Singapore '+d.postcode,'body',true);
        add(d.greeting,'body',true);
        add(d.subject,'title',true);
        add(d.body);
        add(d.contact,'body',true);
        add(d.closing,'line',true);
        add(d.sender);
      } else {
        add(d.subject,'title',true);
        for (const [label,key] of [['Who','audience'],['When','when'],['Where','where']]) {
          if (d[key]) add(label+'  '+d[key],'body',true);
        }
        add(d.body);
        add('What you can do','sub',true);
        add(d.action);
        add('Get help','sub',true);
        add(d.contact);
      }
    }
    return {locale,kind,blocks,errors};
  }
  const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const r='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  function docx(kind,values,packParts,font=fonts[0]) {
    if (typeof packParts!=='function') throw Error('The Word export component is unavailable.');
    if (!fonts.includes(font)) throw Error('Choose a supported font.');
    const {blocks,errors}=compose(kind,values);
    if (Object.keys(errors).length) throw Error('Check the highlighted fields before exporting.');
    const paras=blocks.map(b=>`<w:p><w:pPr>${b.keep?'<w:keepNext/>':''}<w:widowControl/>
      <w:spacing w:after="${20*b.gap}" w:line="312" w:lineRule="auto"/>
      <w:jc w:val="${b.centre?'center':'left'}"/></w:pPr><w:r><w:rPr>
      <w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>${b.bold?'<w:b/>':''}
      <w:color w:val="${b.bold?'174D51':'172732'}"/><w:sz w:val="${2*b.size}"/>
      <w:lang w:val="en-GB"/></w:rPr><w:t xml:space="preserve">${xml(b.text)}</w:t></w:r></w:p>`).join('');
    return packParts([
      ['[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
      ['_rels/.rels',`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${r}/officeDocument" Target="word/document.xml"/></Relationships>`],
      ['word/document.xml',`<w:document xmlns:w="${w}"><w:body>${paras}<w:sectPr>
        <w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1247" w:right="1247" w:bottom="1247" w:left="1247" w:header="567" w:footer="567" w:gutter="0"/>
        </w:sectPr></w:body></w:document>`]
    ]);
  }
  // Explicit examples only. New documents are blank.
  function sample(kind) {
    schema(kind);
    const common={issuer:'Sample only · Example Grove Community Centre',issued:'2027-02-04',
      contact:'If you need help, email the centre at help@example.org.'};
    if (kind==='letter') return {...common,reference:'EG/007',name:'The resident',
      street:'Block 8 Example Grove',unit:'#03-07',postcode:'012345',greeting:'Dear resident,',
      subject:'Choose a time for your window inspection',
      body:'We plan to check your window fittings on 12 February 2027. The visit takes about 20 minutes.\nPlease email us by 9 February to choose a morning or afternoon visit. If neither works for you, suggest another day.',
      closing:'Yours faithfully,',sender:'Resident services team'};
    if (kind==='notification') return {...common,subject:'Use the garden entrance during repairs',
      audience:'Visitors to the centre',when:'8 February 2027, 9am to 3:30pm',where:'Main entrance, Example Grove Community Centre',
      body:'We will replace the damaged tiles at the main entrance. The centre will stay open.',
      action:'Follow the signs to the garden entrance. The path is step-free.'};
    return {issuer:common.issuer,issued:common.issued,name:'Alex Example',programme:'Neighbourhood repair workshop',
      event:'2027-02-03',where:'Example Grove Community Centre',detail:'Repairing small household items',reference:'EG/P/003'};
  }
  return Object.freeze({locale,templates:Object.freeze(templates),fonts:Object.freeze(fonts),date,schema,compose,docx,sample});
})();
if (typeof module!=='undefined') module.exports=letterEnSG;
