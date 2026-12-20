'use strict';
// The task pane calls the same paragraph writer as the full export. Inspect
// the actual main part so the two entry points cannot silently disagree.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const tools=require('../../src/letter.js'),makeDocx=require('../../src/docx.js');
const writer=makeDocx(tools,{
 art:{logo:{type:'image/png',bytes:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')}},
 footerXml:fs.readFileSync(path.join(__dirname,'../../src/footer.xml'),'utf8'),
 packageWriter:entries=>new Map(entries)
});
const linked=p=>p.includes('<w:keepNext/>');
async function check(){
 const end='落'.repeat(157)+'A';
 assert(linked(writer.letterParagraph(end,true)));
 assert(!linked(writer.letterParagraph(end+'B',true)));
 assert(!linked(writer.letterParagraph('短句',false)));
 assert(linked(writer.letterParagraph('一、核对',false)));
 assert(linked(writer.letterParagraph('𠀀'.repeat(157),true)));
 const paragraph='核对A12，核实样本。'.repeat(1000);
 const {m}=tools.prepare({template:'november',subject:'关于核实合成示例的函',to:'示例处',seq:'1',
  org:'合成中心',branch:'示例分部',date:'2026-01-01',signDate:'2026-01-02',embed:false,
  closing:'特此函达。',attachment:'示例附件',body:paragraph});
 const files=await writer(m),main=files.get('word/document.xml');
 const pane=writer.letterParagraph(paragraph,true);
 assert(main.includes(pane)&&pane.includes(paragraph));
 assert(!linked(pane)&&!pane.includes('<w:keepLines/>'));
 assert.match(pane,/<w:widowControl\/>/);
 assert.doesNotMatch(pane,/<w:br|w:pageBreakBefore/);
 const tail=main.slice(main.indexOf(pane)+pane.length).match(/<w:p>[\s\S]*?<\/w:p>/g);
 assert.equal(tail.length,3);
 assert(linked(tail[0])&&linked(tail[1]));
 assert.match(tail[2],/<w:keepLines\/>/);
 assert.equal(m.sign.every(t=>tail[2].includes(t)),true);
 console.log('Letter flow: shared body, CJK and half-width boundaries, widow control, intact closing and signature.');
}
check().catch(e=>{console.error(e);process.exitCode=1});
