'use strict';
// Generated bindings come from ribbon.json. Keep the three legacy commands
// available to cached function files while a new manifest is being installed.
(function(){
 const bindings=window.letterRibbon||{
  letterBold:['bold'],letterRed:['red'],letterUnderline:['underline']
 };
 const textActions=new Set(['bold','red','underline','face','size','color']);
 async function format(op,arg){
  await Word.run(async ctx=>{
   const sel=ctx.document.getSelection();
   sel.load('text');
   if(textActions.has(op)){
    const f=sel.font;
    f.load('bold,underline');await ctx.sync();
    if(!sel.text.trim())return;
    if(op==='bold')f.bold=f.bold!==true;
    if(op==='red'||op==='color')f.color=op==='red'?'#C00000':arg;
    if(op==='underline')f.underline=f.underline==='Single'?'None':'Single';
    if(op==='face')f.name=arg;
    if(op==='size')f.size=arg;
   }else{
    const ps=sel.paragraphs;
    ps.load('items/font/size');await ctx.sync();
    if(!sel.text.trim()||ps.items.length>500)return;
    const rules=letterPrintRules.letter;
    for(const p of ps.items){
     if(op==='align')p.alignment=arg;
     if(op==='spacing')p.lineSpacing=arg;
     if(op==='indent'){
      const size=p.font.size;
      p.firstLineIndent=arg*(size>0&&size<=1638?size:rules.body.halfPoints/2);
     }
     if(op==='style'){
      const normal=arg==='normal';
      p.firstLineIndent=(normal?rules.body:rules.heading).firstLine/20;
      p.lineSpacing=rules.body.line/20;p.spaceBefore=0;p.spaceAfter=0;
      p.font.name=arg==='h1'?'黑体':arg==='h2'?'楷体_GB2312':rules.body.font;
      p.font.size=rules.body.halfPoints/2;
      p.font.bold=!normal;p.alignment='Justified';
     }
    }
   }
   await ctx.sync();
  });
 }
 for(const [name,[op,arg]] of Object.entries(bindings)){
  const run=async event=>{
   try{
    if(op==='open'||op==='new'){
     await Office.onReady();
     await Office.addin.showAsTaskpane();
     letterWordPane.open(op==='new'?'new:'+arg:arg);
    }else await format(op,arg);
   }catch(_){console.warn('当前 Word 无法完成这项操作。')}
   finally{event.completed()}
  };
  window[name]=run;
  if(window.Office?.actions?.associate)Office.actions.associate(name,run);
 }
 if(window.Office?.onReady)Office.onReady(()=>{});
})();
