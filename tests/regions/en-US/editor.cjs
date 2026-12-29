// Minimal DOM test. No WebView, clipboard, printer, model or shell.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const samples=require('./sample.cjs');
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.ownerDocument=doc;this.style={};this.value=''}
 append(node){this.children.push(node)}
 replaceChildren(){this.children=[]}
 addEventListener(name,fn){this[name]=fn}
 setAttribute(k,v){this[k]=v}
 reportValidity(){return !this.required||!!this.value}
}
const doc={createElement:tag=>new Element(tag),querySelector:s=>s==='main'?main:paper};
const main=new Element('main'),paper=new Element('style');
const html=fs.readFileSync(process.argv[2],'utf8');
const js=html.slice(html.indexOf('<script>')+8,html.indexOf('</script>'));
let printed=0,blob;
doc.createElement=tag=>Object.assign(new Element(tag),{click(){}});
vm.runInNewContext(js,{document:doc,window:{print(){printed++}},URL:{createObjectURL:b=>{blob=b},revokeObjectURL(){}},
 setTimeout:()=>{},Blob,TextEncoder,TextDecoder});
const [left,right]=main.children[0].children,picker=left.children[2].children[0],form=left.children[4];
const [word,pdf]=right.children[0].children;
const allText=n=>[n.textContent,...n.children.map(allText)].join(' ');
const shown=sample=>{const result=allText(right).replace(/\s+/g,' ');return result.includes(sample.body.replace(/\s+/g,' '))};
const choose=id=>{picker.value=id;picker.onchange()};
async function run(){
 assert.equal(picker.children.length,4);
 for(const option of picker.children){
  choose(option.value);
  const sample=samples[option.value];
  const labels={Date:'date',To:'to',From:'from',Subject:'subject',Body:'body',Purpose:'purpose',
   'Inside address':'address','Complimentary close':'close',Salutation:'greeting','In reply refer to':'routing',
   'Typed name and title':'name','Letter font profile':'font','Body spacing':'spacing'};
  for(const label of form.children){
   const key=labels[label.textContent.replace(' (optional)','')];
   if(!key)continue;
   const field=label.children[0];field.value=sample[key];field.input();
  }
  assert(shown(sample),option.value);
  blob=null;await word.onclick();assert(blob?.size>1000);
 }
 choose('block');assert(shown(samples.block));assert(!shown(samples['fhwa-memo']));
 await pdf.onclick();assert.equal(printed,1);assert(paper.textContent.includes('size:letter'));
 console.log('PASS offline UI simulation: 4 switches, edit, preview, DOCX requests, retained fields, isolated print callback');
}
run().catch(e=>{console.error(e);process.exitCode=1});
