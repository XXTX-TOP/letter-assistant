// Read declarations only. No package access, element text, revision metadata,
// theme resolution, installed font lookup or pagination calculations.
const wordProvenance=(()=>{
 const namespaces=new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main','http://purl.oclc.org/ooxml/wordprocessingml/main']);
 const root=node=>node?.documentElement||node;
 const isWord=n=>namespaces.has(n?.namespaceURI);
 const get=(n,key='val')=>n?.hasAttributeNS(n.namespaceURI,key)?n.getAttributeNS(n.namespaceURI,key):null;
 const yes=v=>['1','true','on'].includes(v);
 const flag=v=>yes(v)?'开启':['0','false','off'].includes(v)?'关闭':null;
 const printable=v=>v&&v.length<=64&&/^[\p{L}\p{N}_. （）()-]+$/u.test(v)&&!v.includes('..')&&v.trim();
 const indent={left:'左缩进',right:'右缩进',start:'起始缩进',end:'结束缩进',firstLine:'首行缩进',hanging:'悬挂缩进'};
 const switches={keepNext:'与下段同页',keepLines:'段中不分页',pageBreakBefore:'段前分页',widowControl:'孤行控制',
   contextualSpacing:'同样式段落间不加间距',snapToGrid:'对齐网格'};
 const rules={auto:'多倍',exact:'固定值',atLeast:'最小值'};
 const align={start:'起始对齐',end:'结束对齐',left:'左对齐',right:'右对齐',center:'居中',both:'两端对齐',
   distribute:'分散对齐',thaiDistribute:'泰文分散对齐',mediumKashida:'中等拉伸',highKashida:'高度拉伸',lowKashida:'低度拉伸'};
 const amount=(v,divisor,unit)=>{
  if(v.length>24)return null;
  if(/^-?\d+$/.test(v)&&Number.isSafeInteger(+v))return Number((+v/divisor).toFixed(4))+' '+unit;
  // Strict documents may use explicit units instead of integer twips.
  if(divisor===20&&/^-?\d+(?:\.\d+)?(?:mm|cm|in|pt|pc|pi)$/.test(v))return v;
  return null;
 };
 function inspect(doc,styles,limit=250,start=0){
  const base=root(doc),sheet=root(styles);
  if(!isWord(base))throw Error('未找到可核对的 Word 段落。');
  const list=base.localName==='p'?[base]:base.getElementsByTagNameNS(base.namespaceURI,'p');
  const total=list.length,paragraphs=[];
  start=Number.isSafeInteger(start)?Math.max(0,start):0;
  limit=Number.isSafeInteger(limit)?Math.max(1,Math.min(500,limit)):250;
  const cache=new WeakMap(),byId=new Map(),defaults=[],common=new Set(),stop={};
  let remaining=120000;
  // Index only direct children. Nested property-change records cannot
  // supersede current properties. Bound lookups on pathological input.
  function children(n){
   if(!n)return null;
   if(cache.has(n))return cache.get(n);
   const fields=new Map();
   for(let c=n.firstElementChild;c;c=c.nextElementSibling){
    if(--remaining<0)throw stop;
    if(c.namespaceURI===n.namespaceURI)fields.set(c.localName,fields.has(c.localName)?false:c);
   }
   cache.set(n,fields);return fields;
  }
  function child(n,key,notes){
   const value=children(n)?.get(key);
   if(value===false){notes.add('存在重复的 '+key+' 声明，该项待核');return null}
   return value||null;
  }
  let validSheet=isWord(sheet)&&sheet.localName==='styles';
  if(!validSheet)common.add('缺少样式表，继承设置待核');
  else if(sheet.namespaceURI!==base.namespaceURI){
   validSheet=false;common.add('样式表与正文格式不一致，继承设置待核');
  }
  else{
   let count=0;
   for(let n=sheet.firstElementChild;n;n=n.nextElementSibling){
    if(++count>10000){
     byId.clear();defaults.length=0;validSheet=false;common.add('样式表过大，继承设置待核');break;
    }
    if(n.namespaceURI!==sheet.namespaceURI||n.localName!=='style')continue;
    const id=get(n,'styleId');
    if(!id||id.length>255){common.add('样式编号缺失或过长，待核');continue}
    byId.set(id,byId.has(id)?null:n);
    if((get(n,'type')??'paragraph')==='paragraph'&&yes(get(n,'default')))defaults.push(id);
   }
  }
  let defaultP,defaultR;
  try{
   const defs=validSheet?child(sheet,'docDefaults',common):null;
   defaultP=child(child(defs,'pPrDefault',common),'pPr',common);
   defaultR=child(child(defs,'rPrDefault',common),'rPr',common);
  }catch(error){
   if(error!==stop)throw error;
   common.add('默认设置过大，待核');remaining=60000;
  }
  function resolve(ref,kind,notes){
   let id=get(ref);
   const paragraph=kind==='paragraph',label=paragraph?'段落样式':'字符样式';
   if(ref&&!id)notes.add(label+'编号缺失，待核');
   if(!ref&&paragraph&&validSheet){
    if(defaults.length===1)id=defaults[0];
    else notes.add(defaults.length?'默认段落样式重复，待核':'缺少默认段落样式，待核');
   }
   const chain=[],seen=new Set(),style=printable(id)||(!id?'':'未显示的样式');
   while(id){
    if(seen.has(id)){notes.add(label+'存在循环继承，待核');break}
    if(chain.length===32||id.length>255){notes.add(label+'继承过长，待核');break}
    const n=byId.get(id);
    if(!n){notes.add(label+(n===null?'编号重复':'缺失')+'，待核');break}
    if((get(n,'type')??'paragraph')!==kind){notes.add(label+'类型不符，待核');break}
    seen.add(id);
    chain.push({node:n,id:printable(id)||'未显示的样式'});
    const parent=child(n,'basedOn',notes);
    id=get(parent);
    if(parent&&!id)notes.add(label+'缺少基类编号，待核');
   }
   return {style,chain:chain.reverse()};
  }
  function read(p,index){
   // Keep XML ordinals stable but do not disclose superseded formatting.
   for(let n=p.parentElement;n;n=n.parentElement){
    if(--remaining<0)throw stop;
    if(isWord(n)&&/^(?:del|moveFrom|.+Change)$/.test(n.localName))
     return {index,style:'',chain:[],values:[],warnings:['非当前段落，待核']};
   }
   const notes=new Set(common),fields=new Map(),fonts=new Map();
   const one=(n,key)=>child(n,key,notes),direct=one(p,'pPr');
   const {style,chain}=resolve(one(direct,'pStyle'),'paragraph',notes);
   function apply(n,source){
    if(!n)return;
    function put(label,v){if(v!==null)fields.set(label,{label,value:v,source})}
    const ind=one(n,'ind'),space=one(n,'spacing');
    for(const [key,name] of Object.entries(indent)){
     put(name,get(ind,key));put(name+'（字符）',get(ind,key+'Chars'));
    }
    for(const [key,name] of [['before','段前'],['after','段后']]){
     put(name,get(space,key));put(name+'（行）',get(space,key+'Lines'));put(name+'自动间距',get(space,key+'Autospacing'));
    }
    put('行距规则',get(space,'lineRule'));put('行距',get(space,'line'));
    for(const [key,name] of Object.entries(switches)){
     const node=one(n,key);
     if(node)put(name,get(node)??'1');
    }
    const jc=one(n,'jc');
    if(jc)put('对齐方式',get(jc)??'');
    if(one(n,'numPr'))notes.add('编号级别可能另有缩进，待核');
   }
   function face(pr,source,previous){
    const f=one(pr,'rFonts'),name=get(f,'eastAsia'),theme=get(f,'eastAsiaTheme');
    if(name===null&&theme===null)return previous;
    const value=theme!==null?(/^(?:major|minor)(?:EastAsia|Ascii|HAnsi|Bidi)$/.test(theme)?'主题 '+theme:null):printable(name);
    return {value:value||'待核',source,theme:theme!==null};
   }
   apply(defaultP,'文档默认');
   let inherited=face(defaultR,'文档默认');
   for(const {node,id} of chain){
    const source='段落样式 '+id;
    apply(one(node,'pPr'),source);
    inherited=face(one(node,'rPr'),source,inherited);
   }
   apply(direct,'直接设置');
   const rule=fields.get('行距规则')?.value;
   const values=[];
   for(const {label,value:v,source} of fields.values()){
    let value;
    if(label==='行距规则')value=v.length<24&&Object.hasOwn(rules,v)?rules[v]:null;
    else if(label==='对齐方式')value=v.length<24&&Object.hasOwn(align,v)?align[v]:null;
    else if(label==='行距'){
     if(rule==='auto')value=amount(v,240,'倍');
     else if(rule==='exact'||rule==='atLeast')value=amount(v,20,'磅');
     else notes.add('行距规则缺失或无效，单位待核');
    }else if(label.endsWith('（字符）'))value=amount(v,100,'字符');
    else if(label.endsWith('（行）'))value=amount(v,100,'行');
    else if(label.endsWith('缩进')||label==='段前'||label==='段后')value=amount(v,20,'磅');
    else value=flag(v);
    if(!value){notes.add(label+'声明待核');value=/^-?\d{1,12}$/.test(v)?v+'（原值）':'待核'}
    values.push({label,value,source});
   }
   // Runs may override a paragraph font through a character style or direct
   // formatting. Paragraph-mark fonts are separate from body-text fonts.
   const mark=face(one(direct,'rPr'),'段落标记直接设置');
   function addFont(font,label='东亚字体'){
    if(!font){notes.add('缺少东亚字体声明，待核');return}
    if(font.theme)notes.add('主题字体需结合主题和语言核对');
    if(font.value==='待核')notes.add('字体名称待核');
    const key=label+'|'+font.value+'|'+font.source;
    if(fonts.has(key))return;
    if(fonts.size>=8){notes.add('字体来源较多，仅列前 8 项');return}
    fonts.set(key,{label,value:font.value,source:font.source});
   }
   let runs=0;
   const charCache=new Map();
   function scan(n,depth){
    if(depth>32){notes.add('文字嵌套过深，待核');return}
    for(let c=n.firstElementChild;c;c=c.nextElementSibling){
     if(--remaining<0)throw stop;
     if(c.namespaceURI!==p.namespaceURI)continue;
     if(c.localName==='r'){
      runs++;
      const pr=one(c,'rPr'),ref=one(pr,'rStyle');
      let font=inherited;
      if(ref){
       const id=get(ref);
       if(!charCache.has(id)){
        for(const s of resolve(ref,'character',notes).chain)font=face(one(s.node,'rPr'),'字符样式 '+s.id,font);
        charCache.set(id,font);
       }
       font=charCache.get(id);
      }
      addFont(face(pr,'文字直接设置',font));
     }else if(['hyperlink','sdt','sdtContent','smartTag','customXml','fldSimple','ins','moveTo'].includes(c.localName))scan(c,depth+1);
    }
   }
   scan(p,0);
   if(!runs)addFont(mark||inherited);
   else if(mark)addFont(mark,'段落标记东亚字体');
   return {index,style,chain:chain.map(s=>s.id),values:values.concat([...fonts.values()]),warnings:[...notes]};
  }
  for(let i=start;i<Math.min(total,start+limit);i++){
   try{paragraphs.push(read(list[i],i+1))}
   catch(error){
    if(error!==stop)throw error;
    if(!paragraphs.length)paragraphs.push({index:i+1,style:'',chain:[],values:[],warnings:['该段结构过大，声明待核']});
    break;
   }
  }
  return {total,unresolved:paragraphs.filter(p=>p.warnings.length).length,truncated:start+paragraphs.length<total,paragraphs};
 }
 return {inspect};
})();
