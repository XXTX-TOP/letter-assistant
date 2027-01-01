// Read-only projection of wordSource.describe(), also consumed by wordLetter.
// Never convert, normalise, fetch media, or advance wordStyle's list counters.
// IDs address positions within one source snapshot, not across insertions.
;(()=>{
 'use strict';
 const seal=/(?:签字|签名|盖章|签章|签署|签发|签收|公章|印章)(?:人|处|栏|单位|盖章)?(?:[：:）)\s_]|$)/u;
 // Match only status lines and filled signature fields, not instructions
 // about signing or archiving. Normalisation is for comparison only.
 const final=/^(?:(?:文件|文稿|公文|签发|签署|归档)?状态[:：]?)?(?:(?:本文|本件|本文件|本文稿)?已(?:签发|签署|签字|签名|签章|盖章|归档|定稿)|归档定稿|定稿|归档|归档稿|正式签发稿|签发稿|盖章件|签章件|签发定稿)[。.]?$/u;
 const signature=/^(?:甲方|乙方|丙方|负责人|经办人|法定代表人|单位负责人|审核人)?[（(]?(?:签发|签署|签字|签名|签章|盖章)(?:人|人签字|单位)?[）)]?[:：](.+)$/u;
 const annex=/^(?:附件|附表|附图|附录)\s*(?:[一二三四五六七八九十百\d０-９]+(?=[\s：:、.．《（(]|$)|[:：、]|$)/u;
 // A complete delivery statement refers to an attachment. A list marker,
 // even with a title containing a verb, still starts a read-only region.
 const delivery=/^附件\s*[一二三四五六七八九十百\d０-９]+\s+已(?:经)?(?:另行|单独|一并)?(?:发出|送达|寄出|移交|提交|收到)[。.]?$/u;
 const compact=s=>s.replace(/[\s\u200b\ufeff]/gu,'');
 const lineBreak=/[\r\n\u2028\u2029]/u;
 function signed(line){
  const status=line.replace(/[【】\[\]（）()]/gu,'');
  const tag=/^[【\[（(]([^】\]）)]{1,20})[】\]）)]|[【\[（(]([^】\]）)]{1,20})[】\]）)]$/u.exec(line);
  if(final.test(status)||tag&&final.test(tag[1]||tag[2]))return true;
  return filledSignature(line);
 }
 function filledSignature(line){
  const value=signature.exec(line)?.[1].split(/[，,；;](?=签发日期|签署日期|日期|时间)/u)[0];
  return !!value&&!/^(?:[-_＿—.·…□]+|无|空|待填|请填写|签发日期|待签(?:字|署|发)?|未签(?:字|署|发)?|未填写)$/u.test(value)&&
   !/[，,。；;！？_＿]/u.test(value);
 }
 function guard(){
  let issued=false,attachment=false;
  return {
   inspect(text){
    let local=false;
    for(const raw of text.split(lineBreak)){
     const line=compact(raw);
     if(!delivery.test(raw.trim())&&(annex.test(raw.trim())||annex.test(line)))attachment=true;
     if(signed(line))issued=true;
     if(!/^(?:尚未|未|待)签发[。.]?$/u.test(line)&&(seal.test(raw)||seal.test(line)))local=true;
    }
    return local;
   },
   get attachment(){return attachment},
   finish(blocks){
    if(issued)for(const block of blocks){block.locked=true;delete block.attachmentHeading}
    return {blocks};
   }
  };
 }
 function fromText(text){
  if(typeof text!=='string')throw new TypeError('需要纯文本');
  const blocks=[],check=guard();
  let start=0;
  function add(end,eol){
   const line=text.slice(start,end);
   const seal=check.inspect(line);
   const block={id:'t:'+blocks.length,kind:'paragraph',text:line,eol,locked:seal||check.attachment};
   if(!seal&&check.attachment&&annex.test(line.trim())&&!delivery.test(line.trim()))block.attachmentHeading=true;
   blocks.push(block);
   start=end+eol.length;
  }
  const breaks=text.length>=2048&&typeof letterDocumentCore!=='undefined'&&
   text.slice(0,256).replace(/\r\n|[\r\n\u2028\u2029]/g,'').length<=252&&letterDocumentCore.scan(text,'lines');
  if(breaks){
   for(const i of breaks)add(i,text.startsWith('\r\n',i)?'\r\n':text[i]);
  }else for(const match of text.matchAll(/\r\n|[\r\n\u2028\u2029]/g))add(match.index,match[0]);
  add(text.length,'');
  return check.finish(blocks); // Exact source = blocks.map(b=>b.text+b.eol).join('')
 }
 function child(node,name){
  return node&&Array.from(node.children).find(n=>n.namespaceURI===node.namespaceURI&&n.localName===name);
 }
 function level(p){
  // role, label, heading (boolean) and visible numerals can all be guesses.
  const outline=child(child(p.node,'pPr'),'outlineLvl');
  const named=/^(?:heading|标题)\s*([1-9])$/i.exec(p.style?.styleName||'');
  if(!outline)return named?Number(named[1]):undefined;
  const raw=outline.getAttributeNS(outline.namespaceURI,'val');
  if(!/^[0-8]$/.test(raw))return;
  const direct=Number(raw)+1;
  if(!named||direct===Number(named[1]))return direct;
 }
 function unsafe(node){
  // wordSource already flags fields, tracked changes, controls and links.
  // Protect structures that its editable plain-text view can skip or flatten.
  for(const n of node.getElementsByTagName('*')){
   const k=n.localName;
   if(n.namespaceURI!==node.namespaceURI||
      /^(?:sectPr|vanish|specVanish|webHidden|pageBreakBefore|signatureLine|fldChar|fldSimple|instrText)$/.test(k))return true;
   if(n.parentNode===node&&k!=='pPr'&&k!=='r')return true;
   if(n.parentNode.localName==='r'&&!/^(?:rPr|t|tab|br|cr|noBreakHyphen|softHyphen)$/.test(k))return true;
   if(k==='br'&&/^(?:page|column)$/.test(n.getAttributeNS(n.namespaceURI,'type')))return true;
  }
  return false;
 }
 // Inspect only visible, editable text parts already in the model. Do not
 // call text() on opaque rows, read field caches or expose names to detect().
 function plainMark(p){
  if(!p||p.locked||p.omitted||p.editable!==true||!Array.isArray(p.parts)||
     typeof p.node?.getElementsByTagName!=='function'||
     !p.parts.every(t=>t?.kind==='text'&&t.editable===true||t?.kind==='control')||unsafe(p.node))return '';
  return p.parts.map(t=>t.value).join('');
 }
 function signedTable(table){
  for(const row of table.rows||[]){
   let label='';
   for(const cell of row){
    const value=(cell.ps||[]).map(plainMark).join('\n');
    const line=compact(value);
    if(signed(line)||label&&signed(label+'：'+line))return true;
    // A cell heading can hide a filled field when the lines are joined.
    // Check fields only here: a single word on a form can be a column label.
    if(lineBreak.test(value)&&value.split(lineBreak).some(raw=>filledSignature(compact(raw))))return true;
    label=/^(?:签发|签字|签名|签署|签章)(?:人)?[:：]?$/u.test(line)?line.replace(/[:：]$/u,''):'';
   }
  }
  return false;
 }
 function project(p,id,locked,check){
  const opaque=kind=>({id,kind,text:'',locked:true});
  if(p?.kind==='table'||p?.kind==='image')return opaque(p.kind);
  if(p?.kind!=='p'||p.cell||p.header||p.role==='signature'||p.omitted||p.locked||p.editable!==true||
     !Array.isArray(p.parts)||typeof p.text!=='function')return opaque('protected');
  if(p.parts.some(x=>x?.kind==='image'))return opaque('image');
  if(!p.style||p.parts.some(x=>x?.kind==='text'?x.editable!==true:x?.kind!=='control')||
     p.node?.localName!=='p'||typeof p.node.getElementsByTagName!=='function'||unsafe(p.node))return opaque('protected');
  const text=p.text();
  if(typeof text!=='string'||check.inspect(text))return opaque('protected');
  const block={id,kind:'paragraph',text,locked:locked||check.attachment};
  if(!locked&&check.attachment&&annex.test(text.trim())&&!delivery.test(text.trim()))block.attachmentHeading=true;
  const heading=level(p),prefix=p.style?.prefix;
  if(heading!==undefined)block.level=heading;
  if(typeof prefix==='string'&&prefix)block.numbering=prefix;
  return block;
 }
 function fromWord(model){
  if(!Array.isArray(model?.content)||model.released)throw new TypeError('需要已打开的 Word 原稿模型');
  const {content}=model,body=child(model.pkg?.doc?.documentElement,'body');
  // As in wordLetter.convert, do not offer whole-document edits if safety
  // cannot be established (e.g. a field can span multiple paragraphs).
  const sections=model.box?.sections;
  let locked=!body||!!model.locked||model.unsupported!==0||!(sections===0||sections===1);
  // A native signature line may be inside a drawing opaque to the text model.
  if(!locked&&['signatureLine','signatureline'].some(k=>body.getElementsByTagNameNS?.('*',k).length))locked=true;
  const blocks=[],check=guard();
  let index=0,fieldDepth=0;
  const add=p=>{
   if(!locked&&p?.kind==='table'&&signedTable(p))locked=true;
   if(!locked&&p?.role==='signature')check.inspect(plainMark(p));
   blocks.push(project(p,'w:'+index++,locked,check));
  };
  if(body){
   for(const n of body.children){
    const word=n.namespaceURI===body.namespaceURI;
    if(word&&n.localName==='sectPr'&&sections===1&&n===body.children[body.children.length-1])continue;
    // A field's cached result may occupy ordinary-looking paragraphs
    // between its markers. Never read their text, even for a locked preview.
    let inside=fieldDepth>0;
    if(model.unsupported)for(const marker of n.getElementsByTagNameNS(body.namespaceURI,'fldChar')){
     inside=true;
     const type=marker.getAttributeNS(body.namespaceURI,'fldCharType');
     if(type==='begin')fieldDepth++;
     else if(type==='end'&&fieldDepth)fieldDepth--;
    }
    const p=content[index];
    if(word&&(n.localName==='p'||n.localName==='tbl')){
     if(n.localName==='p'?p?.node!==n:p?.kind!=='table')throw new TypeError('Word 块与原稿不符');
     add(inside&&p.kind!=='table'?null:p);
    }else{
     // Top-level objects omitted from model.content still form a barrier.
     blocks.push({id:'boundary:'+blocks.length,kind:'protected',text:'',locked:true});
     locked=true;
    }
   }
   if(index!==content.length)throw new TypeError('Word 段落顺序与原稿不符');
  }else for(const p of content)add(p);
  if(locked)for(const b of blocks){b.locked=true;delete b.attachmentHeading}
  return check.finish(blocks);
 }
 // wordSource calls an ordinary single-line date or a right-aligned
 // department a "signature" too. Only show its plain, visible text in
 // the local comparison. It must never enter the recognition/edit stream.
 function readonlyByline(model,b){
  if(!model||model.released||model.locked||model.unsupported!==0||![0,1].includes(model.box?.sections)||
     !b?.locked||b.kind!=='protected'||!/^w:\d+$/.test(b.id))return null;
  const p=model.content[Number(b.id.slice(2))];
  if(!p||p.role!=='signature'||p.kind!=='p'||p.header||p.cell||p.omitted||p.locked||p.editable!==true||
     !p.parts?.length||p.parts.some(t=>t.kind!=='text'||t.editable!==true)||!p.node||unsafe(p.node))return null;
  const value=p.text();
  if(!value||value.length>60||/[\n\r]|签|印章|盖章|印鉴|签名|署名栏|公章/.test(value))return null;
  if(wordSource.dateLine(value))return {value,label:'成文日期'};
  if(/(?:公司|委员会|办公室|管理处|项目部|服务中心|工作组|管理局|管理部|指挥部|研究院|学校|工程部|后勤部)\s*$/.test(value))
   return {value,label:'落款'};
  return null;
 }
 const api=Object.freeze({fromText,fromWord,readonlyByline});
 globalThis.letterFormatSource=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
