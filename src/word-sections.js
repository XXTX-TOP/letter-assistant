// Read current Word section properties. Only fixed labels and parsed numbers
// leave this module. The caller owns package relationships and XML validation.
const wordSections=(()=>{
 const transitional='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
 const strict='http://purl.oclc.org/ooxml/wordprocessingml/main';
 const mc='http://schemas.openxmlformats.org/markup-compatibility/2006';
 const variants=[['default','默认'],['first','首页'],['even','偶数页']];
 const units=new Map([['mm',1440/25.4],['cm',1440/2.54],['in',1440],['pt',20],['pc',240],['pi',240]]);
 const formats=new Map([
  ['decimal','阿拉伯数字'],['upperRoman','大写罗马数字'],['lowerRoman','小写罗马数字'],
  ['upperLetter','大写英文字母'],['lowerLetter','小写英文字母'],['decimalZero','带前导零的数字'],
  ['decimalFullWidth','全角数字'],['chineseCounting','中文数字'],['chineseCountingThousand','中文千位计数'],
  ['chineseLegalSimplified','中文大写数字'],['ideographDigital','中文逐位数字'],['none','不编号']
 ]);
 const grids=new Map([['default','无网格'],['lines','只指定行网格'],['linesAndChars','指定行和字符网格'],
  ['snapToChars','文字对齐字符网格']]);
 const attr=(el,key)=>el?.getAttributeNS(el.namespaceURI,key)??null;
 const kids=(el,key)=>el?Array.from(el.children).filter(c=>c.namespaceURI===el.namespaceURI&&c.localName===key):[];
 function number(raw,measure=false,min=0){
  if(raw===null||raw.length>32)return null;
  const m=/^([+-]?\d+(?:\.\d+)?)(mm|cm|in|pt|pc|pi)?$/.exec(raw.trim());
  if(!m||(!measure&&m[2])||(!m[2]&&m[1].includes('.')))return null;
  const n=Number(m[1])*(units.get(m[2])||1);
  return n>=min&&n<=2147483647?Math.round(n):null;
 }
 function toggle(nodes){
  if(!nodes.length)return false;
  if(nodes.length!==1)return null;
  const raw=attr(nodes[0],'val');
  if(raw===null||/^(1|on|true)$/i.test(raw))return true;
  return /^(0|off|false)$/i.test(raw)?false:null;
 }
 // Visit only current body blocks. Tables, text boxes, deleted paragraphs
 // and historical properties cannot introduce sections here.
 function boundaries(body,ns){
  const entries=[],stack=[body.children[Symbol.iterator]()];
  let final=false;
  while(stack.length&&entries.length<=100){
   const {done,value:node}=stack.at(-1).next();
   if(done){stack.pop();continue}
   if(node.namespaceURI!==ns)continue;
   const name=node.localName;
   if(name==='sectPr'&&stack.length===1){
    entries.push(node);final=true;
   }else if(name==='p'){
    for(const pp of kids(node,'pPr')){
     const section=kids(pp,'sectPr')[0];
     if(section)entries.push(section);
    }
   }else if(['sdt','sdtContent','customXml','ins','moveTo'].includes(name)){
    stack.push(node.children[Symbol.iterator]());
   }
  }
  if(!final)entries.push(null);
  return entries;
 }
 // Only the command counts. Never interpret field results, switches or URLs.
 function fields(root,ns,depth=0){
  const count={PAGE:0,NUMPAGES:0,SECTIONPAGES:0},open=[];
  let uncertain=false;
  function add(raw){
   const m=/^(PAGE|NUMPAGES|SECTIONPAGES)(?=\s|\\|$)/i.exec(raw);
   if(m)count[m[1].toUpperCase()]++;
  }
  const stack=[root.children[Symbol.iterator]()];
  while(stack.length){
   const {done,value:node}=stack.at(-1).next();
   if(done){stack.pop();continue}
   const name=node.localName;
   if(node.namespaceURI===mc&&name==='AlternateContent'){
    // Word often writes identical page counters twice, once for DrawingML
    // and once for legacy VML. Only count a command when every alternative,
    // including the fallback, independently declares the same set of fields.
    if(!['fldSimple','fldChar','instrText'].some(k=>node.getElementsByTagNameNS(ns,k).length))continue;
    const branches=[...node.children];
    if(depth>=6||open.length||branches.length<2||branches.length>16||
      branches.some((child,i)=>child.namespaceURI!==mc||child.localName!==(i===branches.length-1?'Fallback':'Choice'))){
     uncertain=true;continue;
    }
    const parsed=branches.map(child=>fields(child,ns,depth+1)),first=parsed[0];
    if(parsed.some(p=>p.uncertain||p.summary!==first.summary)){uncertain=true;continue}
    for(const key of Object.keys(count))count[key]+=first.count[key];
    continue;
   }
   if(node.namespaceURI===ns){
    if(['del','moveFrom','sectPrChange','pPrChange','rPrChange'].includes(name))continue;
    const current=open.at(-1);
    if(name==='fldSimple'){
     const raw=attr(node,'instr');
     if(!raw?.trim())uncertain=true;
     else add(raw.trimStart());
    }else if(name==='fldChar'){
     const action=attr(node,'fldCharType');
     if(action==='begin'){
      if(current&&!current.result&&current.prefix.length<32)current.prefix+=' ';
      open.push({prefix:'',result:false});
     }else if(action==='end'&&current){
      if(!current.prefix)uncertain=true;
      add(open.pop().prefix);
     }else if(action==='separate'&&current&&!current.result)current.result=true;
     else uncertain=true;
    }else if(name==='instrText'){
     if(!current||current.result)uncertain=true;
     else if(current.prefix.length<32){
      const part=current.prefix?node.textContent:node.textContent.trimStart();
      current.prefix+=part.slice(0,32-current.prefix.length);
     }
    }
   }
   if(node.children.length)stack.push(node.children[Symbol.iterator]());
  }
  const found=Object.entries(count).filter(([,n])=>n).map(([key,n])=>key+' × '+n);
  return {count,summary:found.join('、')||'未检出页码域',uncertain:uncertain||open.length>0};
 }
 function inspect(doc,settings,resolve){
  const root=doc?.documentElement,ns=root?.namespaceURI;
  const body=kids(root,'body')[0];
  if(![strict,transitional].includes(ns)||root.localName!=='document'||!body)throw Error('无法核对 Word 正文分节。');
  const rel=ns===strict?'http://purl.oclc.org/ooxml/officeDocument/relationships':
   'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const config=settings?.documentElement;
  const even=settings==null?false:config?.namespaceURI===ns&&config.localName==='settings'?
   toggle(kids(config,'evenAndOddHeaders')):null;
  const cache=new Map(),history=new Map(),summaries=new WeakMap();
  function read(reference,kind){
   const id=reference.getAttributeNS(rel,'id');
   if(!id||id.length>255||/[\s:/\\]/.test(id))return null;
   const key=kind+':'+id;
   if(!cache.has(key)){
    let value=null;
    try{
     const part=resolve(id,kind)?.documentElement;
     if(part?.namespaceURI===ns&&part.localName===(kind==='header'?'hdr':'ftr')){
      if(!summaries.has(part))summaries.set(part,fields(part,ns));
      value=summaries.get(part);
     }
    }catch{} // Relation errors may include a document path. Do not expose them.
    cache.set(key,value);
   }
   return cache.get(key);
  }
  const entries=boundaries(body,ns);
  const sections=entries.slice(0,100).map((section,i)=>{
   const index=i+1,rows=[],warnings=[];
   const row=(label,value)=>rows.push({label,value});
   const one=key=>{
    const nodes=kids(section,key);
    if(nodes.length>1){warnings.push('存在重复的节属性，设置待核。');return null}
    return nodes[0];
   };
   const size=one('pgSz'),margin=one('pgMar'),grid=one('docGrid'),numbering=one('pgNumType');
   const box={w:number(attr(size,'w'),true,1),h:number(attr(size,'h'),true,1),
    l:number(attr(margin,'left'),true),r:number(attr(margin,'right'),true),
    t:number(attr(margin,'top'),true,-2147483648),b:number(attr(margin,'bottom'),true,-2147483648),
    header:number(attr(margin,'header'),true),footer:number(attr(margin,'footer'),true)};
   if(!section)warnings.push('末节未单列节属性，纸张和页边距待核。');
   else if(Object.values(box).includes(null))warnings.push('纸张、页边距或页眉页脚距离未完整指定或数值异常。');
   const orientation=attr(size,'orient');
   row('纸张方向',!size?'未单列':orientation===null?'纵向（默认）':orientation==='portrait'?'纵向':orientation==='landscape'?'横向':'待核');
   if(orientation!==null&&!['portrait','landscape'].includes(orientation))warnings.push('纸张方向设置异常。');
   else if(box.w&&box.h&&box.w!==box.h&&(box.w>box.h)!==(orientation==='landscape'))warnings.push('纸张宽高与方向设置不符，请核对打印方向。');
   const gridType=grids.get(attr(grid,'type')??'default');
   const details=[grid?gridType||'类型待核':'未单列'];
   if(grid&&!gridType)warnings.push('网格类型待核。');
   for(const [key,label,unit] of [['linePitch','行距',' 磅'],['charSpace','字符间距原值','']]){
    if(attr(grid,key)===null)continue;
    const n=number(attr(grid,key),false,key==='linePitch'?1:-2147483648);
    if(n===null)warnings.push('网格参数异常。');
    details.push(label+' '+(n===null?'待核':(unit?n/20:n)+unit));
   }
   row('文档网格',details.join('，'));
   const raw=attr(numbering,'start'),start=number(raw);
   const fmt=attr(numbering,'fmt'),format=formats.get(fmt);
   row('页码起始',raw===null?(i?'续前节':'默认从 1 开始'):start===null?'待核':'从 '+start+' 开始');
   row('页码格式',fmt===null?'阿拉伯数字（默认）':format||'其他格式，待核');
   if(raw!==null&&start===null||fmt!==null&&!format)warnings.push('页码起始或格式待核。');
   const first=toggle(kids(section,'titlePg'));
   const state=v=>v===null?'待核':v?'开启':'关闭';
   row('首页不同',state(first));row('奇偶页不同',state(even));
   if(first===null||even===null)warnings.push('首页或奇偶页设置异常。');
   for(const [kind,name] of [['header','页眉'],['footer','页脚']]){
    const refs=kids(section,kind+'Reference');
    const invalid=refs.some(r=>!variants.some(([type])=>attr(r,'type')===type));
    if(invalid)warnings.push(name+'引用类别不明，不能确认继承。');
    for(const [type,caption] of variants){
     const label=caption+name,links=refs.filter(r=>attr(r,'type')===type);
     // Explicit but unusable references break the inheritance chain.
     if(links.length||invalid)history.set(label,{index,part:links.length===1?read(links[0],kind):null});
     const origin=history.get(label);
     const enabled=type==='first'?first:type==='even'?even:true;
     const suffix=enabled===true?'':enabled===false?'（未启用）':'（开关待核）';
     let value='未指定';
     if(origin){
      const source=origin.index===index?'本节指定':'沿用第 '+origin.index+' 节';
      if(!origin.part){
       value=(origin.index===index?'本节':'第 '+origin.index+' 节')+'引用待核';
       warnings.push(label+'引用重复、失效或部件不可读，待核。');
      }else{
       value=source+'，'+origin.part.summary;
       if(origin.part.uncertain){
        value+='（域待核）';
        warnings.push(label+'含不完整域或兼容分支，需在 Word 中核对。');
       }
      }
     }
     row(label,value+suffix);
    }
   }
   return {index,box,rows,warnings:[...new Set(warnings)]};
  });
  return {sections,truncated:entries.length>100};
 }
 return {inspect};
})();
