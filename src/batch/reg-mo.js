// Private to createRegionalEditor, alongside regionalCatalog.
function batchMoRules(spec,prefs){
  if(spec.group!=='MO'||!Object.hasOwn(regionalMO.kinds,spec.id))throw Error('不是已登记的澳门模板。');
  const letter=spec.id==='oficio'||spec.id==='carta';
  const sample={...regionalMO.sample(spec.id),name:['虛構甲','Pessoa Fictícia A']};
  const initial=spec.init(prefs);
  // Always store Chinese as .0 and Portuguese as .1, even when Portuguese is on the left.
  const example=Object.fromEntries(spec.keys.map(key=>{
    const [base,side]=key.split('.');
    const value=side===undefined?sample[base]:sample[base][side];
    return [key,value??initial[key]];
  }));
  const required=spec.fields.filter(f=>!f.required&&f.options&&!Object.hasOwn(f.options,'')).map(f=>f.key);
  function validate(v){
    for(const field of spec.fields){
      const key=field.key,value=v[key];
      if((field.required||required.includes(key))&&!value.trim())throw Error('澳门模板缺少必填项 '+key+'。');
      if(field.options&&!Object.hasOwn(field.options,value))throw Error('澳门模板选项无效 '+key+'。');
      if(/[\t\r\u2028\u2029]/u.test(value))throw Error(key+' 含制表符或不支持的换行，请在单元格内按段换行。');
    }
    const zh=v['body.0'].split('\n'),pt=v['body.1'].split('\n');
    if(zh.length!==pt.length)throw Error('中葡正文段数不一致，请逐段对应。');
    const empty=zh.findIndex((s,i)=>!s.trim()||!pt[i].trim());
    if(empty!==-1)throw Error('中葡正文第 '+(empty+1)+' 段为空，请核对两栏。');
  }
  function probes(v){
    // Word interleaves the two languages by printed line. Cut the source text
    // only at real line boundaries, without probing labels, dates or page numbers.
    const columns=[[],[]],headers=[];
    for(const page of spec.plan(v).pages)for(const row of page.rows)for(const c of row.cells){
      if(c.fixed)columns[c.lang].push(c.text);
      else headers.push(...c.lines);
    }
    const out=[];
    function capture(lines,source){
      const text=source.normalize('NFC').replaceAll('\n','');
      let start=lines.join('').indexOf(text);
      if(start<0)throw Error('澳门版面未完整保留事由或正文，请检查中葡两栏。');
      let end=start+text.length;
      for(const line of lines){
        const part=line.slice(Math.max(0,start),end);
        if(part.trim())out.push(part.trim());
        start-=line.length;
        end-=line.length;
        if(end<=0)break;
      }
    }
    for(const i of [0,1]){
      capture(headers,v['subject.'+i]);
      capture(columns[i],v['body.'+i]);
    }
    return out;
  }
  return {example,required,number:letter?'ref':'',
    help:letter?'中葡正文逐段对应，发函编号请填本单位核定真号，来函编号和来函日期可分别留空。':
      '中葡正文逐段对应，编号和卷宗编号按原稿分填，不作为批量发文字号。',
    validate,probes};
}
