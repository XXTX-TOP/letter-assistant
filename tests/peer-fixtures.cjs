'use strict';
require('./hosted-only.cjs');
const path=require('node:path'), fs=require('node:fs');
const {items}=require('../src/catalog.js'), letter=require('../src/letter.js');
const ct=require('../src/contract.js'), project=require('../src/project.js');
const docs=[{...letter.defaults(),subject:'测试',to:'示例单位',org:'示例单位',branch:'',version:1,sync:true,level:'普通',embed:true,blocks:[]}];
for(const [name,spec] of items){
 if(spec.privateLetter)continue;
 const d=project.blank(name);
 d.issuer='';d.dept='';
 if(d.contract){
  for(const type of ['service','sump','pump']) docs.push({...d,contract:ct.blank(type)});
 }else docs.push(d);
}
fs.writeFileSync(path.join(process.env.RUNNER_TEMP,'peer-templates.json'),JSON.stringify(docs));
