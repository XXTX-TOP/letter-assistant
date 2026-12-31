(function(root){
'use strict';
const mm=x=>Math.round(x*1440/25.4);
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const NS='http://schemas.openxmlformats.org/';
const W=NS+'wordprocessingml/2006/main';
function pageXML(page,index,[tc,latin]){
  const points=[0,210];
  const fix=x=>+x.toFixed(2);
  for(const r of page.rows)for(const c of r.cells)points.push(c.x,fix(c.x+c.w));
  const grid=[...new Set(points)].sort((a,b)=>a-b);
  const marks=page.marks.map(([x,y],i)=>'<w:r><w:pict><v:rect id="mark'+index+'_'+i+'" style="position:absolute;mso-position-horizontal-relative:page;mso-position-vertical-relative:page;margin-left:'+x+'mm;margin-top:'+y+'mm;width:'+(y?2:.2)+'mm;height:'+(y?.2:2)+'mm" stroked="f" fillcolor="black"/></w:pict></w:r>').join('');
  const anchor='<w:p><w:pPr>'+(index?'<w:pageBreakBefore/>':'')+'<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>'+marks+'</w:p>';
  function paragraph(c){
    if(!c)return '<w:p><w:pPr><w:spacing w:line="20" w:lineRule="exact"/></w:pPr></w:p>';
    const align=c.center?'center':c.right?'right':'left';
    const p='<w:pPr><w:widowControl w:val="0"/><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:snapToGrid w:val="0"/><w:spacing w:before="0" w:after="0" w:line="'+mm(c.step)+'" w:lineRule="exact"/><w:jc w:val="'+align+'"/></w:pPr>';
    const font='<w:rFonts w:ascii="'+latin+'" w:hAnsi="'+latin+'" w:eastAsia="'+tc+'"/>';
    const run=font+(c.bold?'<w:b/>':'')+'<w:sz w:val="'+(c.pt*2)+'"/><w:lang w:val="pt-MO" w:eastAsia="zh-MO"/>';
    return '<w:p>'+p+'<w:r><w:rPr>'+run+'</w:rPr>'+c.lines.map(s=>'<w:t xml:space="preserve">'+esc(s)+'</w:t>').join('<w:br/>')+'</w:r></w:p>';
  }
  function tr(a,b,cells){
    const cuts=[0,210,...cells.flatMap(c=>[c.x,fix(c.x+c.w)])];
    const edges=[...new Set(cuts)].sort((x,y)=>x-y);
    const tds=edges.slice(1).map((x,i)=>{
      const l=edges[i],c=cells.find(t=>t.x===l),span=grid.indexOf(x)-grid.indexOf(l);
      const borders=c?.sides?['left','right']:c?.box?['top','left','bottom','right']:c?.side?[c.side]:[];
      const border=borders.length?'<w:tcBorders>'+borders.map(k=>'<w:'+k+' w:val="single" w:sz="4" w:color="000000"/>').join('')+'</w:tcBorders>':'';
      return '<w:tc><w:tcPr><w:tcW w:w="'+(mm(x)-mm(l))+'" w:type="dxa"/><w:gridSpan w:val="'+span+'"/>'+border+'<w:vAlign w:val="'+(c?.top?'top':'center')+'"/></w:tcPr>'+paragraph(c)+'</w:tc>';
    });
    return '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="'+(mm(b)-mm(a)-(a===0?20:0))+'" w:hRule="exact"/></w:trPr>'+tds.join('')+'</w:tr>';
  }
  let y=0,body='';
  for(const r of page.rows){
    if(r.y>y+.01)body+=tr(y,r.y,[]);
    body+=tr(r.y,r.y+r.h,r.cells);
    y=r.y+r.h;
  }
  const gridXML=grid.slice(1).map((x,i)=>'<w:gridCol w:w="'+(mm(x)-mm(grid[i]))+'"/>').join('');
  const mar=['top','left','bottom','right'].map(k=>'<w:'+k+' w:w="0" w:type="dxa"/>').join('');
  return anchor+'<w:tbl><w:tblPr><w:tblW w:w="'+mm(210)+'" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar>'+mar+'</w:tblCellMar></w:tblPr><w:tblGrid>'+gridXML+'</w:tblGrid>'+body+'</w:tbl>';
}
function parts({pages,fonts}){
  const section='<w:sectPr><w:pgSz w:w="'+mm(210)+'" w:h="'+mm(297)+'"/><w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>';
  return [
    ['[Content_Types].xml','<Types xmlns="'+NS+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels','<Relationships xmlns="'+NS+'package/2006/relationships"><Relationship Id="rId1" Type="'+NS+'officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml','<w:document xmlns:w="'+W+'" xmlns:v="urn:schemas-microsoft-com:vml"><w:body>'+pages.map((p,i)=>pageXML(p,i,fonts)).join('')+section+'</w:body></w:document>']
  ];
}
if(typeof module!=='undefined')module.exports=parts;
else root.LetterMacau.parts=parts;
})(globalThis);
