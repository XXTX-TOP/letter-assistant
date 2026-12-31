// plan(blocks, rows, profile, selectedIds) is a dry run on one immutable revision.
// profile = {body: {font, size, line, rule, indent, chars, ...}, title: {...}, ...}.
// Only explicit own fields override a block's flat style. No document defaults.
// Units follow word-review.js / word-style.js: size in pt, spacing and indent in
// twips, auto line in 240ths, chars in hundredths of a character ('' = use indent).
// Apply/undo by replacing style with after/before; null means delete the property.
// The host must re-plan after edits. Never pass a partial style to wordStyle.apply.
(function(){
 'use strict';
 const roles=new Set(['title','recipient','body','heading','signer','date','attachment',
  'tableCaption','figureCaption','abstract','keywords','references']);
 const own=(o,k)=>Object.getOwnPropertyDescriptor(o,k);
 const read=(o,k)=>o && typeof o==='object' ? own(o,k)?.value : undefined;
 const validId=id=>typeof id==='string' && id.trim().length>0;
 const integer=(v,max)=>Number.isInteger(v) && v>=0 && v<=max;
 function allowed(k,v){
  switch(k){
   // Local family name only, never a path, a CSS function or a font stack.
   case 'font':return typeof v==='string' && v===v.trim() &&
    /^[\u3400-\u9fffA-Za-z0-9_ .（）-]{1,64}$/.test(v) && /[\u3400-\u9fffA-Za-z0-9]/.test(v);
   case 'size':return typeof v==='number' && Number.isInteger(v*2) && v>=5 && v<=48;
   case 'line':return integer(v,2000);
   case 'rule':return ['atLeast','exact','auto'].includes(v);
   case 'indent':return integer(v,2880);
   case 'chars':return v==='' || (typeof v==='string' && /^\d{1,4}$/.test(v) && +v<=600);
   case 'align':return ['left','right','center','both','distribute'].includes(v);
   case 'before':case 'after':return integer(v,6000);
   case 'color':return typeof v==='string' && /^(?:[0-9a-fA-F]{6})?$/.test(v);
   case 'bold':case 'italic':case 'underline':
   case 'keepNext':case 'keepLines':case 'widow':return typeof v==='boolean';
   default:return false;
  }
 }
 // Reject the entire style instead of dropping fields and losing them on undo.
 function snapshot(obj){
  if(!obj || typeof obj!=='object' || Array.isArray(obj))return null;
  const proto=Object.getPrototypeOf(obj);
  if(proto && Object.getPrototypeOf(proto)!==null)return null;
  const out={};
  for(const key of Reflect.ownKeys(obj)){
   const d=own(obj,key);
   if(!d.enumerable || !allowed(key,d.value))return null;
   out[key]=d.value;
  }
  return out;
 }
 function indexById(items){
  const index=new Map();
  for(const item of items){
   const id=read(item,'id');
   if(validId(id))index.set(id,index.has(id)?null:item);
  }
  return index;
 }
 const westernFaces=new Set(['Times New Roman','Arial','Calibri','Cambria','Georgia','Helvetica','Courier New','Aptos']);
 function plan(blocks,rows,profile,selectedIds,western){
  const changes=[],skipped=[];
  if(!Array.isArray(blocks))return {changes,skipped};
  const selected=new Set(Array.isArray(selectedIds)||selectedIds instanceof Set?selectedIds:[]);
  const source=indexById(blocks),matches=indexById(Array.isArray(rows)?rows:[]);
  const styles=new Map();
  for(const block of blocks){
   const id=read(block,'id'),row=matches.get(id);
   const skip=reason=>skipped.push({id:validId(id)?id:'',reason});
   if(!validId(id)){skip('invalid-id');continue}
   if(source.get(id)===null || row===null){skip('duplicate-id');continue}
   if(!selected.has(id)){skip('not-selected');continue}
   if(read(block,'kind')!=='paragraph'){skip('protected');continue}
   if(read(block,'locked')!==false){skip('locked');continue}
   const text=read(block,'text'),role=read(row,'role');
   if(typeof text!=='string' || !text.trim() || role==='blank'){skip('blank');continue}
   if(!row){skip('unmatched');continue}
   if(!roles.has(role)){skip('protected');continue}
   if(read(row,'uncertain')!==false){skip('uncertain');continue}
   const level=read(block,'level'),detected=read(row,'level');
   if(level!=null && detected!=null && level!==detected){skip('level-conflict');continue}
   const headingLevel=role==='heading' && Number.isInteger(detected) && detected>=1 && detected<=5;
   const key=headingLevel && read(profile,'heading'+detected)!==undefined?'heading'+detected:role;
   const rule=read(profile,key);
   if(rule===undefined){skip('no-style');continue}
   if(!styles.has(key))styles.set(key,snapshot(rule));
   const patch=styles.get(key);
   if(!patch){skip('unsafe-style');continue}
   const original=own(block,'style');
   const before=original?snapshot(original.value):null;
   if(original && !before){skip('unsafe-original');continue}
   // firstLineChars takes precedence. Never clear it without an explicit choice.
   if(before?.chars && patch.indent!==undefined && patch.indent!==before.indent &&
      patch.chars===undefined){skip('indent-conflict');continue}
   const after={...before,...patch};
   // Check the merged values: enlarging text alone can invalidate an exact line.
   if(after.line && (!after.rule || (after.rule==='auto'?after.line<120:
      !after.size || after.line<after.size*20))){skip('invalid-line');continue}
   const latin=read(western,key);
   if(latin!==undefined&&!westernFaces.has(latin)){skip('unsafe-style');continue}
   const same=!Object.keys(patch).some(k=>before?.[k]!==patch[k]);
   const mixed=latin&&/[\p{Script=Latin}0-9]/u.test(text);
   if(same&&!mixed){skip('unchanged');continue}
   const change={id,role,before,after};
   if(mixed){change.latin=latin;change.latinOnly=same}
   changes.push(change);
  }
  return {changes,skipped};
 }
 const api=Object.freeze({plan});
 if(typeof module!=='undefined' && module.exports)module.exports=api;
 else globalThis.letterFormatPlan=api;
})();
