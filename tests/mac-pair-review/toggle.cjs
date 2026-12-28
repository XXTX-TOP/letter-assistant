'use strict';
const assert=require('node:assert/strict');
// Only model the preference control. No direct resolver calls, preference
// writes, or substitution for a candidate. Each isolated field starts fresh.
module.exports=function mount(ctx,enabled){
  const doc=ctx.document,api=ctx.letterFormFields,byId=new Map();
  function node(tag){
    const callbacks={};
    return {tag,children:[],append(...nodes){
      this.children.push(...nodes);
      if(this.id)byId.set(this.id,this);
      for(const n of nodes)if(n.id)byId.set(n.id,n);
    },setAttribute(k,v){this[k]=v},addEventListener(k,fn){callbacks[k]=fn},
    change(v){this.checked=v;callbacks.change.call(this,{type:'change',target:this})}};
  }
  doc.createElement=node;doc.createTextNode=text=>({text});
  const dialog=node('dialog');dialog.querySelector=q=>byId.get(q.slice(1));
  api.mountSuggestionPreferences(dialog);
  api.mountSuggestionPreferences(dialog);
  const toggle=byId.get('letterExploreToggle');
  assert.equal(dialog.children.length,2);assert.equal(toggle.type,'checkbox');
  assert.equal(toggle.checked,false);assert.equal(api.experimentEnabled(),false);
  assert.equal(typeof enabled,'boolean');
  toggle.change(enabled);
  function read(){
    const current=api.experimentEnabled();
    assert.equal(toggle.checked,enabled);assert.equal(current,enabled);
    return current;
  }
  read();return read;
};
