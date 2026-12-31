// Leave the printed names, addresses, statutory labels and document terms in their original language.
const regionalColumn = ui => ui.startsWith('en-') ? 2 : ui === 'pt-MO' ? 3 : ui.startsWith('zh-Hant') ? 1 : 0;
const regionalEntry = ['地区文书','地區文書','Regional documents','Documentos regionais'];
function regionalLabels(locale, ui) {
  const shared = {
    primary:'settings.document', secondary:'settings.secondary', paper:'settings.paper', rules:'settings.region',
    auto:'settings.default', none:'settings.none', number:'field.number', date:'field.date', title:'field.title',
    to:'field.to', sender:'field.sender', closing:'field.closing', body:'field.body', fonts:'menu.font',
    businessLetter:'prompt.letter', businessNotice:'prompt.notice'
  };
  const rows = {
    entry:regionalEntry,
    general:['通用双语','通用雙語','Bilingual','Bilingue'],
    back:['返回主稿','返回主稿','Back to editor','Voltar ao editor'],
    retained:['返回后保留本次输入，退出应用前请保存草稿。','返回後保留本次輸入，退出程式前請儲存草稿。',
      'Drafts stay in this window. Save before quitting.','Os rascunhos ficam nesta janela. Guarde antes de sair.'],
    wordPrint:['请先另存 Word，再按文稿纸张设置打印或生成 PDF。','請先另存 Word，再按文稿紙張設定列印或製作 PDF。',
      'Save a Word copy, then print or create a PDF using the document paper size.',
      'Guarde uma cópia em Word e imprima ou crie um PDF com o tamanho de papel do documento.'],
    saved:['文件已保存并校验。','檔案已儲存並核對。','File saved and verified.','Ficheiro guardado e verificado.'],
    stopped:['保存取消或未完成，内容已保留。','儲存取消或尚未完成，內容已保留。',
      'Save cancelled or incomplete. Your edits are still here.','Operação cancelada ou incompleta. As alterações foram mantidas.'],
    discard:['放弃本篇未保存的草稿并重新填写？','捨棄本篇未儲存的草稿並重新填寫？',
      'Discard the unsaved draft in this template and start again?', 'Eliminar este rascunho por guardar e recomeçar?'],
    changed:['有未存稿','有未存稿','Unsaved','Por guardar'],
    preview:['版式预览','版式預覽','Layout preview','Pré-visualização'],
    check:['请核对字体、分页及签发信息，未附徽号或签章。','請核對字型、分頁及簽發資料，未附徽號或簽章。',
      'Check fonts, pagination and authority to issue. No seal or signature is included.',
      'Confirme os tipos de letra, a paginação e a autorização. Sem selo nem assinatura.'],
    compose:['请先确认或取消正在拼写的文字。','請先確認或取消正在拼寫的文字。',
      'Finish or cancel the active input first.','Conclua ou cancele primeiro a composição de texto.'],
    fontWarning:['以下字体或字形可能缺失，仍要导出 Word 吗？','以下字型或字形可能缺失，仍要匯出 Word 嗎？',
      'These fonts or characters may be missing. Export to Word anyway?',
      'Poderão faltar os seguintes tipos de letra ou caracteres. Exportar para Word?'],
    overflow:['当前内容超出版心，请缩短文字后再导出。','目前內容超出版心，請縮短文字後再匯出。',
      'Text exceeds the available area. Shorten it before exporting.',
      'O texto excede o espaço disponível. Reduza-o antes de exportar.'],
    partBreak:['双语分页','雙語分頁','Bilingual layout','Paginação bilingue'],
    same:['接续前文','接續前文','Continue on the same page','Continuar na mesma página'],
    next:['另起一页','另起一頁','Start a new page','Começar numa nova página'],
    hkVertical:['香港直式公函','香港直式公函','Hong Kong vertical letter','Ofício vertical de Hong Kong'],
    hkHorizontal:['香港横式公函','香港橫式公函','Hong Kong horizontal letter','Ofício horizontal de Hong Kong'],
    hk_latin:['西文字体','西文字型','Latin font','Tipo latino'],
    hk_scene:['收文情形','收文情形','Recipient type','Tipo de destinatário'],
    hk_titleStyle:['标题样式','標題樣式','Title style','Estilo do título'],
    hk_numbering:['段落编号','段落編號','Paragraph numbers','Numeração dos parágrafos'],
    hk_signing:['署名方式','署名方式','Signatory','Assinatura'],
    hk_dateStyle:['日期格式','日期格式','Date format','Formato da data'],
    hk_opening:['信封敬辞','信封敬辭','Envelope salutation','Saudação no envelope'],
    hk_enclosed:['附件说明','附件說明','Enclosures','Anexos'],
    envelope:['信封文字','信封文字','Envelope text','Texto do envelope'],
    first:['主文','主文','Primary text','Texto principal'],
    second:['第二语言','第二語言','Second language','Segundo idioma']
  };
  shared.hk_font = 'menu.font';
  const index = regionalColumn(ui);
  const t = (key, values) => {
    const k = key.replace(/^@/u,'');
    if (Object.hasOwn(rows,k)) return rows[k][index];
    return locale.text(ui, locale.regionIds.includes(k) ? 'region.'+k : shared[k] || k,values);
  };
  const label = source => Array.isArray(source) ? source[Number(index < 2)] :
    source.startsWith('@') ? t(source) : source;
  const title = spec => locale.templateName(spec.id, ui, label(spec.title));
  return {t,label,title};
}
