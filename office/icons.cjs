// Developer-only regeneration with @fluentui/svg-icons 1.1.348 and sharp 0.34.5.
// Microsoft Fluent System Icons, MIT. The packaged PNGs include Fluent-LICENSE.txt.
'use strict';
const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
const source=path.join(path.dirname(require.resolve('@fluentui/svg-icons/package.json')),'icons');
const target=path.join(__dirname,'word','icons');
const icons={
 templates:'document_add',import:'document_folder',edit:'clipboard_text_edit',selection:'select_all_on',
 face:'text_font',size:'text_font_size',bold:'text_bold',underline:'text_underline',red:'text_color',color:'color',
 style:'text_edit_style',indent:'text_indent_increase_ltr',spacing:'text_line_spacing',align:'text_align_justify',
 inspect:'search_visual',layout:'document_checkmark',fonts:'text_font_info'
};
const multicolor=new Set(['templates','import','edit','style','inspect']);
function artwork(key,glyph){
 const mode=multicolor.has(key)?'color':'regular';
 const src=fs.readFileSync(path.join(source,glyph+'_24_'+mode+'.svg'),'utf8');
 let figure=src.slice(src.indexOf('>')+1,src.lastIndexOf('</svg>'));
 let paint='#30353b';
 const split={indent:['x',31],spacing:['x',65],layout:['y',59],fonts:['x',57],size:['x',64]}[key];
 if(split){
  const [axis,pct]=split,ends=axis==='x'?'x2="1" y2="0"':'x2="0" y2="1"';
  const colors=key==='indent'?['#1673be',paint]:[paint,key==='layout'?'#168052':'#1673be'];
  figure='<defs><linearGradient id="tone" '+ends+'><stop offset="'+pct+'%" stop-color="'+colors[0]+'"/><stop offset="'+pct+'%" stop-color="'+colors[1]+'"/></linearGradient></defs>'+figure;
  paint='url(#tone)';
 }
 if(key==='red')figure='<clipPath id="letter"><rect width="24" height="15"/></clipPath><g clip-path="url(#letter)">'+figure+'</g><rect x="3" y="17" width="18" height="3.6" rx=".7" fill="#c42b1c"/>';
 if(key==='color')figure+='<g><circle cx="8" cy="10" r="1.15" fill="#d13438"/><circle cx="12" cy="7" r="1.15" fill="#d88516"/><circle cx="16" cy="9" r="1.15" fill="#107c41"/></g>';
 const box=multicolor.has(key)?'-3 -3 30 30':'-2.5 -2.5 29 29';
 return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="'+box+'"><g fill="'+paint+'">'+figure+'</g></svg>');
}
(async()=>{
 fs.mkdirSync(target,{recursive:true});
 for(const [key,glyph] of Object.entries(icons)){
  const data=artwork(key,glyph);
  for(const n of [16,32,80])await sharp(data).resize(n,n).png().toFile(path.join(target,key+n+'.png'));
 }
 for(const n of [32,64])await sharp(path.join(__dirname,'../packaging/brand.png')).resize(n,n).png().toFile(path.join(target,'app'+n+'.png'));
})().catch(e=>{console.error(e);process.exitCode=1});
