'use strict';
const {readFileSync:read}=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),{createHash}=require('node:crypto');
const path=process.argv[2],raw=read(path,'utf8'),scripts=[...raw.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length,1);
const src=scripts[0][1],original=src.split('\nconst examples=')[0];
const digest=(text,codec='hex')=>createHash('sha256').update(text).digest(codec);
assert.equal(digest(original),'8a1d29b55842d3fe2852c21c9549360e89f2fb312952067cab503fbe89f38290');
assert.ok(raw.includes("script-src 'sha256-"+digest(src,'base64')+"'"));
assert.ok(raw.includes("default-src 'none'"));
assert.doesNotMatch(raw,/<(?:img|object|iframe|link|base|audio|video|source|input|form|svg)\b|<[^>]+\s(?:src|href)\s*=|@font-face|data:image|data:font|WebSocket|fetch\(/i);
const fields={names:{},verdict:{},detail:{}},buttons=Array.from({length:4},()=>({setAttribute(k,v){this[k]=v}}));
const context={document:{getElementById:k=>fields[k],querySelectorAll:q=>{assert.equal(q,'button');return buttons}}};
vm.runInNewContext(src,context,{timeout:1500});
const titles=['发现混排','指定字体一致','发现替代字体','信息不足'];
assert.equal(fields.verdict.textContent,titles[0]);
for(let i=0;i<4;i++){
 const result=buttons[i].onclick();
 assert.deepEqual(Array.from(result),[[1,0,0],[0,0,0],[0,1,0],[0,0,1]][i]);
 assert.equal(fields.verdict.textContent,titles[i]);
 assert.equal(buttons[i]['aria-pressed'],'true');
 console.log(i+1,titles[i],Array.from(result).join(','));
}
console.log('Matched original module and script CSP. Synthetic button stubs in Node only. No app, PDF, Word, browser or network.');
