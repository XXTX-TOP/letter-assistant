// Macau bilingual working copies. No official stationery or seals.
(function(root){
'use strict';
const kinds = {
  oficio:['公函','Ofício'], carta:['信件','Carta'], informacao:['報告書','Informação'],
  proposta:['建議書','Proposta'], parecer:['意見書','Parecer']
};
const faces = {
  mac:['Songti TC','Times New Roman'], windows:['MingLiU','Times New Roman'],
  linux:['Noto Serif CJK TC','Liberation Serif']
};
const labels = {
  unit:['部門','Serviço'], form:['格式編號','Modelo'], printed:['印刷年月','Impressão'],
  ref:['發函編號','Nossa referência'], date:['日期','Data'], file:['卷宗編號','Processo'],
  to:['收件人及地址','Destinatário e endereço'], incoming:['來函編號','Sua referência'],
  received:['來函日期','Sua comunicação de'], address:['通訊地址','Morada'], phone:['電話','Telefone'],
  fax:['傳真','Fax'], telex:['電報','Telex'], email:['電郵','Correio electrónico'],
  subject:['事由','Assunto'], body:['正文','Texto'], name:['姓名','Nome'], role:['職務','Cargo']
};
const examples = {
  oficio:['確認閱覽室開放安排','Confirmação do horário da sala de leitura','敬請確認閱覽室於星期六的開放時間，以便安排參觀。','Solicita-se a confirmação do horário da sala de leitura aos sábados para organizar a visita.'],
  carta:['邀請參觀書展','Convite para visitar a feira do livro','誠邀貴會會員參觀社區書展。請回覆參觀人數。','Convidamos os membros da associação a visitar a feira do livro. Agradecemos a indicação do número de visitantes.'],
  informacao:['閱覽室試用情況','Utilização da sala de leitura','試用當日開放兩個座位，收到一項有關照明的意見。','No dia do ensaio foram disponibilizados dois lugares e recebemos uma observação sobre a iluminação.'],
  proposta:['增設閱讀燈','Instalação de candeeiros','建議先在一張閱覽桌試用閱讀燈，收集意見後再決定是否添置。','Propõe-se testar um candeeiro numa mesa e recolher opiniões antes de decidir sobre novas aquisições.'],
  parecer:['閱覽桌配置','Disposição das mesas','經分析圖則，建議保留現有通道，並於現場核對尺寸。','Após a análise da planta, considera-se conveniente manter a passagem existente e verificar as medidas no local.']
};
const isLetter=k=>k==='oficio'||k==='carta';
const has=(a,k)=>Object.prototype.hasOwnProperty.call(a,k);
function sample(kind) {
  if(!has(kinds,kind)) throw Error('文種不明 / Tipo desconhecido');
  const [z,p,a,b]=examples[kind];
  const d={kind,unit:['示例研習組','Grupo de Estudo Fictício'],form:'EX-01',printed:'2026-03',
    ref:'EX/007/26',date:'2026-04-08',file:'EX/26/03',subject:[z,p],body:[a,b],
    name:['待填','Por preencher'],role:['聯絡員','Pessoa de contacto']};
  if(isLetter(kind)) Object.assign(d,{to:['虛構讀書會\n示例街一號','Clube de Leitura Fictício\nRua do Exemplo, 1'],
    incoming:'EX/002',received:'2026-04-01',address:['示例巷二號','Travessa do Exemplo, 2'],
    phone:'—',fax:'—',telex:'—',email:'ex@example.invalid'});
  return d;
}
const months='janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
function datePair(s){
  if(!/^\d{4}-\d\d-\d\d$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)
    throw Error('日期無效 / Data inválida');
  const [y,m,d]=s.split('-').map(Number);
  return [y+'年'+m+'月'+d+'日',d+' de '+months[m-1]+' de '+y];
}
const clean=s=>{
  if(typeof s!=='string'||!s.trim()||/[\u0000-\u0009\u000b-\u001f\ud800-\udfff\ufffe\uffff]/u.test(s))
    throw Error('請填妥兩種語文並檢查字元 / Verifique os dois textos e os caracteres');
  return s.normalize('NFC');
};
function check(d) {
  const spec=sample(d.kind);
  for(const k of Object.keys(spec)){
    const v=d[k];
    if(Array.isArray(spec[k])){
      if(!Array.isArray(v)||v.length!==2)throw Error(labels[k].join(' / '));
      v.forEach(clean);
    }else if((k==='incoming'||k==='received')&&v==='')continue;
    else clean(v);
  }
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(d.printed))throw Error('印刷年月 / Impressão');
  datePair(d.date);
  if(d.received) datePair(d.received);
}
function wrap(value,width,pt){
  // Conservative full-em estimate for CJK and wide Latin letters. Keep words together when possible.
  const lines=[], limit=(width-2)*72/25.4/pt;
  const units=s=>Array.from(s).reduce((n,c)=>n+(/[\u0000-\u024f]/.test(c)?(/[MW@%]/.test(c)?1:/[il .,'!]/.test(c)?.34:/[A-Z]/.test(c)?.78:.56):1.04),0);
  for(const para of value.normalize('NFC').split('\n')){
    let line='', used=0;
    for(const token of para.match(/[\u0021-\u024f]+|./gu)||[]){
      const w=units(token);
      if(used+w>limit&&line){
        const shift=/^[，。；：！？、）》」]/u.test(token)&&line.length>1 ? Array.from(line).pop() : '';
        lines.push(line.slice(0,line.length-shift.length));line=shift;used=units(shift);
      }
      for(const c of token){
        const u=units(c);
        if(used+u>limit&&line){lines.push(line);line='';used=0;}
        line+=c;used+=u;
      }
    }
    lines.push(line);
  }
  return lines;
}
function layout(d,platform='mac',locale='zh-MO'){
  if(!has(faces,platform)||!['zh-MO','pt-MO'].includes(locale))throw Error('語言或字型 / Idioma ou fonte');
  check(d);
  const letter=isLetter(d.kind), left=letter?30.6:25, end=letter?267:277, half=(202-left)/2;
  const order=locale==='zh-MO'?[0,1]:[1,0], pair=v=>order.map(i=>v[i]).join(' / ');
  const lines=[], pages=[], starts=[];
  function paired(a,b,bold=false){
    starts.push(lines.length);
    const cols=order.map(i=>wrap([a,b][i],half-2,11));
    for(let i=0;i<Math.max(...cols.map(c=>c.length));i++) lines.push({values:cols.map(c=>c[i]||''),bold});
  }
  if(letter)paired('回覆時請註明卷宗編號 '+d.file,'Na resposta, indique o processo '+d.file+'.',true);
  const paras=d.body.map(t=>t.split('\n'));
  if(paras[0].length!==paras[1].length||paras.some(col=>col.some(p=>!p.trim())))
    throw Error('中葡段落須逐段對應 / Faça corresponder os parágrafos');
  paras[0].forEach((z,i)=>paired(z,paras[1][i]));
  const signature=lines.length;
  paired(...[0,1].map(i=>d.role[i]+' · '+d.name[i]));
  paired('簽名 __________________','Assinatura __________________');
  if(lines.length-signature>5)throw Error('署名過長 / Identificação demasiado longa');
  let offset=0;
  while(offset<lines.length){
    const num=pages.length+1, first=num===1;
    const rows=[], marks=first&&letter?[[62,0],[15,148.5],[15,210],[15,257],[15,105],[202,105]]:[[15,148.5],[15,272]];
    const cell=(x,w,text,pt=9,more={})=>({x,w,text,pt,...more});
    function row(y,h,...cells){
      for(const c of cells){
        c.lines=c.fixed?[c.text]:wrap(c.text,c.w,c.pt);
        c.step=c.fixed?6:c.pt*0.46;
        if(c.lines.length*c.step>h+.01)throw Error('欄位過長 / Campo demasiado longo · '+(c.field||c.text.slice(0,15)));
      }
      rows.push({y,h,cells});
    }
    const header=pair(['非官方草稿','MINUTA NÃO OFICIAL'])+'\n'+pair(kinds[d.kind])+'\n'+pair(d.unit);
    row(0,30,cell(50,110,header,10,{center:true,bold:true}),
      ...first?[]:[cell(162,40,'第 '+num+' 頁 / Pág. n.º '+num+'\n'+(letter?'發函 / OF. ':'編號 / Inf. ')+d.ref+'\n日期 / Data '+d.date.split('-').reverse().join('/'),7)]);
    row(30,15,cell(25,177,letter?pair(d.address)+'\n電話 / Tel. '+d.phone+'    傳真 / Fax '+d.fax+'    電郵 / E-mail '+d.email:'',8));
    if(first&&letter){
      row(45,40,cell(102,90,order.map(i=>d.to[i]).join('\n'),10));
      row(85,19.5,...['incoming','received','ref'].map((k,j)=>cell([30.6,71.4,112.2][j],40.8,
        order.map(i=>labels[k][i]).join('\n')+'\n'+(k==='received'&&d[k]?d[k].split('-').reverse().join('/'):(d[k]||'—')),7.5)),
        cell(153,49,pair(d.address)+'\n電話 / Tel. '+d.phone+' · 電報 / Telex '+d.telex+'\n'+d.date.split('-').reverse().join('/'),6.5));
      row(104.5,15,cell(left,171.4,pair(labels.subject)+'   '+pair(d.subject),10,{bold:true}));
    }else if(first){
      row(45,160,cell(25,87,pair(['意見','Parecer']),10,{box:true,top:true}),
        cell(112,90,pair(['批示','Despacho']),10,{box:true,top:true}));
      row(205,30,cell(25,87,pair(labels.subject)+'\n'+pair(d.subject),9,{box:true}),
        cell(112,90,'編號 / N.º '+d.ref+'   '+pair(labels.file)+' '+d.file+'\n'+pair(labels.date)+' '+pair(datePair(d.date)),8,{box:true}));
    }
    let y=first?(letter?119.5:235):45;
    let count=Math.min(Math.floor((end-y)/6),lines.length-offset);
    if(offset+count<lines.length){
      // Keep a short bilingual paragraph together, including its signature when possible.
      const pivot=Math.min(signature-1,offset+count);
      const breakAt=starts.filter(i=>i>offset&&i<=pivot).pop();
      if(breakAt!==undefined) count=breakAt-offset;
      else if(offset+count>=signature) count=signature-offset-1;
    }
    if(count<=0)throw Error('無法分頁 / Paginação impossível');
    for(let i=0;i<count;i++,y+=6){
      const line=lines[offset++];
      row(y,6,...line.values.map((s,j)=>cell(left+j*half,half,s,11,{fixed:true,bold:line.bold,side:!letter?(j?'right':'left'):null,lang:order[j]})));
    }
    if(first&&!letter&&y<end)row(y,end-y,cell(25,177,'',7,{sides:true}));
    row(287,7,cell(left,123,pair(d.unit)+'   '+d.form,7),cell(163,39,'A4    '+d.printed,8,{right:true}));
    pages.push({rows,marks});
  }
  return {pages,fonts:faces[platform],locale};
}
function missing(platform,available){
  if(!has(faces,platform)) throw Error('字型設定 / Perfil de fontes');
  const han='澳門閱覽區圖則';
  return faces[platform].filter((face,i)=>{
    if(i)return !available(face,'Informação Nº çã');
    if(available(face,han))return false;
    // Equal Han advances and shared bounding extremes can hide a distinct glyph.
    // A Latin-only difference in a mixed probe is not sufficient evidence.
    if(platform!=='linux'||!available(face,han+' Wi8.'))return true;
    return !Array.from(han).some(ch=>available(face,ch));
  });
}
const api={missing,kinds,labels,faces,sample,layout,datePair};
if(typeof module!=='undefined') module.exports=api;
else root.LetterMacau=api;
})(globalThis);
