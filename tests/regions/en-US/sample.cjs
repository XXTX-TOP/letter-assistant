// Run from the repo root with a fresh destination. Never read an existing draft.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const us=require('../../../src/regions/en-US');
const {packParts}=require('../../../src/docx.js')(require('../../../src/letter.js'),{});
const date='2028-02-29',address='Lakeglass Reading Room\nPrograms Desk\nExample City, ZZ 00000';
const letter={date,address,greeting:'Dear Programs Team',close:'Sincerely,',name:'Workshop Coordinator\nFictional Harbor Studio'};
const note={to:'EX/ROOM - Events Team',from:'EX/OPS - Practice Desk',date,subject:'Practice room key return',spacing:'Double'};
const samples={
 block:{...letter,body:'Please reserve the north table for our map workshop on March 8. We need space for six participants and two large maps.\nPlease let us know whether the table has a power outlet. We can bring a battery lamp if needed.'},
 'state-letter':{...letter,body:'Could you send the revised floor plan for the reading room? We need to check the width of the aisle beside the display cases.\nPlease mark the entrance and the nearest accessible route on the plan.',spacing:'Double',font:'Times New Roman 14'},
 'state-memo':{...note,body:'Please return the practice room key to the equipment desk after the workshop. Leave the display boards in the room for the afternoon session.',attachment:'Key return checklist'},
 'fhwa-memo':{to:'Model Corridor Team',from:'Practice Design Desk',date,subject:'Check the sample crossing map',routing:'DEMO',purpose:'ACTION',body:'Please mark the proposed crossing on the draft map. Label each curb ramp and show the distance to the next intersection.\nReturn the marked copy to the design desk before the tabletop exercise.'},
 continuation:{...note,spacing:'Single',body:Array.from({length:16},(_,i)=>'Review item '+(i+1)+'. Compare the draft room plan with the seating chart. Record any differences on the worksheet.').join('\n')},
 characters:{...letter,body:'Résumé — “Lake & Trail” <draft> · façade.\nCafé costs: $12.50. A > B.'}
};
async function run(dir){
 assert(dir&&path.isAbsolute(dir));
 fs.mkdirSync(dir);
 assert.equal(us.model('block',samples.block).rows[0].text,'February 29, 2028');
 for(const input of [{date:'2027-02-29'},{body:' '},{body:'bad\x01'},{name:'\ud800'},{seal:'x'}])
  assert.throws(()=>us.model('block',{...samples.block,...input}));
 assert.throws(()=>us.docx('block',samples.block));
 assert.throws(()=>us.model('other',samples.block));
 const alt={...samples['state-letter'],date:'',font:'Calibri 15'};
 const profile=us.model('state-letter',alt);
 assert.equal(profile.face,'Calibri');assert.equal(profile.size,15);
 assert.equal(profile.rows[0].text,address);
 assert.throws(()=>us.model('state-letter',{...alt,font:'Unknown'}));
 assert.throws(()=>us.model('fhwa-memo',{...samples['fhwa-memo'],purpose:'TEST'}));
 for(const [key,fields] of Object.entries(samples)){
  const id=key==='continuation'?'state-memo':key==='characters'?'block':key;
  const doc=await us.docx(id,fields,packParts);
  fs.writeFileSync(path.join(dir,key+'.docx'),Buffer.from(await doc.arrayBuffer()),{flag:'wx'});
  fs.writeFileSync(path.join(dir,key+'.json'),JSON.stringify({id,fields,model:us.model(id,fields)},null,2),{flag:'wx'});
 }
 console.log('PASS calendar, profile, export and invalid input checks');
}
if(require.main===module)run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1});
module.exports=samples;
