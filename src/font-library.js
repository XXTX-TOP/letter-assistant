// The portable catalog is metadata only. A draft contains stable keys, never paths,
// a font URL or font bytes. Two versions can share a Word family name.
const officeFaces=(()=>{
 const list=typeof module!=='undefined'&&module.exports?require('./faces.json'):JSON.parse('%%FACES%%');
 const index=new Map(list.map(row=>[row.id,Object.freeze(row)]));
 const get=id=>index.get(id);
 const names=new Map();
 for(const row of list)for(const family of [row.cn,row.en])if(!names.has(family)||row.id==='fzSmall')names.set(family,row);
 const fromName=name=>names.get(name);
 const css=id=>get(id)?'var(--face-'+id+',LA_'+id+'),OriginalSong,"Letter Song","Songti SC",SimSun,serif':'';
 const name=(id,base)=>get(id)?.cn||base;
 const editable=row=>!!row&&!(row.bits&0x206);
 const displayName=row=>row.bits&2?'仅本机显示，Word 记录字名':row.bits&4?'可预览与打印，Word 记录字名':'可内嵌到可编辑 Word';
 const valid=id=>typeof id==='string'&&index.has(id);
 function validate(doc){
  if(doc.typography===undefined)return;
  const t=doc.typography;
  if(!t||typeof t!=='object'||Array.isArray(t)||Object.entries(t).some(([k,id])=>!['title','body'].includes(k)||!valid(id)))
   throw Error('草稿中包含未识别的字体选项。');
 }
 function used(doc){
  const ids=new Set(Object.values(doc.typography||{}));
  if(doc.marks)for(const list of Object.values(doc.marks))for(const row of list)if(row[4])ids.add(row[4]);
  return Array.from(ids).filter(valid);
 }
 function label(id){const row=get(id);return row?row.title+' · '+displayName(row):'使用模板字体'}
 function props(f,id){
  if(!valid(id))return f;
  const font=get(id).cn;
  return f.replace(/<w:rFonts [^>]*\/>/,'<w:rFonts w:ascii="'+font+'" w:hAnsi="'+font+'" w:eastAsia="'+font+'" w:cs="'+font+'" w:hint="eastAsia"/>');
 }
 // Standalone clients may supply their own assets. New desktop drafts use
 // name-only output. An explicit choice carried by a draft still wins.
 const embedDefault=typeof packagedOfficeFonts==='undefined'||packagedOfficeFonts;
 return {list,get,css,name,fromName,editable,label,valid,validate,used,props,embedDefault};
})();
if(typeof module!=='undefined')module.exports=officeFaces;
