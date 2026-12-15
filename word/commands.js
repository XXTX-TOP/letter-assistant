'use strict';
// Ribbon commands target only a nonempty selection. Never change the typing
// style at a caret. Complete every invocation, including read-only documents.
(function(){
 const changes={
  letterBold:font=>{font.bold=font.bold!==true},
  letterRed:font=>{font.color='#C00000'},
  letterUnderline:font=>{font.underline=font.underline==='Single'?'None':'Single'}
 };
 for(const [name,change] of Object.entries(changes)){
  const command=async event=>{
   try{
    await Word.run(async ctx=>{
     const selection=ctx.document.getSelection();
     selection.load('text');selection.font.load('bold,underline');
     await ctx.sync();
     if(!selection.text.trim())return;
     change(selection.font);
     await ctx.sync();
    });
   }catch(_){console.warn('当前选区无法更改格式。')}
   finally{event.completed()}
  };
  window[name]=command;
  if(window.Office?.actions?.associate)Office.actions.associate(name,command);
 }
 if(window.Office?.actions?.associate&&window.letterWordPane){
  for(const view of ['templates','import','edit','selection','layout','fonts']){
   const open=async event=>{
    try{
     await Office.onReady();
     await Office.addin.showAsTaskpane();
     letterWordPane.open(view);
    }catch(_){console.warn('无法显示文书助手。请在 Word 中重新打开加载项。')}
    finally{event.completed()}
   };
   Office.actions.associate('letter_'+view,open);
  }
 }
 if(window.Office?.onReady)Office.onReady(()=>{});
})();
