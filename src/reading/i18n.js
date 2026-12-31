// Opt-in bindings for fixed workbench controls. Never use displayed labels as action IDs.
;(() => {
 'use strict';
 // Existing shell labels keep their regional overrides. New rows follow the same
 // CN, HK/MO, TW, GB/US/SG and MO Portuguese column order as the locale layer.
 const shared=new Map(Object.entries({
  '副本按规则添加页码':'panel.sfFooter',
  '工作联系函':'template.workLetter','黑体':'term.sfHeiti','楷体':'term.sfKaiti',
  '纸张':'settings.paper','生成失败':'panel.bxFailed','正文':'field.body','成文日期':'term.issueDate',
  '文书工具':'menu.documentTools','文字校验与净化':'menu.textCleanup','大纲导航':'menu.outline',
  '智能套版':'menu.smartFormat','页面与样式':'menu.pageStyles','学校与机构':'menu.schoolsInstitutions',
  '批量套版':'menu.batchFormat','批量出文':'menu.batchGenerate','多文档':'menu.multiDocument',
  '关闭':'menu.close','取消':'menu.cancel','应用':'office.apply','打开草稿':'menu.open',
  '新建':'menu.new','撤销':'menu.undo','重做':'menu.redo','独立编辑':'surface.native',
  '上一页':'panel.prevPage','下一页':'panel.nextPage','重新检查':'panel.recheck',
  '深色':'menu.dark','文书预览':'header.preview','实时预览':'layout.live','适应宽度':'header.fit',
  '缩小':'header.out','放大':'header.in','跟随输入':'header.follow','填写':'header.fill',
  '页码':'panel.pages','缩放':'panel.zoom','原稿':'surface.sourcePaper',
  '智能识别与套版':'panel.sfTitle','只在本机处理，保留原文和原文件':'panel.sfSub',
  '导入文稿':'panel.sfImport','选择本机文件':'panel.sfChoose',
  '普通 DOCX 或 UTF-8 文本，最多 50 份，逐份确认':'panel.sfLimit',
  '或粘贴无格式文稿':'panel.sfText','将标题、正文、附件和落款一起粘贴到这里。空段和手工编号会保留。':'panel.sfTextHint',
  '输入后可预览段落结构':'panel.sfCount','开始识别':'panel.sfRead','按段核对':'panel.sfReview',
  '上一份':'panel.sfPrev','下一份':'panel.sfNext','文种建议':'panel.sfKind','样式':'panel.sfProfile',
  '副本也调整纸张和页边距':'panel.sfLayout','正文字体':'layout.font','字号（磅）':'layout.size',
  '固定行距（磅）':'panel.sfLine','首行缩进（字）':'panel.sfIndent',
  '选中明确段落':'panel.sfSelect','全不选':'panel.sfClear','仅待核对':'panel.sfOnly',
  '采用':'panel.sfUse','原文与识别依据':'panel.sfSource','段落角色':'panel.sfRole','套版示意':'panel.sfPreview',
  '原文与套版逐段对照':'panel.sfRows','上一组':'panel.prev','下一组':'panel.next',
  '返回导入':'panel.sfReset','确认并另存 Word 副本':'panel.sfSave','收起':'editor.collapse',
  '通知':'template.notice','报告':'template.report','请示':'template.approvalRequest','函件主题':'editor.subject'
 }));
 const columns=new Map([
  ['zh-Hant-HK',1],['zh-Hant-MO',1],['zh-Hant-TW',2],['en-GB',3],['en-US',3],['en-SG',3],['pt-MO',4],
  ['zh-HK',1],['zh-MO',1],['zh-TW',2],['zh-Hant',2],['en',3],['pt',4]
 ]);
 const rows=new Map([

  // Column mapping errors and shared native save outcomes.
  ['列对应方案无效或已被更改，请重新核对列对应关系。','欄位對應方案無效或已更改，請重新核對。','欄位對應設定無效或已變更，請重新核對。','This mapping is invalid or has changed. Review the columns again.','As correspondências são inválidas ou foram alteradas. Volte a verificar as colunas.'],
  ['模板标识、字段名或表头为空、过长或含不可见字符。','範本識別碼、欄位名稱或欄標題空白、過長或含隱藏字元。','範本識別碼、欄位名稱或欄名空白、過長或含隱藏字元。','A template ID, field name or header is blank, too long or contains invisible characters.','Há um ID de modelo, nome de campo ou cabeçalho vazio, demasiado longo ou com caracteres invisíveis.'],
  ['列对应方案不能包含路径、网址或凭据。','欄位對應方案不可包含路徑、網址或憑證。','欄位對應設定不可包含路徑、網址或認證資訊。','Mappings cannot contain paths, URLs or credentials.','Não inclua caminhos, endereços Web ou credenciais nas correspondências.'],
  ['模板版本无效。','範本版本無效。','範本版本無效。','Invalid template version.','Versão do modelo inválida.'],
  ['模板字段名重复或无效。','範本欄位名稱重複或無效。','範本欄位名稱重複或無效。','Duplicate or invalid template field names.','Há nomes de campos repetidos ou inválidos no modelo.'],
  ['自定义模板填写项与字段不一致，请重新核对。','自訂範本的填寫項目與欄位不符，請重新核對。','自訂範本的填寫項目與欄位不符，請重新核對。','The fill-in items do not match the custom template fields. Check them again.','Os itens a preencher não correspondem aos campos do modelo personalizado. Volte a verificá-los.'],
  ['表头重名或归一化后冲突，请先区分列名。','欄標題重複或經標準化後相同，請先區分欄名。','欄名重複或正規化後相同，請先區分欄名。','Some headers match before or after standard processing. Give each column a distinct name.','Há cabeçalhos iguais antes ou depois da normalização. Dê um nome distinto a cada coluna.'],
  ['所选表头属于另一模板字段，请核对。','所選欄標題屬於另一範本欄位，請核對。','所選欄名屬於另一個範本欄位，請核對。','The selected header belongs to another template field. Check the mapping.','O cabeçalho selecionado pertence a outro campo do modelo. Verifique a correspondência.'],
  ['模板或版本已变化，请重新确认列对应关系。','範本或版本已更改，請重新確認欄位對應。','範本或版本已變更，請重新確認欄位對應。','The template or version has changed. Confirm the column mappings again.','O modelo ou a versão mudou. Volte a confirmar as correspondências das colunas.'],
  ['当前工作表缺少已选列，请重新核对表头。','目前工作表缺少所選欄，請重新核對欄標題。','目前工作表缺少所選欄，請重新核對欄名。','A selected column is missing from this worksheet. Check the headers again.','Falta uma coluna selecionada nesta folha. Verifique de novo os cabeçalhos.'],
  ['当前应用无法确认副本保存，请保留原稿。','應用程式無法確認副本已儲存，請保留原稿。','應用程式無法確認副本已儲存，請保留原稿。','The app cannot confirm that the copy was saved. Keep the original.','A aplicação não consegue confirmar a gravação da cópia. Conserve o original.'],
  ['请核对另存的文件名、格式和内容。','請核對另存的檔案名稱、格式及內容。','請核對另存的檔名、格式與內容。','Check the file name, format and contents of the copy.','Verifique o nome, o formato e o conteúdo da cópia.'],
  ['副本超过 300 MiB，请分批另存。','副本超過 300 MiB，請分批另存。','副本超過 300 MiB，請分批另存。','The copy exceeds 300 MiB. Save in smaller batches.','A cópia excede 300 MiB. Guarde em lotes mais pequenos.'],
  ['副本未保存，请核对文件名、可用空间与目标位置。','副本未儲存，請核對檔案名稱、可用空間及儲存位置。','副本未儲存，請核對檔名、可用空間與儲存位置。','Copy not saved. Check the file name, available space and destination.','A cópia não foi guardada. Verifique o nome do ficheiro, o espaço disponível e o destino.'],
  ['已取消另存。','已取消另存。','已取消另存。','Save cancelled.','Gravação cancelada.'],
  ['已保留现有文件。请使用新的副本名称。','已保留現有檔案。請使用新的副本名稱。','已保留現有檔案。請為副本取新名稱。','The existing file was kept. Use a new name for the copy.','O ficheiro existente foi mantido. Escolha outro nome para a cópia.'],
  ['未收到完整保存回执，请核对目标位置。','未收到完整儲存回條，請核對儲存位置。','未收到完整的儲存回覆，請核對儲存位置。','Save confirmation is incomplete. Check the destination.','A confirmação da gravação está incompleta. Verifique o destino.'],

  // Fixed validation failures from the mapping and copy modules.
  ['模板不可用。','範本無法使用。','範本無法使用。','Template unavailable.','Modelo indisponível.'],
  ['记录ID必须是必填字段。','記錄 ID 須為必填欄位。','紀錄 ID 必須設為必填欄位。','Record ID must be a required field.','O ID do registo tem de ser obrigatório.'],
  ['模板可选值须为列表。','範本可選值須為清單。','範本選項必須為清單。','Template choices must be a list.','As opções do modelo têm de formar uma lista.'],
  ['模板字段名或显示名归一化后重名。','範本欄位名稱或顯示名稱經標準化後重複。','範本欄位名稱或顯示名稱正規化後重複。','Some template field names or display names are equivalent after processing.','Há nomes de campos ou de apresentação repetidos após a normalização.'],
  ['模板缺少记录ID或文号定义不一致。','範本缺少記錄 ID，或文號定義不一致。','範本缺少紀錄 ID，或發文字號定義不一致。','The template lacks a record ID or has inconsistent document number definitions.','Falta o ID do registo no modelo ou as definições do número do documento são incoerentes.'],
  ['编号范围不属于当前模板。','編號範圍不屬於目前範本。','編號範圍不屬於目前範本。','This numbering range does not belong to the current template.','Este intervalo de numeração não pertence ao modelo atual.'],
  ['请选择记录ID的列名，不能使用记录值。','請選擇記錄 ID 的欄名，不可使用記錄值。','請選取紀錄 ID 的欄名，不可使用紀錄值。','Select the record ID column name. A record value cannot be used.','Escolha o nome da coluna do ID do registo. Não use um valor de registo.'],
  ['纸张或页边距与副本不一致，请先核对版心。','紙張或頁面邊界與副本不符，請先核對版心。','紙張或頁面邊界與副本不符，請先核對版心。','Paper size or margins differ from the copy. Check the text area first.','O papel ou as margens diferem da cópia. Verifique primeiro a área de texto.'],
  ['请提供完整的纸张、页边距与网格参数。','請提供完整的紙張、頁面邊界及格線參數。','請提供完整的紙張、頁面邊界與格線參數。','Provide the full paper, margin and grid settings.','Indique todas as definições de papel, margens e grelha.'],
  ['每页网格行数须为 10 到 80 的整数。','每頁格線行數須為 10 至 80 的整數。','每頁格線行數須為 10 至 80 的整數。','Enter a whole number from 10 to 80 for grid lines per page.','Indique um número inteiro de 10 a 80 para as linhas da grelha por página.'],
  ['每行字数须为 10 到 100 的整数，或仅指定行网格。','每行字數須為 10 至 100 的整數，或只指定行格線。','每行字數須為 10 至 100 的整數，或僅指定行格線。','Enter a whole number from 10 to 100 for characters per line or set only a line grid.','Indique um número inteiro de 10 a 100 para os caracteres por linha ou defina apenas a grelha de linhas.'],
  ['请选择已套版的 DOCX 副本。','請選擇已套版的 DOCX 副本。','請選取已套版的 DOCX 副本。','Select the formatted DOCX copy.','Escolha a cópia DOCX formatada.'],
  ['主文档编码需要转换，请在 Word 中核对后另存。','主文件編碼需要轉換，請在 Word 中核對後另存。','主文件編碼需要轉換，請在 Word 中核對後另存。','The main document needs an encoding conversion. Check it in Word and save a copy.','A codificação do documento principal precisa de conversão. Verifique no Word e guarde uma cópia.'],
  ['请先在 Word 中另存为普通 DOCX。','請先在 Word 中另存為普通 DOCX。','請先在 Word 中另存為一般 DOCX。','Save as a standard DOCX in Word first.','Guarde primeiro como DOCX normal no Word.'],
  ['正文含跨段标记或其他特殊结构。','正文含跨段標記或其他特殊結構。','內文含跨段標記或其他特殊結構。','The body contains cross-paragraph markers or other special structures.','O texto contém marcas que abrangem vários parágrafos ou outras estruturas especiais.'],
  ['含不支持的对象、域、修订或多节版式。','含不支援的物件、欄位、修訂或多節版式。','包含不支援的物件、功能變數、修訂或多節版面。','Unsupported objects, fields, revisions or multiple sections.','Há objetos, campos, revisões ou várias secções não suportados.'],
  ['请使用无字节序标记的 UTF-8 版 DOCX。','請使用不含位元組順序標記的 UTF-8 版 DOCX。','請使用不含位元組順序記號的 UTF-8 版 DOCX。','Use a UTF-8 DOCX without a byte order mark.','Use um DOCX em UTF-8 sem marca de ordem de bytes.'],
  ['文稿含修订设置。','文件含修訂設定。','文件含修訂設定。','The document includes change-tracking settings.','O documento inclui definições de registo de alterações.'],
  ['含定稿标记或附件区域。','含定稿標記或附件區域。','包含定稿標記或附件區域。','Contains a final version marker or attachment section.','Contém uma marca de versão final ou uma secção de anexos.'],
  ['请先读取 Word 原稿。','請先讀取 Word 原稿。','請先讀取 Word 原稿。','Read the original Word document first.','Leia primeiro o documento Word original.'],
  ['请选择普通 DOCX 副本。','請選擇普通 DOCX 副本。','請選取一般 DOCX 副本。','Select a standard DOCX copy.','Escolha uma cópia DOCX normal.'],
  ['请重新勾选要处理的表格。','請重新勾選要處理的表格。','請重新勾選要處理的表格。','Select the tables to format again.','Volte a selecionar as tabelas a formatar.'],
  ['所选内容已符合规则，保留原件。','所選內容已符合規則，保留原件。','所選內容已符合規則，保留原檔。','The selection already matches the rules. The original was kept.','A seleção já segue as regras. Manteve-se o original.'],
  ['目标段落或原文已变化，请重新识别后再设置西文字体。','目標段落或原文已更改，請重新識別後再設定西文字體。','目標段落或原文已變更，請重新辨識後再設定西文字型。','The target paragraph or source text changed. Detect paragraphs again before setting the Latin font.','O parágrafo de destino ou o texto original mudou. Volte a identificar os parágrafos antes de definir o tipo de letra latino.'],
  ['文稿或所选段落受保护、含域或复杂对象，未更改西文字体。','文件或所選段落受保護、含欄位或複雜物件，西文字體未更改。','文件或所選段落受保護、含功能變數或複雜物件，西文字型未變更。','The document or selection is protected or contains fields or complex objects. The Latin font was not changed.','O documento ou a seleção tem proteção, campos ou objetos complexos. O tipo de letra latino não foi alterado.'],
  ['无法核实西文字体副本的完整性，已停止另存。','未能核實西文字體副本的完整性，已停止另存。','無法確認西文字型副本的完整性，已停止另存。','Could not verify the copy after the Latin font change. Saving stopped.','Não foi possível verificar a cópia após a alteração do tipo de letra latino. A gravação foi interrompida.'],
  ['请从支持的西文字体列表中选择字体。','請從支援的西文字體清單中選擇。','請從支援的西文字型清單中選取。','Choose a Latin font from the supported list.','Selecione um tipo de letra latino da lista de tipos suportados.'],

  // The option describes the literal Chinese footer, not a translated DOCX field.
  ['页面、版心、网格与页码','頁面、版心、格線及頁碼','頁面、版心、格線與頁碼','Page, text area, grid and page numbers','Página, área de texto, grelha e numeração'],
  ['纸张与边距随规则保存。智能套版默认保留原页面，另勾选后可在单节纯文字副本中应用。','紙張及邊界隨規則儲存。智能套版預設保留原頁面，另行勾選後可套用至單節純文字副本。','紙張與邊界隨規則儲存。智慧套版預設保留原頁面，另行勾選後可套用至單節純文字副本。','Paper and margins are saved with the rule. Smart formatting keeps the original page setup unless you opt in for a single-section, text-only copy.','O papel e as margens ficam guardados na regra. A formatação mantém a configuração original, salvo se optar por aplicar a regra a uma cópia só de texto com uma secção.'],
  ['设置页码','設定頁碼','設定頁碼','Set up page numbers','Configurar números de página'],
  ['页码位置','頁碼位置','頁碼位置','Page number position','Posição do número'],
  ['页码格式','頁碼格式','頁碼格式','Page number format','Formato do número'],
  ['页码字体','頁碼字體','頁碼字型','Page number font','Tipo de letra do número'],
  ['页码字号（磅）','頁碼字體大小（磅）','頁碼字型大小（點）','Page number size (pt)','Tamanho do número (pt)'],
  ['居中','置中','置中','Centre','Centro'],
  ['内侧','內側','內側','Inside','Interior'],
  ['外侧','外側','外側','Outside','Exterior'],
  ['靠左','靠左','靠左','Left','À esquerda'],
  ['靠右','靠右','靠右','Right','À direita'],
  ['奇数页','奇數頁','奇數頁','Odd page','Página ímpar'],
  ['偶数页','偶數頁','偶數頁','Even page','Página par'],
  ['宋体','宋體','宋體','SimSun','SimSun'],
  ['仿宋_GB2312','仿宋_GB2312','仿宋_GB2312','FangSong_GB2312','FangSong_GB2312'],
  ['第 1 页 共 8 页','第 1 頁，共 8 頁（簡體）','第 1 頁，共 8 頁（簡體）','Page 1 of 8 (Chinese)','Página 1 de 8 (chinês)'],
  ['页码示意 · 左侧装订','頁碼示意 · 左側裝訂','頁碼示意 · 左側裝訂','Sample page numbers · Left binding','Exemplo de numeração · Encadernação à esquerda'],
  ['{0} 磅','{0} 磅','{0} 點','{0} pt','{0} pt'],
  ['页码设置随规则保存。仅当原稿为单节纯文本且没有页眉页脚时，另行勾选后才写入副本。原稿和已有页码保持原样。','頁碼設定隨規則儲存。原稿須為單節純文字且沒有頁首或頁尾，另行勾選後才會在副本加入頁碼。原稿及現有頁碼不變。','頁碼設定隨規則儲存。原稿須為單節純文字且沒有頁首或頁尾，另行勾選後才會在副本加入頁碼。原稿與現有頁碼不變。','Page number settings are saved with the rule. To add numbers to the copy, opt in separately. The original must have one section, text only and no headers or footers. The original and existing page numbers stay unchanged.','A numeração fica guardada na regra. Para a adicionar à cópia, selecione a opção em separado. O original deve ter uma única secção só de texto, sem cabeçalhos nem rodapés. O original e a numeração existente não são alterados.'],
  ['副本将添加页码。仅支持没有页眉页脚的单节纯文字稿，请在 Word 中核对页码和分页。','將在副本加入頁碼。只支援沒有頁首或頁尾的單節純文字稿。請在 Word 核對頁碼及分頁。','將在副本加入頁碼。僅支援沒有頁首或頁尾的單節純文字稿。請在 Word 核對頁碼與分頁。','Page numbers will be added to the copy. Only single-section text documents without headers or footers are supported. Check page numbers and page breaks in Word.','Serão adicionados números de página à cópia. Só são aceites documentos de texto com uma secção, sem cabeçalhos nem rodapés. Verifique a numeração e as quebras de página no Word.'],
  ['请完整设置页码位置、字体、字号和格式。','請設定頁碼位置、字體、大小及格式。','請設定頁碼位置、字型、大小與格式。','Set the page number position, font, size and format.','Defina a posição, o tipo de letra, o tamanho e o formato dos números de página.'],
  ['请选择有效的页码位置和格式。','請選擇有效的頁碼位置及格式。','請選擇有效的頁碼位置與格式。','Choose a valid page number position and format.','Escolha uma posição e um formato válidos para os números de página.'],
  ['请选择列表中的页码字体。','請從清單選擇頁碼字體。','請從清單選取頁碼字型。','Choose a page number font from the list.','Escolha na lista o tipo de letra dos números de página.'],
  ['页码字号须为 8 至 24 磅，可按半磅调整。','頁碼字體大小須為 8 至 24 磅，可按半磅調整。','頁碼字型大小須為 8 至 24 點，可每次調整 0.5 點。','Set the page number size to 8–24 pt in 0.5 pt steps.','Escolha um tamanho de 8 a 24 pt para os números de página, em intervalos de 0,5 pt.'],
  ['请先确认页码设置。','請先確認頁碼設定。','請先確認頁碼設定。','Confirm page number settings first.','Confirme primeiro as definições da numeração.'],
  ['请核对页码位置、样式、字体和字号（8 至 24 磅，半磅步进）。','請核對頁碼位置、樣式、字體及大小（8 至 24 磅，每次半磅）。','請核對頁碼位置、樣式、字型與大小（8 至 24 點，每次 0.5 點）。','Check the page number position, format, font and size (8–24 pt in 0.5 pt steps).','Verifique a posição, o formato, o tipo de letra e o tamanho dos números de página (8 a 24 pt, em intervalos de 0,5 pt).'],
  ['原稿已有页眉、页脚或冲突的页面设置，请在 Word 中处理，原件未改动。','原稿已有頁首、頁尾或互相衝突的頁面設定。請在 Word 中處理，原檔未改動。','原稿已有頁首、頁尾或衝突的頁面設定。請在 Word 中處理，原檔未變更。','The original has a header, footer or conflicting page settings. Resolve this in Word. The original is unchanged.','O original tem cabeçalho, rodapé ou definições de página incompatíveis. Resolva o conflito no Word. O original não foi alterado.'],
  ['仅可为单节、单栏、纵向的普通文字稿新增页码。','只可為單節、單欄、直向的純文字稿加入頁碼。','僅可為單節、單欄、直向的純文字稿加入頁碼。','Page numbers require a text-only document with one section, one column and portrait orientation.','A numeração só está disponível para documentos de texto simples com uma secção, uma coluna e orientação vertical.'],
  ['文稿含签署、保护、修订、域或锁定内容，未添加页码。','文稿含簽署、保護、修訂、欄位或鎖定內容，未加入頁碼。','文件含簽署、保護、修訂、功能變數或鎖定內容，未加入頁碼。','The document contains signatures, protection, tracked changes, fields or locked content. No page numbers were added.','O documento contém assinaturas, proteção, alterações registadas, campos ou conteúdo bloqueado. Não foram adicionados números de página.'],
  ['未能核实页码副本的完整性，已停止另存。','未能核實加入頁碼後副本的完整性，已停止另存。','無法確認加入頁碼後副本的完整性，已停止另存。','Could not verify the copy after adding page numbers. Saving stopped.','Não foi possível verificar a integridade da cópia após a numeração. A gravação foi interrompida.'],
  ['页脚空间不足或纸张方向异常，请先核对页边距。','頁尾空間不足或紙張方向異常，請先核對頁面邊界。','頁尾空間不足或紙張方向異常，請先核對頁面邊界。','Insufficient footer space or invalid page orientation. Check the margins first.','Espaço insuficiente no rodapé ou orientação de página inválida. Verifique primeiro as margens.'],
  ['请选择已另存的 DOCX 副本。','請選擇已另存的 DOCX 副本。','請選取已另存的 DOCX 副本。','Select a previously saved DOCX copy.','Selecione uma cópia DOCX já guardada.'],
  ['页眉页脚、装订线或打印设置可能与新版心冲突，请在 Word 中核对。','頁首、頁尾、裝訂邊或列印設定可能與新版心衝突，請在 Word 中核對。','頁首、頁尾、裝訂邊或列印設定可能與新版心衝突，請在 Word 中核對。','Headers, footers, the gutter or print settings may conflict with the new text area. Check in Word.','Os cabeçalhos, os rodapés, a medianiz ou as definições de impressão podem ser incompatíveis com a nova área de texto. Verifique no Word.'],
  ['副本的正文、图片数或节数不匹配，已停止另存。','副本的正文、圖片數目或節數不符，已停止另存。','副本的內文、圖片數量或節數不符，已停止另存。','The copy differs in body text, image count or section count. Saving stopped.','O texto, o número de imagens ou o número de secções da cópia não coincide com o original. A gravação foi interrompida.'],
  ['选用规则','選用規則','套用規則','Use rule','Usar regra'],
  ['保存到本机','儲存到本機','儲存到本機','Save locally','Guardar localmente'],
  ['请先命名并保存，再点“选用规则”，下次启动即可恢复。未保存的修改仅本次有效。','請先命名及儲存，再按「選用規則」，下次啟動時即可還原。未儲存的修改只在本次有效。','請先命名並儲存，再按「套用規則」，下次啟動時即可還原。未儲存的變更僅在本次有效。','Name and save the rule, then select “Use rule” to restore it next time. Unsaved changes last only for this session.','Dê um nome à regra e guarde-a. Selecione «Usar regra» para a recuperar da próxima vez. As alterações não guardadas só são válidas nesta sessão.'],
  ['请先在页面与样式中选用有效的规则。','請先在「頁面及樣式」選用有效規則。','請先在「頁面與樣式」選取有效規則。','Choose a valid rule in Page and styles first.','Escolha primeiro uma regra válida em Página e estilos.'],
  ['原纸张和边距不变，仅套用已选段落样式','原紙張及邊界不變，只套用已選段落樣式','原紙張與邊界不變，僅套用所選段落樣式','Keep the original paper and margins. Apply only the selected paragraph styles.','Manter o papel e as margens originais. Aplicar apenas os estilos de parágrafo selecionados.'],
  ['副本将使用 {0} 纸张及选定边距，仅套用已选段落样式','副本將使用 {0} 紙張及選定的邊界，只套用已選段落樣式','副本將使用 {0} 紙張與所選邊界，僅套用所選段落樣式','Use {0} paper and the selected margins in the copy. Apply only the selected paragraph styles.','Usar papel {0} e as margens selecionadas na cópia. Aplicar apenas os estilos de parágrafo selecionados.'],
  ['也可能是','亦可能是','也可能是','Other possible types','Outros tipos possíveis'],

  // The target grid is a layout request, never a measured Word page count.
  ['页面、版心与网格','頁面、版心與格線','頁面、版心與格線','Page, text area and grid','Página, área de texto e grelha'],
  ['恢复 25.4 mm','還原為 25.4 mm','還原為 25.4 mm','Reset to 25.4 mm','Repor 25,4 mm'],
  ['上边距 (mm)','上邊界 (mm)','上邊界 (mm)','Top margin (mm)','Margem superior (mm)'],
  ['下边距 (mm)','下邊界 (mm)','下邊界 (mm)','Bottom margin (mm)','Margem inferior (mm)'],
  ['左边距 (mm)','左邊界 (mm)','左邊界 (mm)','Left margin (mm)','Margem esquerda (mm)'],
  ['右边距 (mm)','右邊界 (mm)','右邊界 (mm)','Right margin (mm)','Margem direita (mm)'],
  ['纸张与边距随规则保存。智能套版默认保留原页面，另勾选后可在单节纯文字副本中应用。页码保持原样。','紙張及邊界隨規則儲存。智能套版預設保留原頁面，另行勾選即可套用至單節純文字副本。頁碼不變。','紙張與邊界隨規則儲存。智慧套版預設保留原頁面，另行勾選即可套用至單節純文字副本。頁碼不變。','Paper and margins are saved with the rule. Smart formatting keeps the original page setup unless you opt in for a single-section, text-only copy. Page numbers stay unchanged.','O papel e as margens ficam guardados na regra. A formatação mantém a página original, salvo se optar por os aplicar a uma cópia só de texto com uma secção. A numeração não muda.'],
  ['启用目标网格','啟用目標格線','啟用目標格線','Use target grid','Usar grelha de destino'],
  ['每页行数','每頁行數','每頁行數','Lines per page','Linhas por página'],
  ['每行字数','每行字數','每行字數','Characters per line','Caracteres por linha'],
  ['留空仅设行数','留空只設行數','留空只設定行數','Blank for lines only','Em branco para definir só linhas'],
  ['目标行数/每行字数，受字号和实际排版影响，另存需单独确认。','目標行數及每行字數受字體大小及實際排版影響，另存時須另行確認。','目標行數與每行字數受字型大小與實際排版影響，另存時須另行確認。','Font size and layout affect the target line and character counts. Confirm the grid separately when saving a copy.','O tamanho da letra e a paginação afetam as linhas e os caracteres previstos. Confirme a grelha em separado ao guardar a cópia.'],
  ['目标每页 {0} 行 · 格高 {1} 磅','目標每頁 {0} 行 · 格高 {1} 磅','目標每頁 {0} 行 · 格高 {1} 點','Target · {0} lines per page · Cell height {1} pt','Objetivo · {0} linhas por página · Altura da célula {1} pt'],
  ['不限每行字数','不限每行字數','不限每行字數','No character limit per line','Sem limite de caracteres por linha'],
  ['每行 {0} 字 · 格宽 {1} 磅','每行 {0} 字 · 格寬 {1} 磅','每行 {0} 字 · 格寬 {1} 點','{0} characters per line · Cell width {1} pt','{0} caracteres por linha · Largura da célula {1} pt'],
  ['。正文的字号或行距超出目标格，实际行数或字数可能较少。','。正文字體大小或行距超出目標格，實際行數或字數可能較少。','。內文字型大小或行距超出目標格，實際行數或字數可能較少。','. Body type or line spacing exceeds the cell size. Fewer lines or characters may fit.','. O tamanho da letra ou o espaçamento excede a célula. Podem caber menos linhas ou caracteres.'],
  ['网格行数和字数请填写整数。','格線行數及字數請填整數。','格線行數與字數請填整數。','Enter whole numbers for lines and characters.','Indique números inteiros para as linhas e os caracteres.'],
  ['每页行数须为 10 至 80 的整数。','每頁行數須為 10 至 80 的整數。','每頁行數須為 10 至 80 的整數。','Enter a whole number from 10 to 80 for lines per page.','Indique um número inteiro de 10 a 80 para as linhas por página.'],
  ['每行字数须为 10 至 100 的整数，或留空仅设置行数。','每行字數須為 10 至 100 的整數，或留空只設行數。','每行字數須為 10 至 100 的整數，或留空只設定行數。','Enter a whole number from 10 to 100 for characters per line or leave blank to set only the line count.','Indique de 10 a 100 caracteres por linha, em números inteiros, ou deixe em branco para definir só as linhas.'],
  ['行高不足 5 磅，请减少行数或缩小上下边距。','行高不足 5 磅，請減少行數或縮小上下邊界。','行高不到 5 點，請減少行數或縮小上下邊界。','Line height is below 5 pt. Reduce the line count or the top and bottom margins.','A altura da linha é inferior a 5 pt. Reduza as linhas ou as margens superior e inferior.'],
  ['格宽不足 5 磅，请减少每行字数或缩小左右边距。','格寬不足 5 磅，請減少每行字數或縮小左右邊界。','格寬不到 5 點，請減少每行字數或縮小左右邊界。','Cell width is below 5 pt. Reduce characters per line or the side margins.','A largura da célula é inferior a 5 pt. Reduza os caracteres por linha ou as margens laterais.'],
  ['每行字数仅供预览，写入行网格请先留空字数','每行字數只供預覽。要寫入行格線，請先清空字數','每行字數僅供預覽。要寫入行格線，請先清空字數','Characters per line are for preview only. Clear that field to write the line grid.','Os caracteres por linha servem apenas para pré-visualizar. Limpe esse campo para gravar a grelha de linhas.'],
  ['写入行网格需先选用纸张与页边距','請先選用紙張及頁面邊界，才能寫入行格線','請先套用紙張與頁面邊界，才能寫入行格線','Apply paper and margins first to write the line grid.','Aplique primeiro o papel e as margens para gravar a grelha de linhas.'],
  ['副本写入每页 {0} 行的目标网格','將每頁 {0} 行的目標格線寫入副本','將每頁 {0} 行的目標格線寫入副本','Set a target grid of {0} lines per page in the copy','Definir na cópia uma grelha de {0} linhas por página'],
  ['副本将写入纸张、边距和目标行网格。实际行数受段落设置和字体影响，请在 Word 中核对。','副本將套用紙張、邊界及目標行格線。實際行數受段落設定及字體影響，請在 Word 中核對。','副本將套用紙張、邊界與目標行格線。實際行數受段落設定與字型影響，請在 Word 中核對。','The copy will use the selected paper, margins and target line grid. Paragraph settings and fonts affect actual line counts. Check in Word.','A cópia usará o papel, as margens e a grelha de linhas escolhidos. Os parágrafos e os tipos de letra afetam o número real de linhas. Verifique no Word.'],
  ['副本将使用所选纸张及边距。请核对换行和页数，文字及编号不变。','副本將套用所選紙張及邊界。請核對換行及頁數，文字和編號不變。','副本將套用所選紙張與邊界。請核對換行與頁數，文字和編號不變。','The copy will use the selected paper and margins. Check line breaks and page count. Text and numbering stay unchanged.','A cópia usará o papel e as margens selecionados. Verifique as quebras de linha e o número de páginas. O texto e a numeração não mudam.'],
  ['只调整所选段落的样式。编号、文字、版心和图片保持原样。','只調整已選段落的樣式。編號、文字、版心及圖片保持原樣。','只調整選取段落的樣式。編號、文字、版心與圖片保持原樣。','Only selected paragraph styles change. Numbering, text, text area and images stay unchanged.','Só mudam os estilos dos parágrafos selecionados. Conservam-se a numeração, o texto, a área de texto e as imagens.'],
  ['请选择段落。无法确定的内容默认保留原样。','請選取段落。無法確定的內容預設維持原樣。','請選取段落。無法確定的內容預設維持原樣。','Select paragraphs. Uncertain content stays unchanged by default.','Selecione os parágrafos. Em caso de dúvida, o conteúdo mantém-se por predefinição.'],
  ['行网格仅支持单节单栏的纵向普通文字副本。请在 Word 中核对复杂版式。','行格線僅支援單節、單欄的直向純文字副本。複雜版式請在 Word 中核對。','行格線僅支援單節、單欄的直向純文字副本。複雜版面請在 Word 中核對。','Line grids require a single-section, single-column text copy in portrait orientation. Check complex layouts in Word.','A grelha de linhas exige uma cópia de texto na vertical, com uma secção e uma coluna. Verifique esquemas complexos no Word.'],
  ['文稿含签署、保护或锁定内容，未更改网格。','文件含簽署、保護或鎖定內容，格線未更改。','文件含簽署、保護或鎖定內容，格線未變更。','The document contains signed, protected or locked content. The grid was not changed.','O documento contém elementos assinados, protegidos ou bloqueados. A grelha não foi alterada.'],
  ['已有字符网格或不明确的节设置，请先在 Word 中核对。','已有字元格線或分節設定不明，請先在 Word 中核對。','已有字元格線或節設定不明，請先在 Word 中核對。','A character grid exists or section settings are unclear. Check in Word first.','Já existe uma grelha de caracteres ou as definições da secção são ambíguas. Verifique primeiro no Word.'],
  ['无法核实仅更改了行网格，已停止另存。','未能核實只有行格線更改，已停止另存。','無法確認只有行格線變更，已停止另存。','Could not verify that only the line grid changed. Saving stopped.','Não foi possível confirmar que só a grelha de linhas mudou. A gravação foi interrompida.'],
  ['此版心无法用整数网格间距表示所选行数，请调整行数。','版心無法以整數格距表示所選行數，請調整行數。','版心無法以整數格距表示所選行數，請調整行數。','The text area cannot fit this line count with an integer grid pitch. Adjust the line count.','A área de texto não admite estas linhas com um intervalo inteiro. Ajuste o número de linhas.'],
  ['无法可靠核定 Word 正文默认样式的基准字距，请仅指定行数。','未能核實 Word 正文預設樣式的基準字距，請只指定行數。','無法確認 Word 內文預設樣式的基準字距，請只指定行數。','Cannot verify the default Word body character spacing. Set the line count only.','Não foi possível verificar o espaçamento predefinido dos caracteres no Word. Defina só as linhas.'],

  ['西文字体','西文字體','西文字型','Latin font','Tipo de letra latino'],
  ['沿用原稿','沿用原稿','沿用原稿','Keep original','Manter o original'],
  ['清除西文字体','清除西文字體','清除西文字型','Clear Latin font','Limpar tipo de letra latino'],
  ['西文字体仅按名称试排，未检测安装状态。缺字可能替换，不下载或嵌入字体。请在 Word 中复核。','西文字體只按名稱預覽，未檢查是否已安裝。缺字可能由其他字體代替，不會下載或嵌入字體。請在 Word 中核對。','西文字型僅依名稱預覽，未檢查是否已安裝。缺字可能以其他字型替代，不會下載或嵌入字型。請在 Word 中核對。','The Latin font preview uses the font name only. Installation is not checked. Missing glyphs may be substituted. No fonts are downloaded or embedded. Check in Word.','A pré-visualização usa só o nome do tipo de letra latino, sem verificar a instalação. Os carateres em falta podem ser substituídos. Não se transferem nem incorporam tipos de letra. Verifique no Word.'],
  ['请选择列表中的西文字体，或清除设置以沿用原稿。','請選擇清單中的西文字體，或清除設定以沿用原稿。','請選取清單中的西文字型，或清除設定以沿用原稿。','Select a Latin font from the list or clear it to keep the original.','Escolha um tipo de letra latino da lista ou limpe a definição para manter o original.'],
  ['已保存排版规则，未包含文稿。','已儲存排版規則，未包含文件。','已儲存排版規則，未包含文件。','Formatting rules saved without the document.','Regras de formatação guardadas sem o documento.'],
  ['已请求导出，规则不包含文稿。','已要求匯出，規則不含文件。','已要求匯出，規則不含文件。','Export requested. The rules do not include the document.','Exportação pedida. As regras não incluem o documento.'],
  ['本次未完成导出，规则仍在面板中。','未完成匯出，規則仍保留在面板中。','未完成匯出，規則仍保留在面板中。','Export incomplete. The rules are still in the panel.','Exportação incompleta. As regras continuam no painel.'],
  ['无法导出规则，请检查文件名及可用空间。','無法匯出規則，請檢查檔案名稱及可用空間。','無法匯出規則，請檢查檔名與可用空間。','Cannot export rules. Check the file name and available space.','Não é possível exportar as regras. Verifique o nome do ficheiro e o espaço disponível.'],
  ['已选 {0} 类段落。选用后仍需在智能套版中确认段落并另存副本。','已選 {0} 類段落。選用後仍須在智能套版確認段落並另存副本。','已選 {0} 類段落。套用後仍須在智慧套版確認段落並另存副本。','Paragraph types selected · {0}. Confirm the paragraphs in Smart formatting and save a copy.','Tipos de parágrafo selecionados · {0}. Confirme os parágrafos na formatação inteligente e guarde uma cópia.'],
  ['仅分段显示普通正文，不还原分页、自动编号及页眉页脚。','僅分段顯示普通正文，不還原分頁、自動編號及頁首與頁尾。','僅分段顯示一般內文，不還原分頁、自動編號與頁首頁尾。','Only plain paragraphs are shown. Pagination, automatic numbering, headers and footers are omitted.','Mostram-se apenas parágrafos simples, sem paginação, numeração automática, cabeçalhos ou rodapés.'],
  ['已略过 {0} 处图表、域或受保护内容。','已略過 {0} 處圖表、欄位或受保護內容。','已略過 {0} 處圖表、功能變數或受保護內容。','Charts, tables, fields or protected items skipped · {0}.','Elementos ignorados (gráficos, tabelas, campos ou conteúdo protegido) · {0}.'],
  ['关闭即移除，不参与恢复。','關閉即移除，不會復原。','關閉即移除，不會復原。','Removed on close and excluded from recovery.','Removido ao fechar e excluído da recuperação.'],
  ['已关闭，不保留临时副本。','已關閉，不保留臨時副本。','已關閉，不保留暫存副本。','Closed. No temporary copy was kept.','Fechado. Não se manteve uma cópia temporária.'],
  ['请先在当前小节选中 1 至 50000 个字符。','請先在目前小節選取 1 至 50000 個字元。','請先在目前小節選取 1 至 50000 個字元。','Select 1 to 50000 characters in this section first.','Selecione primeiro entre 1 e 50000 caracteres nesta secção.'],
  ['请先关闭一份文稿。','請先關閉一份文件。','請先關閉一份文件。','Close a document first.','Feche primeiro um documento.'],
  ['工作台最多同时阅读 4 份 Word，当前还可打开 {0} 份。','工作區最多同時閱讀 4 份 Word，目前還可開啟 {0} 份。','工作區最多同時閱讀 4 份 Word，目前還可開啟 {0} 份。','Up to 4 Word files at a time. Slots available · {0}.','É possível ler até 4 ficheiros Word em simultâneo. Vagas disponíveis · {0}.'],
  ['正在读取第 {0} / {1} 份 Word…','正在讀取第 {0} / {1} 份 Word…','正在讀取第 {0} / {1} 份 Word…','Reading Word file {0} of {1}…','A ler o ficheiro Word {0} de {1}…'],
  ['摘录未另存或核对，不参与恢复。请先另存或关闭此标签。','摘錄未另存或核對，不會復原。請先另存或關閉此分頁。','摘錄未另存或核對，不會復原。請先另存或關閉此分頁。','This excerpt has not been saved separately or verified. It cannot be restored. Save it or close the tab first.','O excerto não foi guardado em separado nem verificado. Não pode ser recuperado. Guarde-o ou feche o separador primeiro.'],
  ['已核对所选副本，内容与当前稿一致。','已核對所選副本，內容與目前草稿一致。','已核對所選副本，內容與目前草稿一致。','The selected copy matches the current draft.','A cópia selecionada corresponde ao rascunho atual.'],
  ['副本不一致或无法读取，未变更保存状态。','副本不符或無法讀取，儲存狀態不變。','副本不符或無法讀取，儲存狀態不變。','The copy differs or cannot be read. Save status is unchanged.','A cópia difere ou não pode ser lida. O estado de gravação mantém-se.'],
  ['预览已暂停','預覽已暫停','預覽已暫停','Preview paused','Pré-visualização em pausa'],
  ['请检查设置后继续。','請檢查設定後繼續。','請檢查設定後繼續。','Check the settings before continuing.','Verifique as definições antes de continuar.'],

  // Recovery, including consent, local data retention and destructive choices.
  ['只读普通 DOCX，可多选，最多同时阅读 4 份，每份不超过 8 MiB','唯讀普通 DOCX，可選多份，同時最多閱讀 4 份，每份不超過 8 MiB','唯讀一般 DOCX，可複選，同時最多閱讀 4 份，每份不超過 8 MiB','Standard DOCX files, read only. Open up to 4 at a time, no more than 8 MiB each.','Leitura de documentos DOCX normais. Selecione até 4 em simultâneo, com 8 MiB no máximo cada.'],
  ['本机恢复已开启','本機復原已啟用','本機復原已開啟','Local recovery is on','Recuperação local ativa'],
  ['本浏览器仅保留一个工作台恢复点，包括最近关闭和撤销记录。关闭会删除本机恢复点，当前编辑内容保留。','此瀏覽器只保留一個工作區復原點，包括最近關閉的文件及復原操作記錄。停用會刪除本機復原點，保留目前編輯內容。','此瀏覽器僅保留一個工作區復原點，包含最近關閉的文件與復原操作紀錄。關閉會刪除本機復原點，保留目前編輯內容。','This browser keeps one workspace recovery point, including recently closed drafts and undo history. Turning recovery off deletes that point but keeps your current edits.','Este navegador guarda um ponto de recuperação com os rascunhos fechados recentemente e o histórico de anulação. Desativar apaga esse ponto e mantém as alterações em curso.'],
  ['立即保存恢复点','立即儲存復原點','立即儲存復原點','Save recovery point now','Guardar ponto de recuperação agora'],
  ['关闭并清除','停用並清除','關閉並清除','Turn off and clear','Desativar e apagar'],
  ['开启本机恢复？','啟用本機復原？','開啟本機復原？','Enable local recovery?','Ativar a recuperação local?'],
  ['仅助手草稿（含最近关闭）、附件、撤销内容会以明文自动保存在本浏览器，退出后保留。Word 只读标签及摘录不参与恢复。共用设备请勿开启。随时可关闭并清除。','只有助手草稿（包括最近關閉的草稿）、附件及復原操作記錄會以明文自動儲存在此瀏覽器，退出後保留。Word 唯讀分頁及摘錄不會復原。共用裝置請勿啟用。可隨時停用並清除。','僅助手草稿（含最近關閉的草稿）、附件與復原操作紀錄會以明文自動儲存在此瀏覽器，結束後保留。Word 唯讀分頁與摘錄不會復原。共用裝置請勿開啟。可隨時關閉並清除。','This browser automatically stores only assistant drafts (including recently closed ones), attachments and undo history in plain text, even after you exit. Read-only Word tabs and excerpts are excluded. Do not enable this on a shared device. You can turn it off and clear the data at any time.','O navegador guarda automaticamente em texto simples apenas os rascunhos do assistente (incluindo os fechados recentemente), anexos e histórico de anulação, mesmo após sair. Excluem-se separadores Word só de leitura e excertos. Não ative em dispositivos partilhados. Pode desativar e apagar os dados a qualquer momento.'],
  ['同意并开启','同意並啟用','同意並開啟','Agree and enable','Aceitar e ativar'],
  ['找到 {0} 个标签和 {1} 份最近关闭。恢复后将继续在本浏览器明文保存稿件、附件及撤销内容，直到关闭并清除。','找到 {0} 個分頁及 {1} 份最近關閉的文件。復原後，此瀏覽器會繼續以明文儲存草稿、附件及復原操作記錄，直至停用並清除。','找到 {0} 個分頁與 {1} 份最近關閉的文件。復原後，此瀏覽器會繼續以明文儲存草稿、附件與復原操作紀錄，直到關閉並清除。','Tabs found · {0}. Recently closed · {1}. After recovery, this browser will keep saving drafts, attachments and undo history in plain text until you turn recovery off and clear the data.','Separadores encontrados · {0}. Fechados recentemente · {1}. Após recuperar, o navegador continuará a guardar rascunhos, anexos e histórico de anulação em texto simples até desativar e apagar os dados.'],
  ['恢复点损坏或包含当前无法安全打开的稿件。已保留原记录，未加载任何文稿。','復原點損壞或含暫時無法安全開啟的草稿。已保留原記錄，未載入任何文件。','復原點損毀或含目前無法安全開啟的草稿。已保留原紀錄，未載入任何文件。','The recovery point is damaged or contains drafts that cannot be opened safely. The original record was kept. No documents were loaded.','O ponto está danificado ou contém rascunhos que não é seguro abrir. Manteve-se o registo original. Nenhum documento foi carregado.'],
  ['恢复并继续自动保存','復原並繼續自動儲存','復原並繼續自動儲存','Restore and resume autosaving','Recuperar e retomar a gravação automática'],
  ['删除恢复点','刪除復原點','刪除復原點','Delete recovery point','Apagar ponto de recuperação'],
  ['确认删除本机恢复点？','確認刪除本機復原點？','確認刪除本機復原點？','Delete the local recovery point?','Apagar o ponto de recuperação local?'],
  ['包括其中的草稿、最近关闭和撤销记录。已另存的文件不受影响。','包括其中的草稿、最近關閉的文件及復原操作記錄。已另存的檔案不受影響。','包含其中的草稿、最近關閉的文件與復原操作紀錄。已另存的檔案不受影響。','This removes the drafts, recently closed items and undo history in it. Separately saved files are unaffected.','Apaga os rascunhos, os itens fechados recentemente e o histórico de anulação desse ponto. Os ficheiros guardados em separado não são afetados.'],
  ['确认删除','確認刪除','確認刪除','Confirm deletion','Confirmar eliminação'],
  ['退出工作台','退出工作區','離開工作區','Exit workspace','Sair da área de trabalho'],
  ['仅恢复助手草稿、最近关闭及撤销记录。Word 只读标签与摘录均不保留。清除并退出会丢弃未另存的修改。','只復原助手草稿、最近關閉的文件及復原操作記錄。不保留 Word 唯讀分頁與摘錄。清除並退出會捨棄未另存的修改。','僅復原助手草稿、最近關閉的文件與復原操作紀錄。不保留 Word 唯讀分頁與摘錄。清除並離開會捨棄未另存的變更。','Only assistant drafts, recently closed items and undo history can be restored. Read-only Word tabs and excerpts will not be kept. Clearing and exiting discards changes not saved separately.','Só serão recuperados os rascunhos do assistente, os itens fechados recentemente e o histórico de anulação. Os separadores Word só de leitura e os excertos não ficam guardados. Apagar e sair descarta as alterações não guardadas em separado.'],
  ['保留并退出','保留並退出','保留並離開','Keep and exit','Manter e sair'],
  ['清除并退出','清除並退出','清除並離開','Clear and exit','Apagar e sair'],
  ['放弃本窗口修改并退出','捨棄此視窗的修改並退出','捨棄此視窗的變更並離開','Discard changes in this window and exit','Descartar alterações desta janela e sair'],
  ['退出并放弃未保存的修改？','退出並捨棄未儲存的修改？','離開並捨棄未儲存的變更？','Exit and discard unsaved changes?','Sair e descartar alterações por guardar?'],
  ['共 {0} 份未保存或未核对（含最近关闭）。退出后无法恢复。','尚未儲存或核對的文件共 {0} 份（包括最近關閉）。退出後無法復原。','尚未儲存或核對的文件共 {0} 份（含最近關閉）。離開後無法復原。','Unsaved or unverified drafts, including recently closed ones · {0}. They cannot be recovered after you exit.','Rascunhos por guardar ou verificar, incluindo os fechados recentemente · {0}. Não poderão ser recuperados após sair.'],
  ['查看未保存稿','查看未儲存草稿','檢視未儲存草稿','View unsaved drafts','Ver rascunhos por guardar'],
  ['放弃修改并退出','捨棄修改並退出','捨棄變更並離開','Discard changes and exit','Descartar alterações e sair'],
  ['关闭临时标签？','關閉臨時分頁？','關閉暫存分頁？','Close temporary tab?','Fechar separador temporário?'],
  ['关闭后无法恢复。','關閉後無法復原。','關閉後無法復原。','This tab cannot be restored after closing.','Não poderá recuperar este separador depois de o fechar.'],
  ['关闭后无法恢复。尚未另存或核对，修改可能丢失。','關閉後無法復原。尚未另存或核對，修改可能遺失。','關閉後無法復原。尚未另存或核對，變更可能遺失。','This tab cannot be restored after closing. Unsaved or unverified changes may be lost.','Não poderá recuperar este separador depois de o fechar. As alterações por guardar ou verificar podem perder-se.'],
  ['关闭标签？','關閉分頁？','關閉分頁？','Close tab?','Fechar separador?'],
  ['关闭此稿','關閉此稿','關閉此稿','Close this draft','Fechar este rascunho'],
  ['先另存','先另存','先另存','Save a copy first','Guardar primeiro uma cópia'],
  ['移至最近关闭','移至最近關閉','移至最近關閉','Move to recently closed','Mover para fechados recentemente'],
  ['用选中文字新建草稿？','用所選文字新增草稿？','以選取文字新增草稿？','Create a draft from the selection?','Criar um rascunho a partir da seleção?'],
  ['仅复制所选的 {0} 个字符，不带格式、图表、域或原文件信息。只读标签保留。新稿不进入本机恢复或最近关闭，需要保留请另存助手草稿。','只複製選取的 {0} 個字元，不含格式、圖表、欄位或原檔案資料。唯讀分頁會保留。新稿不納入本機復原或最近關閉，如需保留請另存助手草稿。','僅複製選取的 {0} 個字元，不含格式、圖表、功能變數或原始檔案資訊。唯讀分頁會保留。新稿不納入本機復原或最近關閉，如需保留請另存助手草稿。','Copy only the selected characters ({0}), without formatting, charts, fields or original file details. The read-only tab stays open. The new draft is excluded from recovery and recently closed items. Save it separately to keep it.','Copiar apenas os caracteres selecionados ({0}), sem formatação, gráficos, campos nem dados do ficheiro original. O separador só de leitura mantém-se. O rascunho fica fora da recuperação e dos itens fechados recentemente. Guarde-o em separado para o conservar.'],
  ['新建纯文字稿','新增純文字稿','新增純文字稿','Create plain text draft','Criar rascunho de texto simples'],
  ['其他窗口已更新或清除恢复点，本窗口不会覆盖。请另存当前稿。','其他視窗已更新或清除復原點，此視窗不會覆寫。請另存目前草稿。','其他視窗已更新或清除復原點，此視窗不會覆寫。請另存目前草稿。','Another window updated or cleared the recovery point. This window will not overwrite it. Save a copy of this draft.','Outra janela atualizou ou apagou o ponto de recuperação. Esta janela não o substituirá. Guarde uma cópia do rascunho.'],
  ['恢复点不可用，请检查本机存储、稿件内容或 8 MiB 上限。旧恢复点可能仍在本机。','復原點無法使用，請檢查本機儲存空間、草稿內容或 8 MiB 上限。舊復原點可能仍在本機。','復原點無法使用，請檢查本機儲存空間、草稿內容或 8 MiB 上限。舊復原點可能仍在本機。','Recovery point unavailable. Check local storage, the draft and the 8 MiB limit. The previous recovery point may still be on this device.','Ponto de recuperação indisponível. Verifique o armazenamento local, o rascunho e o limite de 8 MiB. O ponto anterior poderá continuar neste dispositivo.'],
  ['本机恢复点已删除，后续修改仅留在当前工作台。','已刪除本機復原點，往後的修改只留在目前工作區。','已刪除本機復原點，之後的變更僅留在目前工作區。','Local recovery point deleted. Further changes stay in this workspace only.','Ponto de recuperação local apagado. As novas alterações ficam só nesta área de trabalho.'],
  ['本机恢复点已更新，正式稿仍需另存。','本機復原點已更新，正式稿仍需另存。','本機復原點已更新，正式稿仍需另存。','Recovery point updated. Save the final document separately.','Ponto de recuperação atualizado. Guarde o documento final em separado.'],
  ['已开启本机恢复。下次进入工作台请点击本机恢复，选择恢复。','已啟用本機復原。下次進入工作區請按本機復原，再選擇復原。','已開啟本機復原。下次進入工作區請按本機復原，再選擇復原。','Local recovery enabled. Next time, choose Local recovery and then Restore.','Recuperação local ativada. Na próxima vez, escolha Recuperação local e depois Recuperar.'],
  ['恢复记录标识损坏，未覆盖。请检查浏览器站点存储。','復原記錄識別碼損壞，未覆寫。請檢查瀏覽器的網站儲存空間。','復原紀錄識別碼損毀，未覆寫。請檢查瀏覽器的網站儲存空間。','Invalid recovery record ID. Nothing was overwritten. Check browser site storage.','ID de recuperação inválido. Nada foi substituído. Verifique os dados do site no navegador.'],
  ['当前已有稿件，请先另存并退出，再从空工作台恢复。','已有草稿，請先另存並退出，再從空白工作區復原。','已有草稿，請先另存並離開，再從空白工作區復原。','Drafts are already open. Save them separately and exit, then restore from an empty workspace.','Já há rascunhos abertos. Guarde-os em separado e saia. Recupere a partir de uma área vazia.'],
  ['已从本机恢复，修改会自动更新本机恢复点。','已從本機復原，修改會自動更新本機復原點。','已從本機復原，變更會自動更新本機復原點。','Restored locally. Changes automatically update the recovery point.','Recuperação local concluída. As alterações atualizam automaticamente o ponto de recuperação.'],
  ['已开启本机恢复，正式文件仍需另存。','已啟用本機復原，正式文件仍需另存。','已開啟本機復原，正式文件仍需另存。','Local recovery is on. Save the final document separately.','A recuperação local está ativa. Guarde o documento final em separado.'],
  ['只读文稿 · 原件保持不变。关闭后请重新选择文件。','唯讀文件 · 原件不變。關閉後請重新選取檔案。','唯讀文件 · 原檔不變。關閉後請重新選取檔案。','Read only · The original is unchanged. Select the file again after closing.','Só de leitura · O original não muda. Volte a selecionar o ficheiro depois de fechar.'],
  ['临时纯文字稿 · 退出前请另存助手草稿。','臨時純文字稿 · 退出前請另存助手草稿。','暫存純文字稿 · 離開前請另存助手草稿。','Temporary plain text · Save an assistant draft before exiting.','Texto simples temporário · Guarde um rascunho do assistente antes de sair.'],
  ['已请求下载。请点「核对副本」选择下载文件，核对成功后才标记为已保存。','已要求下載。請按「核對副本」選取下載的檔案，核對成功後才標記為已儲存。','已要求下載。請按「核對副本」選取下載的檔案，核對成功後才標記為已儲存。','Download requested. Choose Verify copy and select the downloaded file. It is marked as saved only after verification.','Transferência pedida. Escolha Verificar cópia e selecione o ficheiro transferido. Só será marcado como guardado após a verificação.'],
  ['草稿已保存，回读内容一致。','草稿已儲存，重新讀取的內容一致。','草稿已儲存，重新讀取的內容一致。','Draft saved and read back successfully. Contents match.','Rascunho guardado e relido. O conteúdo coincide.'],
  ['未能确认保存成功，请保留当前标签。','未能確認儲存成功，請保留目前分頁。','無法確認儲存成功，請保留目前分頁。','Save could not be confirmed. Keep this tab open.','Não foi possível confirmar a gravação. Mantenha este separador aberto.'],

  // Optional quote pairs and table borders. Source text and previews stay verbatim.
  ['提示','提示','提示','Tip','Sugestão'],
  ['中文段内直引号，建议成对替换','中文段落內有直引號，建議成對替換','中文段落中有直引號，建議成對取代','Replace straight quotation marks in Chinese text as a pair','Substituir em par as aspas retas no texto chinês'],
  ['中文标点建议 · 成对核对后单独修改','中文標點建議 · 逐對核對後單獨修改','中文標點建議 · 逐對核對後個別修改','Chinese punctuation · Check and change each pair separately','Pontuação chinesa · Verifique e altere cada par em separado'],
  ['引号修正会改动文字，须在末尾逐对勾选。行政编号、引用和原稿均需复核。','修正引號會更改文字，須在清單末逐對勾選。請核對行政編號、引文及原稿。','修正引號會變更文字，須在清單末逐對勾選。請核對行政編號、引文與原稿。','Correcting quotation marks changes the text. Select each pair at the end of the list. Check official reference numbers, quotations and the original.','Corrigir aspas altera o texto. Selecione cada par no fim da lista. Verifique a numeração administrativa, as citações e o original.'],
  ['第 {0} 段 · 第 {1} 位 · 成对引号','第 {0} 段 · 第 {1} 位 · 成對引號','第 {0} 段 · 第 {1} 位 · 成對引號','Paragraph {0} · Position {1} · Quote pair','Parágrafo {0} · Posição {1} · Par de aspas'],
  ['第 {0} 段','第 {0} 段','第 {0} 段','Paragraph {0}','Parágrafo {0}'],
  ['表 {0} 转为三线表','將表 {0} 轉為三線表','將表 {0} 轉為三線表','Apply three horizontal rules to table {0}','Aplicar três linhas horizontais à tabela {0}'],
  ['表 {0} · {1} 行 × {2} 列','表 {0} · {1} 行 × {2} 欄','表 {0} · {1} 列 × {2} 欄','Table {0} · Rows × columns · {1} × {2}','Tabela {0} · Linhas × colunas · {1} × {2}'],
  ['表 {0} · {1} 行 × 未知 列','表 {0} · {1} 行 · 欄數不明','表 {0} · {1} 列 · 欄數不明','Table {0} · Rows · {1} · Column count unknown','Tabela {0} · Linhas · {1} · Número de colunas desconhecido'],
  ['原稿 · 保留原表内容、列宽及行列顺序','原稿 · 保留原表內容、欄寬及行欄次序','原稿 · 保留原表內容、欄寬與列欄順序','Original · Keep contents, column widths and row and column order','Original · Manter conteúdo, larguras e ordem das linhas e colunas'],
  ['套版 · 改为三线表 · 表顶、首行下方与表底三条横线','套版 · 改為三線表 · 表頂、首行下方及表底三條橫線','套版 · 改為三線表 · 表頂、首列下方與表底三條橫線','Formatted · Three horizontal rules at the top, below the first row and at the bottom','Formatada · Três linhas horizontais no topo, sob a primeira linha e na base'],
  ['含嵌套表格。','內含巢狀表格。','包含巢狀表格。','Contains nested tables.','Contém tabelas aninhadas.'],
  ['含合并或跨列单元格。','含合併或跨欄儲存格。','包含合併或跨欄儲存格。','Contains merged cells or cells spanning columns.','Contém células unidas ou que abrangem várias colunas.'],
  ['表内含图片或对象。','表內含圖片或物件。','表格含圖片或物件。','The table contains images or objects.','A tabela contém imagens ou objetos.'],
  ['至少需要一行表头和一行数据。','至少需要一行欄標題及一行資料。','至少需要一列欄名與一列資料。','A header row and at least one data row are required.','É necessário um cabeçalho e pelo menos uma linha de dados.'],
  ['表格属性或列宽不适用。','表格屬性或欄寬不適用。','表格屬性或欄寬不適用。','Unsupported table properties or column widths.','Propriedades da tabela ou larguras de coluna incompatíveis.'],
  ['行列不齐或含多行表头。','行欄不齊或有多行欄標題。','列欄不齊或有多列欄名。','Uneven rows or columns, or a multi-row header.','Linhas ou colunas irregulares, ou cabeçalho com várias linhas.'],
  ['表格结构或格式复杂，请在 Word 中处理。','表格結構或格式複雜，請在 Word 中處理。','表格結構或格式複雜，請在 Word 中處理。','Complex table structure or formatting. Use Word.','A estrutura ou formatação da tabela é complexa. Use o Word.'],
  ['文稿含签署、保护或锁定内容，请保留原件。','文件含簽署、保護或鎖定內容，請保留原件。','文件含簽署、保護或鎖定內容，請保留原檔。','The document contains signed, protected or locked content. Keep the original.','O documento contém elementos assinados, protegidos ou bloqueados. Conserve o original.'],
  ['无法确认文稿的保护状态。','未能確認文件的保護狀態。','無法確認文件的保護狀態。','Cannot verify document protection.','Não é possível verificar a proteção do documento.'],
  ['引号、原文或保护状态已变化，请重新检查并成对选择。','引號、原文或保護狀態已更改，請重新檢查並成對選取。','引號、原文或保護狀態已變更，請重新檢查並成對選取。','Quotation marks, source text or protection changed. Check again and select whole pairs.','As aspas, o texto ou a proteção mudaram. Volte a verificar e selecione pares completos.'],
  ['无法核实引号副本的完整性，已停止另存。','未能核實引號副本的完整性，已停止另存。','無法確認引號副本的完整性，已停止另存。','Could not verify the copy after quote changes. Saving stopped.','Não foi possível verificar a cópia após alterar as aspas. A gravação foi interrompida.'],
  ['无法确认只有选中表格的边框发生变化，已停止生成副本。','未能確認只有已選表格的框線更改，已停止產生副本。','無法確認只有選取表格的框線變更，已停止產生副本。','Could not verify that only the selected table borders changed. Copy generation stopped.','Não foi possível verificar que só mudaram os limites das tabelas selecionadas. A criação da cópia foi interrompida.'],
  ['添加一份或多份普通 .docx 文档','加入一份或多份普通 .docx 文件','新增一份或多份一般 .docx 文件','Add one or more standard .docx files','Adicionar um ou mais ficheiros .docx normais'],
  ['先逐份预检，再勾选标题或正文。默认不选中任何段落。','先逐份預檢，再勾選標題或正文。預設不選取任何段落。','先逐份預檢，再勾選標題或內文。預設不選取任何段落。','Check each file first, then select headings or body text. No paragraphs are selected by default.','Verifique cada ficheiro e depois selecione os títulos ou o texto. Não há parágrafos selecionados por predefinição.'],
  ['沿用打开面板时选定的段落规则，纸张和页边距保留原稿设置。','沿用開啟面板時所選的段落規則，紙張及頁面邊界維持原稿設定。','沿用開啟面板時所選的段落規則，紙張與頁面邊界維持原稿設定。','Uses the paragraph rules selected when the panel opened. Original paper and margins are preserved.','São usadas as regras de parágrafo selecionadas ao abrir o painel. Mantêm-se o papel e as margens originais.'],
  ['原稿列示主要文字样式。套版统一选中段的东亚字体和字号，保留原文与行内强调。核对时显示样式示意，字体和分页以 Word 为准。','原稿列出主要文字樣式。套版統一已選段落的東亞字體及字體大小，保留原文及行內強調。預覽僅供參考，字體及分頁以 Word 為準。','原稿列出主要文字樣式。套版統一選取段落的東亞字型與字型大小，保留原文與行內強調。預覽僅供參考，字型與分頁以 Word 為準。','The original shows the main text styles. Formatting applies a uniform East Asian font and size to selected paragraphs. Text and inline emphasis stay intact. The preview is approximate. Check fonts and pagination in Word.','O original mostra os principais estilos. A formatação uniformiza as letras do leste asiático e o tamanho nos parágrafos selecionados, preservando o texto e o destaque. Confirme os tipos de letra e a paginação no Word.'],
  ['文档没有可选段落。','文件沒有可選段落。','文件沒有可選段落。','No selectable paragraphs.','Não há parágrafos selecionáveis.'],
  ['本文件未选段，将跳过。','此文件未選取段落，將會略過。','此文件未選取段落，將略過。','No paragraphs selected. This file will be skipped.','Sem parágrafos selecionados. Este ficheiro será ignorado.'],
  ['没有可安全调整的段落，保留原件。','沒有可安全調整的段落，保留原件。','沒有可安全調整的段落，保留原檔。','No paragraphs can be adjusted safely. The original is preserved.','Nenhum parágrafo pode ser ajustado em segurança. O original é mantido.'],

  // Requests, confirmed saves and verification are deliberately distinct.
  ['正在生成并回读 Word 副本…','正在產生並重新讀取 Word 副本…','正在產生並重新讀取 Word 副本…','Creating and reading back the Word copy…','A criar e a reler a cópia do Word…'],
  ['未收到保存确认，样式与预演仍保留。','未收到儲存確認，樣式及預覽仍保留。','未收到儲存確認，樣式與預覽仍保留。','No save confirmation received. Styles and preview are still available.','Gravação não confirmada. Os estilos e a pré-visualização continuam disponíveis.'],
  ['已核对 {0} 段并保存副本。','已核對 {0} 段並儲存副本。','已核對 {0} 段並儲存副本。','Paragraphs checked · {0}. Copy saved.','Parágrafos verificados · {0}. Cópia guardada.'],
  ['已核对 {0} 段并请求另存，请在目标位置确认副本。','已核對 {0} 段並要求另存，請在儲存位置確認副本。','已核對 {0} 段並要求另存，請在儲存位置確認副本。','Paragraphs checked · {0}. Save requested. Check the copy at the destination.','Parágrafos verificados · {0}. Gravação pedida. Confirme a cópia no destino.'],
  ['等待预检','等待預檢','等待預檢','Awaiting preflight','A aguardar verificação prévia'],
  ['预检中','正在預檢','預檢中','Checking','A verificar'],
  ['已预检','已預檢','已預檢','Preflight complete','Verificação prévia concluída'],
  ['预检未通过','未通過預檢','未通過預檢','Preflight failed','Falha na verificação prévia'],
  ['生成并回读中','正在產生並重新讀取','正在產生並重新讀取','Creating and reading back','A criar e a reler'],
  ['已回读，待另存','已重新讀取，待另存','已重新讀取，待另存','Read back, ready to save','Cópia relida, por guardar'],
  ['请求另存中','正在要求另存','正在要求另存','Requesting save','A pedir gravação'],
  ['已收到保存回执','已收到儲存回條','已收到儲存回覆','Save confirmed','Gravação confirmada'],
  ['已请求另存，请核对文件','已要求另存，請核對檔案','已要求另存，請核對檔案','Save requested. Check the file','Gravação pedida. Verifique o ficheiro'],
  ['请重试另存','請重試另存','請重試另存','Try saving again','Tente guardar de novo'],
  ['{0} / {1} 项','{0} / {1} 項','{0} / {1} 項','Items · {0} / {1}','Itens · {0} / {1}'],
  ['预检结束 · {0} 份，失败 {1} 份。','預檢結束 · {0} 份，失敗 {1} 份。','預檢完成 · {0} 份，失敗 {1} 份。','Preflight complete · Files {0} · Failed {1}.','Verificação prévia concluída · Ficheiros {0} · Falhas {1}.'],
  ['另存请求结束 · {0} 份，失败 {1} 份。','另存要求結束 · {0} 份，失敗 {1} 份。','另存要求結束 · {0} 份，失敗 {1} 份。','Save requests finished · Files {0} · Failed {1}.','Pedidos de gravação concluídos · Ficheiros {0} · Falhas {1}.'],
  ['生成并回读结束 · {0} 份，失败 {1} 份。','產生及重新讀取結束 · {0} 份，失敗 {1} 份。','產生與重新讀取完成 · {0} 份，失敗 {1} 份。','Creation and read-back complete · Files {0} · Failed {1}.','Criação e releitura concluídas · Ficheiros {0} · Falhas {1}.'],
  ['请另存已回读的副本。','請另存已重新讀取的副本。','請另存已重新讀取的副本。','Save the copies that were read back.','Guarde as cópias que foram relidas.'],
  ['已取消或保存失败，可重新另存。','已取消或儲存失敗，可重新另存。','已取消或儲存失敗，可重新另存。','Save cancelled or failed. Try saving again.','Gravação cancelada ou falhada. Tente guardar de novo.'],
  ['未加载打包组件，请逐份另存。','未載入封裝元件，請逐份另存。','未載入封裝元件，請逐份另存。','Archive support unavailable. Save copies individually.','Compactação indisponível. Guarde cada cópia em separado.'],
  ['正在整理已回读的副本和逐项清单…','正在整理已重新讀取的副本及逐項清單…','正在整理已重新讀取的副本與逐項清單…','Preparing the copies and item list after read-back…','A preparar as cópias relidas e a lista de itens…'],
  ['未生成有效的 ZIP 文件。','未產生有效的 ZIP 檔案。','未產生有效的 ZIP 檔案。','No valid ZIP file was created.','Não foi criado um ficheiro ZIP válido.'],
  ['已取消或未能保存 ZIP。','已取消或未能儲存 ZIP。','已取消或無法儲存 ZIP。','ZIP save cancelled or failed.','A gravação do ZIP foi cancelada ou falhou.'],
  ['已收到 ZIP 保存回执。副本按面板序号命名，未收录原因见套版清单。','已收到 ZIP 儲存回條。副本以面板序號命名，未收錄原因見套版清單。','已收到 ZIP 儲存回覆。副本依面板序號命名，未收錄原因請見套版清單。','ZIP save confirmed. Copies use the panel numbers. See the list for reasons for omissions.','Gravação do ZIP confirmada. As cópias usam os números do painel. Consulte a lista para saber o motivo das exclusões.'],
  ['已请求另存 ZIP，请核对文件。副本按面板序号命名，未收录原因见套版清单。','已要求另存 ZIP，請核對檔案。副本以面板序號命名，未收錄原因見套版清單。','已要求另存 ZIP，請核對檔案。副本依面板序號命名，未收錄原因請見套版清單。','ZIP save requested. Check the file. Copies use the panel numbers. See the list for reasons for omissions.','Gravação do ZIP pedida. Verifique o ficheiro. As cópias usam os números do painel. Consulte a lista para saber o motivo das exclusões.'],
  ['已保留核对结果，可重试打包或逐份另存。','已保留核對結果，可重試封裝或逐份另存。','已保留核對結果，可再次封裝或逐份另存。','Review results retained. Retry packing or save each copy separately.','Resultados da verificação mantidos. Volte a compactar ou guarde cada cópia em separado.'],
  ['未添加。为限制内存占用，每次最多 20 份、合计 48 MB，请分批添加。','未加入。為限制記憶體用量，每次最多 20 份、合計 48 MB，請分批加入。','未新增。為限制記憶體用量，每次最多 20 份、合計 48 MB，請分批新增。','Nothing added. To limit memory use, add up to 20 files per batch, up to 48 MB in total.','Nada adicionado. Para limitar a memória, adicione até 20 ficheiros num total máximo de 48 MB por lote.'],
  ['未添加。新原稿与待另存的副本同名，请另开一批。','未加入。新原稿與待另存的副本同名，請另開一批。','未新增。新原稿與待另存的副本同名，請另開一批。','Nothing added. A new original has the same name as a pending copy. Start another batch.','Nada adicionado. Um novo original tem o mesmo nome de uma cópia por guardar. Inicie outro lote.'],

  ['按原文逐项对照，需要时再修正','逐項對照原文，需要時才修正','逐項比對原文，必要時再修正','Compare each item with the original before making changes','Compare cada item com o original antes de corrigir'],
  ['定位章节，联动预览页','定位章節並同步預覽頁面','定位章節並同步預覽頁面','Jump to a section and its preview page','Ir para a secção e a página de pré-visualização'],
  ['识别无格式的文字或 Word 文档','識別純文字或 Word 文件的結構','辨識純文字或 Word 文件的結構','Detect the structure of plain text or Word documents','Identificar a estrutura de texto simples ou de documentos do Word'],
  ['设定版心、字号、间距和标题层级','設定版心、字體大小、間距及標題層級','設定版心、字型大小、間距與標題階層','Set the text area, font size, spacing and heading levels','Definir a área de texto, o tamanho da letra, o espaçamento e os níveis dos títulos'],
  ['核对适用范围和来源，管理专用规则','核對適用範圍和來源，管理專用規則','核對適用範圍與來源，管理專用規則','Check scope and sources and manage custom rules','Verificar o âmbito e as fontes e gerir regras específicas'],
  ['预演改动，为每份 Word 另存副本','預覽改動，為每份 Word 文件另存副本','預覽變更，為每份 Word 文件另存副本','Preview changes and save a copy of each Word document','Pré-visualizar alterações e guardar uma cópia de cada documento do Word'],
  ['由 Excel 每行生成独立 Word 和草稿','按 Excel 每行資料產生獨立的 Word 文件及草稿','依 Excel 每列資料產生獨立的 Word 文件與草稿','Create a Word document and draft for each Excel row','Criar um documento do Word e um rascunho por linha do Excel'],

  ['检查范围','檢查範圍','檢查範圍','Check scope','Âmbito da verificação'],
  ['文字校验','文字檢查','文字檢查','Text check','Verificar texto'],
  ['公文参考','公文參考','公文參考','Official document reference','Referência para documentos oficiais'],
  ['原文净化','清理原文','清理原文','Clean up text','Limpar texto'],
  ['选择本页可修项','選取本頁可修正項目','選取本頁可修正的項目','Select fixes on this page','Selecionar correções desta página'],
  ['修改选中项','修正所選項目','修正所選項目','Apply selected fixes','Aplicar correções selecionadas'],
  ['修改选中 {0} 项','修正所選 {0} 項','修正選取的 {0} 項','Apply fixes ({0})','Aplicar correções ({0})'],
  ['定位','定位','定位','Locate','Localizar'],
  ['忽略','略過','略過','Ignore','Ignorar'],
  ['误报','誤報','誤報','False positive','Falso positivo'],
  ['修正','修正','修正','Fix','Corrigir'],
  ['仅本次检查有效，不上传原文','只在本次檢查生效，不會上載原文','僅本次檢查有效，不會上傳原文','This check only. The original text is not uploaded.','Só nesta verificação. O texto original não é enviado.'],
  ['{0} 项待核对','{0} 項待核對','{0} 項待核對','To review · {0}','Por verificar · {0}'],
  ['本次忽略 {0}','本次略過 {0}','本次略過 {0}','Ignored this time · {0}','Ignorados nesta verificação · {0}'],
  ['本次标记误报 {0}','本次標記誤報 {0}','本次標示誤報 {0}','Flagged as false positives · {0}','Falsos positivos assinalados · {0}'],
  ['受保护或含手工格式，只读','受保護或含手動格式，唯讀','受保護或含手動格式，唯讀','Protected or manually formatted. Read-only.','Protegido ou formatado manualmente. Só de leitura.'],

  ['阅读视图','閱讀檢視','閱讀檢視','Reading view','Modo de leitura'],
  ['页面排列','頁面排列','頁面排列','Page layout','Disposição das páginas'],
  ['纸张颜色','紙張顏色','紙張色彩','Paper colour','Cor do papel'],
  ['单页','單頁','單頁','Single','Uma'],
  ['双页','雙頁','雙頁','Two pages','Duas'],
  ['自动','自動','自動','Auto','Auto'],
  ['白色','白色','白色','White','Branco'],
  ['暖米','暖米色','暖米色','Cream','Creme'],
  ['浅绿','淺綠','淺綠','Mint','Menta'],
  ['只有一页，增加页面后并排显示','現時只有一頁，增加頁面後會並排顯示','目前只有一頁，增加頁面後會並排顯示','Only one page. A second page will appear alongside it.','Só há uma página. A segunda aparecerá ao lado.'],
  ['预览区较窄，已临时切为单页','預覽區較窄，暫時以單頁顯示','預覽區較窄，暫時改為單頁顯示','The preview is too narrow. Showing one page for now.','A área de pré-visualização é estreita. Por agora, é mostrada uma página.'],
  ['自动 · 当前双页','自動 · 現時雙頁','自動 · 目前雙頁','Auto · Two pages','Auto · Duas páginas'],
  ['自动 · 当前单页','自動 · 現時單頁','自動 · 目前單頁','Auto · One page','Auto · Uma página'],
  ['只改变屏幕显示，不影响打印','只改變畫面顯示，不影響列印','只改變螢幕顯示，不影響列印','Changes the screen view only, not the printed page.','Só altera a visualização no ecrã. Não afeta a impressão.'],

  ['多文档工作台','多份文件工作區','多文件工作區','Document workspace','Área de documentos'],
  ['文档中心','文件中心','文件中心','Document centre','Centro de documentos'],
  ['最近关闭','最近關閉','最近關閉','Recently closed','Fechados recentemente'],
  ['已开启本机恢复，• 表示未另存。','已啟用本機復原，• 表示尚未另存。','已開啟本機復原，• 表示尚未另存。','Local recovery is on. • marks a draft not yet saved separately.','A recuperação local está ativa. • indica um rascunho ainda não guardado separadamente.'],
  ['只在本次工作台中保留，• 表示未保存。','只保留於本次工作區，• 表示尚未儲存。','僅保留在本次工作區，• 表示尚未儲存。','Kept for this session only. • indicates unsaved changes.','Mantidos apenas nesta sessão. • indica alterações por guardar.'],
  ['中键关闭','按中鍵關閉','按中鍵關閉','Middle-click to close','Fechar com o botão do meio'],
  ['打开的文档','已開啟的文件','已開啟的文件','Open documents','Documentos abertos'],
  ['工作联系函、通知、对外通知、公告、温馨提示、通报、报告、会议纪要 · 仅限助手 JSON 草稿','工作聯絡函、通知、對外通知、公告、溫馨提示、通報、報告及會議紀要 · 僅限助手 JSON 草稿','工作聯絡函、通知、對外通知、公告、溫馨提醒、通報、報告及會議紀錄 · 僅限助手 JSON 草稿','Assistant JSON drafts only · Business letters, notices, external notices, announcements, reminders, circulars, reports and meeting minutes','Apenas rascunhos JSON do assistente · Cartas, avisos, avisos externos, anúncios, lembretes, circulares, relatórios e atas'],
  ['固定','固定','釘選','Pin','Fixar'],
  ['取消固定','取消固定','取消釘選','Unpin','Desafixar'],
  ['分组','分組','群組','Group','Agrupar'],
  ['左移','左移','向左移','Move left','Mover à esquerda'],
  ['右移','右移','向右移','Move right','Mover à direita'],
  // Single-draft handoff. None of these keys includes a file name or a draft title.
  ['分离当前稿件？','將目前稿件分拆至獨立視窗？','將目前稿件移至獨立視窗？','Detach this draft?','Separar este rascunho?'],
  ['分离','分拆','分離','Detach','Separar'],
  ['编辑权会移至独立窗口，原标签暂停编辑。关闭独立窗口会收回稿件。请保持主窗口打开。','稿件將移至獨立視窗編輯，原分頁暫停編輯。關閉獨立視窗後，稿件會返回原分頁。請保持主視窗開啟。','稿件將改在獨立視窗編輯，原分頁暫停編輯。關閉獨立視窗後，稿件會回到原分頁。請保持主視窗開啟。','Editing moves to a separate window. You cannot edit in the original tab until the draft returns. Closing the separate window returns the draft. Keep the main window open.','A edição passa para uma janela separada e fica suspensa no separador de origem. Ao fechar a janela separada, o rascunho volta ao separador. Mantenha a janela principal aberta.'],
  ['请先收回独立窗口。','請先將稿件收回主視窗。','請先將稿件收回主視窗。','Return the draft to the main window first.','Reintegre primeiro o rascunho na janela principal.'],
  ['本稿正在独立窗口中编辑，请先收回再保存。','此稿正在獨立視窗編輯，請先收回主視窗再儲存。','此稿正在獨立視窗編輯，請先收回主視窗再儲存。','This draft is being edited in a separate window. Return it to the main window before saving.','A edição decorre numa janela separada. Volte a colocar o rascunho na janela principal antes de o guardar.'],
  ['独立窗口正在编辑，主窗口保持打开。','正在獨立視窗編輯，請保持主視窗開啟。','正在獨立視窗編輯，請保持主視窗開啟。','Editing in a separate window. Keep the main window open.','Edição numa janela separada. Mantenha a janela principal aberta.'],
  ['此环境无法分离窗口，请在当前标签继续编辑。','目前無法分拆視窗，請在此分頁繼續編輯。','目前無法分離視窗，請在此分頁繼續編輯。','A separate window is unavailable. Continue editing in this tab.','Não é possível abrir uma janela separada. Continue a editar neste separador.'],
  ['稿件已收回主窗口，未确认的输入法组词不会写入。','稿件已收回主視窗。輸入法中未確認的文字不會寫入。','稿件已收回主視窗。輸入法尚未確認的文字不會寫入。','The draft is back in the main window. Text still being composed is not inserted.','O rascunho voltou à janela principal. O texto ainda não confirmado no método de introdução não é inserido.'],
  ['请先收回独立窗口，再退出工作台。','請先將稿件收回主視窗，再退出工作區。','請先將稿件收回主視窗，再離開工作區。','Return the draft to the main window before leaving the workspace.','Volte a colocar o rascunho na janela principal antes de sair do espaço de trabalho.'],
  ['稿件已收回，请在主窗口另存草稿。','稿件已收回，請在主視窗另存草稿。','稿件已收回，請在主視窗另存草稿。','The draft is back. Save a copy in the main window.','O rascunho está de volta. Guarde uma cópia na janela principal.'],
  ['仅在本次工作台保留修改。另存后可从文档中心打开副本，继续排版。','修改只保留於本次工作區。另存後可從文件中心開啟副本繼續排版。','變更僅保留在本次工作區。另存後可從文件中心開啟副本繼續排版。','Changes last only for this session. Save a copy and reopen it from the document centre to continue formatting.','As alterações só ficam nesta sessão. Guarde uma cópia e volte a abri-la no centro de documentos para continuar a formatação.'],
  ['标题与正文','標題及正文','標題與內文','Title and body','Título e texto'],
  ['保留 {0} 行表格、附件及落款','保留表格中的 {0} 行、附件及署名','保留表格中的 {0} 列、附件與署名','Table rows retained · {0}. Attachments and sign-off retained.','Linhas de tabela mantidas · {0}. Anexos e assinatura mantidos.'],
  ['纯文字摘录，不参与恢复，请另存','純文字摘錄不會復原，請另存','純文字摘錄不會復原，請另存','Plain text excerpt. Excluded from recovery. Save a copy.','Excerto de texto simples. Não entra na recuperação. Guarde uma cópia.'],
  ['另存将保留收发信息和 {0} 组附图或点位','另存時會保留收發資料及 {0} 組附圖或點位','另存時會保留收發資訊與 {0} 組附圖或點位','Saving a copy keeps sender and recipient details and {0} groups of images or locations.','A cópia mantém os dados do remetente e do destinatário e os grupos de imagens ou locais ({0}).'],
  ['主题含格式，请在原编辑器修改','主旨含格式，請在原編輯器修改','主旨含格式，請在原編輯器修改','Edit the formatted subject in the original editor.','Edite o assunto formatado no editor original.'],
  ['正文含格式，请在原编辑器修改','正文含格式，請在原編輯器修改','內文含格式，請在原編輯器修改','Edit the formatted body in the original editor.','Edite o texto formatado no editor original.'],
  ['分离窗口','分拆視窗','分離視窗','Detach window','Separar janela'],
  ['收回窗口','收回視窗','收回視窗','Reattach window','Reintegrar janela'],
  ['关闭标签','關閉分頁','關閉分頁','Close tab','Fechar separador'],
  ['关闭此标签','關閉此分頁','關閉此分頁','Close this tab','Fechar este separador'],
  ['核对副本','核對副本','核對副本','Verify copy','Verificar cópia'],
  ['另存草稿','另存草稿','另存草稿','Save draft as…','Guardar rascunho como…'],
  ['继续写一份工作联系函','繼續撰寫工作聯絡函','繼續撰寫工作聯絡函','Continue a business letter','Continuar uma carta de trabalho'],
  ['新建工作联系函或打开助手 .草稿.json。表格和附件随稿保留。','新增工作聯絡函或開啟助手的 .草稿.json 檔案。表格和附件會隨稿保留。','新增工作聯絡函或開啟助手的 .草稿.json 檔案。表格與附件會隨稿保留。','Start a letter or open a .草稿.json draft. Tables and attachments stay with the draft.','Crie uma carta ou abra um rascunho .草稿.json. As tabelas e os anexos ficam no rascunho.'],
  ['新建函件','新增函件','新增函件','New letter','Nova carta'],
  ['本机恢复','本機復原','本機復原','Local recovery','Recuperação local'],
  ['开','開','開','On','Ativa'],
  ['关','關','關','Off','Inativa'],
  ['异常','異常','異常','Error','Erro'],
  ['写入中','寫入中','寫入中','Saving','A guardar'],
  ['开启、恢复或清除本浏览器的工作台恢复点','啟用、還原或清除此瀏覽器的工作區復原點','啟用、還原或清除此瀏覽器的工作區復原點','Enable, restore or clear the workspace recovery point in this browser','Ativar, restaurar ou apagar o ponto de recuperação deste espaço de trabalho no navegador'],
  ['输入文书标题','輸入文件標題','輸入文件標題','Enter document title','Introduza o título do documento'],
  ['输入函件主题','輸入函件主旨','輸入函件主旨','Enter letter subject','Introduza o assunto da carta'],
  ['从这里开始起草正文…','在此開始撰寫正文…','在此開始撰寫內文…','Start writing here…','Comece a escrever aqui…'],
  ['文书主题','文件主旨','文件主旨','Document subject','Assunto do documento'],
  ['文书正文','文件正文','文件內文','Document body','Corpo do documento'],
  ['函件正文','函件正文','函件內文','Letter body','Corpo da carta'],
  ['标签分组','分頁分組','分頁群組','Group tabs','Agrupar separadores'],
  ['组名','組別名稱','群組名稱','Group name','Nome do grupo'],
  ['填写组名，或选择已有分组。留空即可移出分组。','輸入組別名稱或選擇現有組別。留空即可移出組別。','輸入群組名稱或選擇現有群組。留空即可移出群組。','Enter a group name or choose a group. Leave it blank to remove the tab from its group.','Introduza um nome ou selecione um grupo. Deixe em branco para retirar o separador do grupo.'],
  ['收回主窗口','收回主視窗','收回主視窗','Return to main window','Voltar à janela principal'],
  ['修改保留在主窗口，收回后另存。','修改保留在主視窗，收回後請另存。','變更保留在主視窗，收回後請另存。','Changes stay in the main window. Save a copy after returning.','As alterações ficam na janela principal. Guarde uma cópia quando voltar.'],
  ['本稿已移至独立窗口','本稿已移至獨立視窗','本稿已移至獨立視窗','This draft is in a separate window','Este rascunho está numa janela separada'],
  ['收回并继续编辑','收回並繼續編輯','收回並繼續編輯','Reattach and continue editing','Reintegrar e continuar a editar'],
  ['未保存','未儲存','尚未儲存','Unsaved','Por guardar'],
  ['{0} 字符','{0} 個字元','{0} 個字元','Characters · {0}','Caracteres · {0}'],

  ['联系函','聯絡函','聯絡函','Business letter','Carta de trabalho'],
  ['论文','論文','論文','Academic paper','Trabalho académico'],
  ['待确定','待確定','待確認','Undetermined','Por definir'],
  ['单位常用','機構常用','機構常用','Organisation preset','Predefinição da instituição'],
  ['论文通用','一般論文','一般論文','General academic','Formato académico geral'],
  ['自定义','自訂','自訂','Custom','Personalizado'],
  ['第 {0}–{1} 段，共 {2} 段','第 {0}–{1} 段，共 {2} 段','第 {0}–{1} 段，共 {2} 段','Paragraphs {0}–{1} of {2}','Parágrafos {0}–{1} de {2}'],
  ['套用 {0} 段 · 待核对 {1} 段','套用 {0} 段 · 待核對 {1} 段','套用 {0} 段 · 待核對 {1} 段','To format · {0}  To review · {1}','A formatar · {0}  A verificar · {1}'],
  ['展开本段','展開此段','展開本段','Expand paragraph','Expandir parágrafo'],
  ['采用第 {0} 段','採用第 {0} 段','採用第 {0} 段','Use paragraph {0}','Usar parágrafo {0}'],
  ['第 {0} 段角色','第 {0} 段的角色','第 {0} 段的角色','Role of paragraph {0}','Função do parágrafo {0}'],
  ['Word 选段套版','套用格式至所選 Word 段落','為選取的 Word 段落套版','Format selected Word paragraphs','Formatar parágrafos selecionados do Word'],
  ['只调整勾选段落的格式。表格、自动编号、图片和无法确认的内容保留原样。副本仅在本次窗口中保留，请在关闭前逐份另存或导出 ZIP。包内以序号对应原稿，含全部项目的处理清单。','只調整已選段落的格式。表格、自動編號、圖片和無法確認的內容均保留原樣。副本只保留於此視窗，關閉前請逐份另存或匯出 ZIP。壓縮檔以序號對應原稿，並附全部項目的處理清單。','只調整勾選段落的格式。表格、自動編號、圖片和無法確認的內容均維持原樣。副本僅保留在此視窗，關閉前請逐份另存或匯出 ZIP。壓縮檔以序號對應原稿，並附所有項目的處理清單。','Only selected paragraphs are formatted. Tables, automatic numbering, images and uncertain content stay unchanged. Copies are kept only in this window. Save them individually or export a ZIP before closing. The archive links copies to originals by number and lists all results.','Só são formatados os parágrafos selecionados. Tabelas, numeração automática, imagens e conteúdo incerto permanecem inalterados. As cópias só ficam nesta janela. Guarde cada uma ou exporte um ZIP antes de fechar. O arquivo associa as cópias aos originais por número e inclui todos os resultados.'],
  ['原稿与副本','原稿及副本','原稿與副本','Originals and copies','Originais e cópias'],
  ['添加 Word','加入 Word 文件','加入 Word 文件','Add Word files','Adicionar documentos do Word'],
  ['本文件套版样式','本文件的套用樣式','此文件的套版樣式','Style for this document','Estilo deste documento'],
  ['另存副本','另存副本','另存副本','Save a copy','Guardar cópia'],
  ['仅重试本件','僅重試此文件','只重試此文件','Retry this file','Repetir neste ficheiro'],
  ['重试预检','重試預檢','重試預檢','Retry preflight','Repetir verificação prévia'],
  ['移除','移除','移除','Remove','Remover'],
  ['选中可用正文','選取可用正文','選取可用內文','Select eligible body text','Selecionar texto elegível'],
  ['打开 Word','開啟 Word','開啟 Word','Open Word','Abrir Word'],
  ['只读','唯讀','唯讀','Read only','Só de leitura'],
  ['上一节','上一節','上一節','Previous section','Secção anterior'],
  ['下一节','下一節','下一節','Next section','Secção seguinte'],
  ['跳转阅读小节','跳至指定小節','跳至指定小節','Go to section','Ir para a secção'],
  ['Word 只读正文','Word 唯讀正文','Word 唯讀本文','Read-only Word text','Texto Word só de leitura'],
  ['选中文字另起草稿','用所選文字另起草稿','以選取文字另開草稿','Draft from selection','Criar rascunho com a selecção'],
  ['只处理勾选项。简单表格须单独勾选才会改成三线表。自动编号、图片及复杂结构保留原样。关闭前请逐份另存或导出 ZIP，包内按面板序号列出处理结果。','只處理已選項目。簡單表格須逐一勾選才會轉為三線表。保留自動編號、圖片及複雜結構。關閉前請另存或匯出 ZIP，清單按序號對應原稿。','僅處理勾選項目。簡單表格須逐一勾選才會轉為三線表。保留自動編號、圖片及複雜結構。關閉前請另存或匯出 ZIP，清單按順序對應原稿。','Only selected items change. Select each simple table individually for three-rule formatting. Numbering, images and complex content are preserved. Save copies or export the numbered ZIP before closing.','Só são alterados os elementos seleccionados. Seleccione cada tabela simples para aplicar três linhas horizontais. A numeração, as imagens e as estruturas complexas mantêm-se. Guarde ou exporte o ZIP numerado antes de fechar.'],
  ['选中全部可用段落','選取全部可用段落','選取所有可用段落','Select all eligible paragraphs','Seleccionar os parágrafos elegíveis'],
  ['待生成 {0} 份 · {1} 项','待產生 {0} 份 · {1} 項','待產生 {0} 份 · {1} 項','Pending copies · {0}  Items · {1}','Cópias pendentes · {0}  Itens · {1}'],
  ['选中全部可用','選取全部可用段落','選取所有可用段落','Select all eligible','Selecionar todos os elegíveis'],
  ['清空选择','清除選取','清除選取','Clear selection','Limpar seleção'],
  ['核对所选','核對所選項目','核對所選項目','Review selection','Verificar seleção'],
  ['返回选段','返回選取段落','返回選取段落','Back to selection','Voltar à seleção'],
  ['确认生成 {0} 份副本','確認產生 {0} 份副本','確認產生 {0} 份副本','Confirm copies ({0})','Confirmar cópias ({0})'],
  ['导出 ZIP（{0} 份）','匯出 ZIP（{0} 份）','匯出 ZIP（{0} 份）','Export ZIP ({0})','Exportar ZIP ({0})'],
  ['只打包已核对的副本和逐项清单，按本面板序号命名','只封裝已核對的副本和逐項清單，按此面板的序號命名','僅封裝已核對的副本與逐項清單，依此面板的序號命名','Pack verified copies and the item list only, using the numbers in this panel','Incluir apenas cópias verificadas e a lista de itens, usando a numeração deste painel'],
  ['待生成 {0} 份 · {1} 段','待產生 {0} 份 · {1} 段','待產生 {0} 份 · {1} 段','Pending copies · {0}  Paragraphs · {1}','Cópias pendentes · {0}  Parágrafos · {1}']
 ].map(row=>[row[0],row]));

 const us=new Map([['文档中心','Document center'],['纸张颜色','Paper color'],['单位常用','Organization preset'],['居中','Center'],
  ['仅在本次工作台保留修改。另存后可从文档中心打开副本，继续排版。','Changes last only for this session. Save a copy and reopen it from the document center to continue formatting.']]);
 function text(source,...args){
  if(typeof source!=='string')return source;
  const app=globalThis.letterAppLocale;
  const ui=app?.get?.()?.ui;
  if(source==='‹ 文档中心')return '‹ '+(globalThis.letterCenterStrings?.(ui)?.center||text('文档中心'));
  if(source==='工作联系函 · 独立编辑')return text('工作联系函')+' · '+text('独立编辑');
  if(source==='＋ 新建')return '＋ '+text('新建');
  if(source==='最近关闭 ({0})')return text('最近关闭')+' ('+(Number.isSafeInteger(args[0])&&args[0]>=0?args[0]:'{0}')+')';
  if(source==='{0} 个字符')return columns.has(ui)?text('{0} 字符',...args):
   (Number.isSafeInteger(args[0])&&args[0]>=0?args[0]+' 个字符':source);
  const key=shared.get(source);
  // The desktop bundle stores template.* under the stable Chinese catalogue ID.
  if(key?.startsWith('template.')&&app?.templateName)return app.templateName(source,ui)||source;
  if(key)return app?.text?.(key,source)||source;
  const row=rows.get(source);
  if(!row)return mappingWords.has(source)?(globalThis.letterBatchLabel?.(source)??source):source;
  const value=(ui==='en-US'&&us.get(source))||row[columns.get(ui)??0];
  return args.length?value.replace(/\{(\d+)\}/g,(slot,index)=>{
   const n=args[index];
   return Number.isSafeInteger(n)&&n>=0?String(n):slot;
  }):value;
 }

 // Keep only recognised control labels, never a panel's contents. A replacement
 // by the renderer invalidates a previous binding. Detached nodes can be collected.
 const originals=new WeakMap();
 function sourceOf(node,attr,current){
  const last=originals.get(node)?.get(attr);
  return last?.shown===current?last.raw:current;
 }
 function remember(node,attr,raw,shown){
  if(!originals.has(node))originals.set(node,new Map());
  originals.get(node).set(attr,{raw,shown});
 }
 function write(node,attr,allowed){
  const current=attr?node.getAttribute(attr):node.data;
  if(!current)return;
  const raw=sourceOf(node,attr,current);
  if(raw.length>160)return;
  const key=raw.trim();
  if(!key)return;
  const value=typeof allowed==='function'?allowed(key):allowed.includes(key)?text(key):null;
  if(!value){
   // tools.js can construct the heading in the active language before the
   // first apply. Remember it only on an exact match with its one trusted ID.
   if(Array.isArray(allowed)&&allowed.length===1&&shared.has(allowed[0])&&text(allowed[0])===key)
    remember(node,attr,raw.replace(key,()=>allowed[0]),current);
   return;
  }
  const shown=raw.replace(key,()=>value);
  if(shown===current)return;
  if(attr)node.setAttribute(attr,shown);
  else node.data=shown;
  remember(node,attr,raw,shown);
 }
 function caption(el,allowed){
  if(!el)return;
  for(let n=el.firstChild;n;n=n.nextSibling)if(n.nodeType===3)write(n,'',allowed);
  write(el,'aria-label',allowed);
  write(el,'title',allowed);
 }
 const one=(root,path)=>root.querySelector(':scope > '+path);
 function bind(root,path,...words){
  for(const el of root.querySelectorAll(':scope > '+path))caption(el,words);
 }
 function options(select,values){
  // Explicit option values alone are safe: the label of an implicit option is its value.
  if(!select)return;
  for(const [key,word] of Object.entries(values))bind(select,'option[value="'+key+'"]',word);
 }
 const cards={
  proof:['文字校验与净化','按原文逐项对照，需要时再修正'],
  outline:['大纲导航','定位章节，联动预览页'],
  format:['智能套版','识别无格式的文字或 Word 文档'],
  styles:['页面与样式','设定版心、字号、间距和标题层级'],
  profiles:['学校与机构','核对适用范围和来源，管理专用规则'],
  wordBatch:['批量套版','预演改动，为每份 Word 另存副本'],
  batch:['批量出文','由 Excel 每行生成独立 Word 和草稿']
 };
 function toolbox(box){
  bind(box,'header > h2#laToolboxLabel','文书工具');
  bind(box,'header > button.lt-close','关闭');
  for(const [id,[title,hint]] of Object.entries(cards)){
   const button=one(box,'.lt-cards > button[data-tool="'+id+'"]');
   if(!button)continue;
   write(button,'aria-label',[title]);
   bind(button,'b',title);
   bind(button,'small',hint);
  }
 }
 function countLabel(raw){
  const selected=/^修改选中 (\d+) 项$/.exec(raw);
  return selected?text('修改选中 {0} 项',+selected[1]):raw==='修改选中项'?text(raw):null;
 }
 function reviewCount(raw){
  const m=/^(\d+) 项待核对(?: · 本次忽略 (\d+))?(?: · 本次标记误报 (\d+))?( · 受保护或含手工格式，只读)?$/.exec(raw);
  if(!m)return;
  return [text('{0} 项待核对',+m[1]),m[2]&&text('本次忽略 {0}',+m[2]),
   m[3]&&text('本次标记误报 {0}',+m[3]),m[4]&&text('受保护或含手工格式，只读')].filter(Boolean).join(' · ');
 }
 function review(box){
  bind(box,'header > h2#laTextReviewLabel','文字校验与净化');
  bind(box,'header > button.lt-close','关闭');
  const pick=one(box,'.lt-choices > select');
  if(pick){
   write(pick,'aria-label',['检查范围']);
   options(pick,{company:'文字校验',official:'公文参考',clean:'原文净化'});
  }
  bind(box,'.lt-choices > button','重新检查');
  caption(one(box,'.lt-choices > .lt-status:not([data-warning])'),reviewCount);
  bind(box,'footer > button:not(.primary)','上一页','下一页','选择本页可修项');
  caption(one(box,'footer > button.primary'),countLabel);
  // Only a paired-quote suggestion has a disabled checkbox, a tip and this fixed source.
  // Never inspect the surrounding sample, a proposed replacement or other finding text.
  const note='中文标点建议 · 成对核对后单独修改';
  for(const tip of box.querySelectorAll(':scope > .lt-findings > article > label > input:disabled + span.lt-tip')){
   const source=one(tip.parentElement.parentElement,'.lt-actions > small');
   const n=source?.firstChild;
   if(n?.nodeType!==3||sourceOf(n,'',n.data)!==note)continue;
   caption(tip,['提示']);
   caption(tip.nextElementSibling,['中文段内直引号，建议成对替换']);
   caption(source,[note]);
  }
  bind(box,'.lt-findings > article > .lt-actions > button','定位','忽略','误报','修正','仅本次检查有效，不上传原文');
 }

 const layouts={single:'单页',double:'双页',auto:'自动'};
 const tones={white:'白色',warm:'暖米',green:'浅绿',dark:'深色'};
 function viewName(raw){
  const parts=raw.split(' · ');
  if(parts.length===3&&parts[0]==='阅读视图'&&Object.values(layouts).includes(parts[1])&&Object.values(tones).includes(parts[2]))
   return parts.map(word=>text(word)).join(' · ');
 }
 function reading(panel){
  write(panel,'aria-label',['阅读视图']);
  for(const group of panel.querySelectorAll(':scope > [role=group]')){
   write(group,'aria-label',['页面排列','纸张颜色']);
   for(const b of group.querySelectorAll(':scope > button[data-choice]')){
    const key=b.dataset.choice;
    if(Object.hasOwn(layouts,key))caption(b,[layouts[key]]);
    if(Object.hasOwn(tones,key))caption(b,[tones[key]]);
   }
  }
  bind(panel,'[role=status]','只有一页，增加页面后并排显示','预览区较窄，已临时切为单页',
   '自动 · 当前双页','自动 · 当前单页','只改变屏幕显示，不影响打印');
 }
 // A facing-page range uses U+2013. The editor's single-page meter only recognises digits.
 function pages(raw){
  const m=/^(A4|原稿|Original) · (?:(\d{1,7}(?:–\d{1,7})?) \/ (\d{1,7})(?: [页頁])?|1 (?:[页頁]|page|página))$/.exec(raw);
  if(!m)return;
  const paper=m[1]==='A4'?'A4':text('原稿');
  const fallback=paper+' · '+(m[2]?m[2]+' / '+m[3]:'1')+' 页';
  return globalThis.letterAppLocale?.text?.(m[2]?'surface.pageIndex':'surface.pageOne',fallback,
   {paper,page:m[2],total:m[3]})||fallback;
 }
 function preview(bar){
  bind(bar,'.navs > b.live','实时预览');
  bind(bar,'.navs > #edit','填写');
  bind(bar,'.navs > label.follow','跟随输入');
  bind(bar,'.navs > #less','缩小');
  bind(bar,'.navs > #plus','放大');
  bind(bar,'.navs > #fit','适应宽度');
  caption(one(bar,'.navs > #pages'),pages);
  const scale=one(bar,'.navs > #zoom');
  // The host parses the percentage to compute the next step.
  if(scale){
   if(!scale.hasAttribute('title'))scale.setAttribute('title','缩放');
   write(scale,'title',['缩放']);
  }
  caption(one(bar,'.navs > #laReadView'),viewName);
  const panel=one(bar,'#laReadOptions');
  if(panel)reading(panel);
 }
 function tabHeader(raw){
  const closed=/^最近关闭 \((\d+)\)$/.exec(raw);
  if(closed)return text('最近关闭 ({0})',+closed[1]);
  const recovery=/^本机恢复 · (开|关|异常|写入中)$/.exec(raw);
  if(recovery)return text('本机恢复')+' · '+text(recovery[1]);
  if(['‹ 文档中心','＋ 新建','打开草稿','打开 Word','最近关闭','开启、恢复或清除本浏览器的工作台恢复点',
   '工作联系函、通知、对外通知、公告、温馨提示、通报、报告、会议纪要 · 仅限助手 JSON 草稿',
   '只读普通 DOCX，可多选，最多同时阅读 4 份，每份不超过 8 MiB','收回主窗口','撤销','重做'].includes(raw))return text(raw);
 }
 // Fully rendered messages are accepted only on designated feedback controls.
 // In particular, a file name, issue body or arbitrary error is never a translation key.
 function message(raw){
  if(/[。…]$/.test(raw)&&rows.has(raw))return text(raw);
 }
 const recoveryActions=new Map([
  ['分离当前稿件？',['分离']],
  ['开启本机恢复？',['同意并开启']],
  ['本机恢复已开启',['立即保存恢复点','关闭并清除']],
  ['本机恢复',['恢复并继续自动保存','删除恢复点']],
  ['确认删除本机恢复点？',['确认删除']],
  ['退出工作台',['保留并退出','清除并退出','放弃本窗口修改并退出']],
  ['退出并放弃未保存的修改？',['查看未保存稿','放弃修改并退出']],
  ['关闭临时标签？',['关闭此稿','先另存']],
  ['关闭标签？',['关闭此稿','先另存','移至最近关闭']],
  ['用选中文字新建草稿？',['新建纯文字稿']]
 ]);
 function recoveryMessage(raw){
  let m=/^找到 (\d+) 个标签和 (\d+) 份最近关闭。恢复后将继续在本浏览器明文保存稿件、附件及撤销内容，直到关闭并清除。$/.exec(raw);
  if(m)return text('找到 {0} 个标签和 {1} 份最近关闭。恢复后将继续在本浏览器明文保存稿件、附件及撤销内容，直到关闭并清除。',+m[1],+m[2]);
  m=/^共 (\d+) 份未保存或未核对（含最近关闭）。退出后无法恢复。$/.exec(raw);
  if(m)return text('共 {0} 份未保存或未核对（含最近关闭）。退出后无法恢复。',+m[1]);
  m=/^仅复制所选的 (\d+) 个字符，不带格式、图表、域或原文件信息。只读标签保留。新稿不进入本机恢复或最近关闭，需要保留请另存助手草稿。$/.exec(raw);
  if(m)return text('仅复制所选的 {0} 个字符，不带格式、图表、域或原文件信息。只读标签保留。新稿不进入本机恢复或最近关闭，需要保留请另存助手草稿。',+m[1]);
  return message(raw);
 }
 function question(box){
  const controls=one(box,'.lt-options');
  if(!controls)return;
  // The first button is always Cancel. Other buttons can be draft titles
  // or personal group names, even when their text happens to be a command.
  bind(controls,'button:first-child','取消');
  const group=one(box,'input.lt-name');
  if(!group){
   const title=sourceOf(box,'aria-label',box.getAttribute('aria-label'));
   if(recoveryActions.has(title)){
    write(box,'aria-label',[title]);
    bind(box,'h2',title);
    // A close prompt can include the draft title itself.
    if(title!=='关闭标签？')caption(one(box,'p'),recoveryMessage);
    bind(controls,'button:not(:first-child)',...recoveryActions.get(title));
   }else if(title==='最近关闭'){
    write(box,'aria-label',['最近关闭']);
    bind(box,'h2','最近关闭');
    bind(box,'p','已开启本机恢复，• 表示未另存。','只在本次工作台中保留，• 表示未保存。');
   }
   return;
  }
  write(group,'aria-label',['组名']);
  write(box,'aria-label',['标签分组']);
  bind(box,'h2','标签分组');
  bind(box,'p','填写组名，或选择已有分组。留空即可移出分组。');
  bind(controls,'button:nth-child(2)','应用');
 }
 function tabCount(raw){
  const word=/^(\d+) 字符 · 只读$/.exec(raw);
  if(word)return text('{0} 字符',+word[1])+' · '+text('只读');
  const m=/^(未保存 · )?(\d+) 字符$/.exec(raw);
  if(m)return (m[1]?text('未保存')+' · ':'')+text('{0} 字符',+m[2]);
 }
 function tabStatus(raw){
  let m=/^工作台最多同时阅读 4 份 Word，当前还可打开 (\d) 份。$/.exec(raw);
  if(m)return text('工作台最多同时阅读 4 份 Word，当前还可打开 {0} 份。',+m[1]);
  m=/^正在读取第 (\d) \/ (\d) 份 Word…$/.exec(raw);
  return m?text('正在读取第 {0} / {1} 份 Word…',+m[1],+m[2]):message(raw);
 }
 function readerHint(raw){
  const m=/^(仅分段显示普通正文，不还原分页、自动编号及页眉页脚。)(?:已略过 (\d+) 处图表、域或受保护内容。)?(关闭即移除，不参与恢复。)$/.exec(raw);
  if(!m)return;
  const start=text(m[1]),parts=[start];
  if(m[2])parts.push(text('已略过 {0} 处图表、域或受保护内容。',+m[2]));
  return parts.concat(text(m[3])).join(start.endsWith('。')?'':' ');
 }
 // Only makePanel's built-in type IDs and count metadata. Tab captions,
 // group names, the subject, the body and read-only excerpts are out of scope.
 function editorHint(raw){
  const m=/^(工作联系函|公告|通知|对外通知|温馨提示|通报|报告|会议纪要)  \/  标题与正文(?: · (?:保留 (\d{1,3}) 行表格、附件及落款|(纯文字摘录，不参与恢复，请另存)|另存将保留收发信息和 (\d{1,2}) 组附图或点位))?(?: · (主题含格式，请在原编辑器修改))?(?: · (正文含格式，请在原编辑器修改))?$/.exec(raw);
  if(!m)return;
  if(!columns.has(globalThis.letterAppLocale?.get?.()?.ui))return raw;
  const kind=globalThis.letterAppLocale?.templateName?.(m[1])||m[1];
  return [kind+'  /  '+text('标题与正文'),m[2]&&text('保留 {0} 行表格、附件及落款',+m[2]),
   m[3]&&text(m[3]),m[4]&&text('另存将保留收发信息和 {0} 组附图或点位',+m[4]),
   m[5]&&text(m[5]),m[6]&&text(m[6])].filter(Boolean).join(' · ');
 }
 function tabs(box){
  const doc=box.ownerDocument;
  if(box.matches('main.lt-work.lt-child')&&box.parentElement===doc.body&&doc!==globalThis.document&&doc.URL==='about:blank')
   bind(doc.head,'title:only-of-type','工作联系函 · 独立编辑');
  write(box,'aria-label',['多文档工作台']);
  bind(box,'header.lt-bar > strong','多文档工作台','独立编辑');
  for(const b of box.querySelectorAll(':scope > header.lt-bar > button'))caption(b,tabHeader);
  bind(box,'header.lt-bar > label.lt-pref','中键关闭');
  bind(box,'header.lt-bar > span','修改保留在主窗口，收回后另存。');
  bind(box,'.lt-reader .lt-word-nav > button','上一节','下一节');
  for(const hint of box.querySelectorAll(':scope > .lt-stage > .lt-reader > .lt-paper > .lt-kicker'))caption(hint,readerHint);
  bind(box,'.lt-reader button.lt-extract','选中文字另起草稿');
  for(const field of box.querySelectorAll('.lt-reader .lt-word-nav > select,.lt-reader textarea.lt-word-text'))
   write(field,'aria-label',['跳转阅读小节','Word 只读正文']);
  const strip=one(box,'.lt-tabs');
  if(strip){
   write(strip,'aria-label',['打开的文档']);
   bind(strip,'.lt-head > button.lt-close','关闭此标签');
  }
  bind(box,'.lt-tools > button','撤销','重做','固定','取消固定','分组','左移','右移','分离窗口','收回窗口','关闭标签','核对副本','另存草稿');
  bind(box,'.lt-stage > .lt-empty > h2','继续写一份工作联系函','本稿已移至独立窗口');
  bind(box,'.lt-stage > .lt-empty > p','新建工作联系函或打开助手 .草稿.json。表格和附件随稿保留。');
  bind(box,'.lt-stage > .lt-empty > button','新建函件','收回并继续编辑');
  const path=box.classList.contains('lt-child')?'':'.lt-stage > ';
  for(const hint of box.querySelectorAll(':scope > '+path+'.lt-panel:not(.lt-reader) > .lt-paper > div.lt-kicker'))caption(hint,editorHint);
  for(const field of box.querySelectorAll(':scope > '+path+'.lt-panel > .lt-paper > :is(input.lt-subject,textarea.lt-body)')){
   write(field,'placeholder',['输入文书标题','输入函件主题','从这里开始起草正文…']);
   write(field,'aria-label',['文书主题','函件主题','文书正文','函件正文']);
  }
  caption(one(box,'footer.lt-foot > span:last-child:not([role])'),tabCount);
  caption(one(box,'footer.lt-foot > span[role=status]'),tabStatus);
  const prompt=one(box,'dialog.lt-question');
  if(prompt)question(prompt);
 }

 function gridLabel(raw){
  const m=/^副本写入每页 (\d{1,2}) 行的目标网格$/.exec(raw);
  if(m)return text('副本写入每页 {0} 行的目标网格',+m[1]);
  if(raw==='每行字数仅供预览，写入行网格请先留空字数'||raw==='写入行网格需先选用纸张与页边距')return text(raw);
 }
 function gridPitch(raw){
  // Keep measured tenths, including trailing zeros. Localise the label only.
  const m=/^目标每页 (\d{1,2}) 行 · 格高 (\d{1,4}\.\d) 磅 · (?:不限每行字数|每行 (\d{1,3}) 字 · 格宽 (\d{1,4}\.\d) 磅)(。正文的字号或行距超出目标格，实际行数或字数可能较少。)?$/.exec(raw);
  if(!m)return;
  const pt=n=>columns.get(globalThis.letterAppLocale?.get?.()?.ui)===4?n.replace('.',','):n;
  return text('目标每页 {0} 行 · 格高 {1} 磅',+m[1]).replace('{1}',pt(m[2]))+' · '+
   (m[3]?text('每行 {0} 字 · 格宽 {1} 磅',+m[3]).replace('{1}',pt(m[4])):text('不限每行字数'))+
   (m[5]?text(m[5]):'');
 }
 function stylesStatus(raw){
  const m=/^已选 (\d+) 类段落。选用后仍需在智能套版中确认段落并另存副本。$/.exec(raw);
  return m?text('已选 {0} 类段落。选用后仍需在智能套版中确认段落并另存副本。',+m[1]):message(raw);
 }
 const footerFaces={'宋体':'宋体','黑体':'黑体','楷体':'楷体','仿宋_GB2312':'仿宋_GB2312'};
 function footerHeading(raw){
  const m=/^页码示意 · 左侧装订 · (\S{2,12}) ([1-9]\d?(?:\.5)?) 磅$/.exec(raw);
  if(!m||!Object.hasOwn(footerFaces,m[1])||+m[2]<8||+m[2]>24)return;
  const size=columns.get(globalThis.letterAppLocale?.get?.()?.ui)===4?m[2].replace('.',','):m[2];
  return text('页码示意 · 左侧装订')+' · '+text(m[1])+' '+text('{0} 磅').replace('{0}',size);
 }
 function footerSample(preview){
  if(!preview)return;
  caption(one(preview,'strong'),footerHeading);
  // Only the position legend changes. The last span shows literal DOCX output.
  for(const label of preview.querySelectorAll(':scope > .ls-footer-line > span:first-child:not(:only-child)')){
   caption(label,raw=>{
    const m=/^(奇数页|偶数页) · (居中|靠左|靠右)$/.exec(raw);
    if(m)return text(m[1])+' · '+text(m[2]);
   });
  }
 }
 function styles(box){
  write(box,'aria-label',['页面与样式']);
  bind(box,'.ls-row > h2','页面与样式');
  bind(box,'.ls-row > button[name=close]','取消');
  bind(box,'.ls-row > button[name=save]','保存到本机');
  bind(box,'.ls-row > button[name=select]','选用规则');
  bind(box,'.ls-grid > .ls-edit > .ls-note:last-child','请先命名并保存，再点“选用规则”，下次启动即可恢复。未保存的修改仅本次有效。');
  const page=one(box,'.ls-grid > .ls-edit > details');
  if(page){
   bind(page,'summary','页面、版心与网格','页面、版心、网格与页码');
   bind(page,'label.ls-check > span','启用目标网格');
   bind(page,'label.ls-check > input[name=footer] + span','设置页码');
   bind(page,'.ls-fields > button[name=resetMargins]','恢复 25.4 mm');
   bind(page,'.ls-fields > label > span','纸张','上边距 (mm)','下边距 (mm)','左边距 (mm)','右边距 (mm)','每页行数','每行字数');
   bind(page,'.ls-fields > label > span','页码位置','页码格式','页码字体','页码字号（磅）');
   const field=name=>one(page,'.ls-fields > label > select[name='+name+']');
   options(field('footerPosition'),{center:'居中',inside:'内侧',outside:'外侧',left:'靠左',right:'靠右'});
   options(field('footerStyle'),{of:'第 1 页 共 8 页'});
   options(field('footerFont'),footerFaces);
   const columnsField=one(page,'.ls-fields > label > input[name=columns]');
   if(columnsField)write(columnsField,'placeholder',['留空仅设行数']);
   bind(page,'div.ls-note','纸张与边距随规则保存。智能套版默认保留原页面，另勾选后可在单节纯文字副本中应用。页码保持原样。',
    '纸张与边距随规则保存。智能套版默认保留原页面，另勾选后可在单节纯文字副本中应用。',
    '页码设置随规则保存。仅当原稿为单节纯文本且没有页眉页脚时，另行勾选后才写入副本。原稿和已有页码保持原样。',
    '目标行数/每行字数，受字号和实际排版影响，另存需单独确认。');
  }
  footerSample(one(box,'.ls-grid > .ls-show > .ls-footer-preview'));
  caption(one(box,'.ls-grid > .ls-show > .ls-pitch'),gridPitch);
  const fields=one(box,'.ls-grid > .ls-edit > fieldset > .ls-fields');
  if(fields){
   const latin=one(fields,'label > select[name=latin]');
   if(latin){
    bind(latin.parentElement,'span','西文字体');
    options(latin,{'':'沿用原稿'});
   }
   bind(fields,'button[name=clearLatin]','清除西文字体');
  }
  bind(box,'.ls-grid > .ls-show > strong','预览已暂停');
  bind(box,'.ls-grid > .ls-show > .ls-note:last-child','西文字体仅按名称试排，未检测安装状态。缺字可能替换，不下载或嵌入字体。请在 Word 中复核。');
  caption(one(box,'.ls-row > div[role=status]'),stylesStatus);
 }
 function formatStatus(raw){
  const m=/^已核对 (\d+) 段(并保存副本。|并请求另存，请在目标位置确认副本。)$/.exec(raw);
  return m?text('已核对 {0} 段'+m[2],+m[1]):message(raw);
 }
 function formatCounts(raw){
  if(raw==='输入后可预览段落结构')return text(raw);
  let m=/^(\d+) 个字符$/.exec(raw);
  if(m)return text('{0} 个字符',+m[1]);
  m=/^第 (\d+)–(\d+) 段，共 (\d+) 段$/.exec(raw);
  if(m)return text('第 {0}–{1} 段，共 {2} 段',+m[1],+m[2],+m[3]);
  m=/^套用 (\d+) 段 · 待核对 (\d+) 段$/.exec(raw);
  if(m)return text('套用 {0} 段 · 待核对 {1} 段',+m[1],+m[2]);
 }
 const presets={office:'单位常用',reference:'公文参考',paper:'论文通用',custom:'自定义'};
 function ruleScope(raw){
  const m=/^(?:原纸张和边距不变|副本将使用 (A4|A5|Letter) 纸张及选定边距)，仅套用已选段落样式(?:。也可能是(.+))?$/.exec(raw);
  if(!m)return;
  const note=m[1]?text('副本将使用 {0} 纸张及选定边距，仅套用已选段落样式').replace('{0}',m[1]):
   text('原纸张和边距不变，仅套用已选段落样式');
  if(!m[2])return note;
  const kinds=m[2].split('、');
  if(!kinds.every(k=>['联系函','通知','请示','报告','论文','待确定'].includes(k)))return;
  const latin=columns.get(globalThis.letterAppLocale?.get?.()?.ui)>=3;
  return note+(latin?' ':'。')+text('也可能是')+(latin?' · ':'')+kinds.map(k=>text(k)).join(latin?', ':'、');
 }
 function format(box){
  bind(box,'header.sf-top > div > #sfTitle','智能识别与套版');
  bind(box,'header.sf-top > div > #sfSub','只在本机处理，保留原文和原文件');
  bind(box,'header.sf-top > #sfClose','关闭');
  const entry=one(box,'#sfImport'),check=one(box,'#sfReview');
  if(entry){
   write(entry,'aria-label',['导入文稿']);
   bind(entry,'.sf-start > #sfChoose','选择本机文件');
   bind(entry,'.sf-start > span','普通 DOCX 或 UTF-8 文本，最多 50 份，逐份确认');
   bind(entry,'label[for=sfText]','或粘贴无格式文稿');
   const input=one(entry,'#sfText');
   if(input)write(input,'placeholder',['将标题、正文、附件和落款一起粘贴到这里。空段和手工编号会保留。']);
   caption(one(entry,'.sf-bar > #sfCount'),formatCounts);
   bind(entry,'.sf-bar > #sfRead','开始识别');
  }
  if(check){
   write(check,'aria-label',['按段核对']);
   bind(check,'.sf-file > #sfBatch > button','上一份','下一份');
   bind(check,'.sf-config > label','文种建议','样式','副本也调整纸张和页边距');
   const kind=one(check,'.sf-config > label > #sfKind'),style=one(check,'.sf-config > label > #sfProfile');
   if(kind)write(kind,'aria-label',['文种建议']);
   if(style)write(style,'aria-label',['样式']);
   options(kind,{letter:'联系函',notice:'通知',request:'请示',report:'报告',academic:'论文',unknown:'待确定'});
   options(style,presets); // Never touch the saved rule or the implicit font values.
   bind(check,'.sf-config > #sfConfigure','页面与样式');
   caption(one(check,'.sf-config > #sfGridRow > #sfGridLabel'),gridLabel);
   bind(check,'.sf-config > #sfFooterRow > #sfFooterLabel','副本按规则添加页码');
   caption(one(check,'.sf-config > #sfScope'),ruleScope);
   bind(check,'#sfCustom > label','正文字体','字号（磅）','固定行距（磅）','首行缩进（字）');
   bind(check,'.sf-tools > button','选中明确段落','全不选','撤销');
   bind(check,'.sf-tools > label','仅待核对');
   bind(check,'.sf-head > span','采用','原文与识别依据','段落角色','套版示意');
   const list=one(check,'#sfRows');
   if(list)write(list,'aria-label',['原文与套版逐段对照']);
   bind(check,'.sf-pages > button','上一组','下一组');
   caption(one(check,'.sf-tools > #sfTotal'),formatCounts);
   caption(one(check,'.sf-pages > #sfRange'),formatCounts);
  }
  bind(box,'footer > button','返回导入','确认并另存 Word 副本');
  caption(one(box,'footer > #sfStatus[data-error]'),formatStatus);
 }
 // These seven controls are initialised directly in the current UI language.
 // Route by ID even on a second switch. The workbook headers are in tbody.
 const mapControls={
  Summary:'复用列对应关系',Save:'导出列对应方案',Open:'读取列对应方案',
  Note:'只保存所选表头与模板字段，不保存数据行、编号或确认状态。',
  Title:'核对表头和字段',Cancel:'取消',Use:'应用列对应关系'
 };
 const mappingWords=new Set([...Object.values(mapControls),'模板字段','当前对应','方案对应','不使用',
  '请先确认列对应关系。','列对应文件无法读取。','副本已保存并核对。','已请求下载，请核对文件。','本次未能确认保存。']);
 function mapping(box){
  const label=globalThis.letterBatchLabel;
  if(typeof label!=='function')return;
  function set(el,key){
   const n=el?.firstChild;
   if(n?.nodeType!==3||n.nextSibling)return;
   const next=label(key);
   if(n.data!==next)n.data=next;
  }
  const tools=one(box,'.bx-work > aside > #bxMapTools');
  const review=one(box,'.bx-work > main.bx-main > #bxMapReview');
  if(tools)for(const id of ['Summary','Save','Open','Note'])set(one(tools,'#bxMap'+id),mapControls[id]);
  if(!review)return;
  for(const id of ['Title','Cancel','Use'])set(one(review,'.bx-pager > #bxMap'+id),mapControls[id]);
  const table=one(review,'#bxMapDiff > table');
  if(!table)return;
  const heads=table.querySelectorAll(':scope > thead > tr > th[scope=col]');
  if(heads.length!==3)return;
  const name=label(mapControls.Title);
  if(table.getAttribute('aria-label')!==name)table.setAttribute('aria-label',name);
  ['模板字段','当前对应','方案对应'].forEach((key,i)=>set(heads[i],key));
 }
 function batchAction(raw){
  let m=/^确认生成 (\d+) 份副本$/.exec(raw);
  if(m)return text('确认生成 {0} 份副本',+m[1]);
  m=/^导出 ZIP（(\d+) 份）$/.exec(raw);
  if(m)return text('导出 ZIP（{0} 份）',+m[1]);
  m=/^待生成 (\d+) 份 · (\d+) 段$/.exec(raw);
  if(m)return text('待生成 {0} 份 · {1} 段',+m[1],+m[2]);
  m=/^待生成 (\d+) 份 · (\d+) 项$/.exec(raw);
  if(m)return text('待生成 {0} 份 · {1} 项',+m[1],+m[2]);
  if(['核对所选','返回选段','只打包已核对的副本和逐项清单，按本面板序号命名'].includes(raw))return text(raw);
 }
 // Read only the first generated state line. Sibling nodes hold file names.
 function fileState(raw){
  const m=/^(等待预检|预检中|已预检|预检未通过|生成并回读中|已回读，待另存|生成失败|请求另存中|已收到保存回执|已请求另存，请核对文件|请重试另存) · (\d+) \/ (\d+) 项$/.exec(raw);
  if(m)return text(m[1])+' · '+text('{0} / {1} 项',+m[2],+m[3]);
 }
 function batchStatus(raw){
  let m=/^(预检中|生成并回读中|请求另存中) · (\d+ \/ \d+)$/.exec(raw);
  if(m)return text(m[1])+' · '+m[2];
  m=/^(预检|另存请求|生成并回读)结束 · (\d+) 份，失败 (\d+) 份。(请另存已回读的副本。|已收到保存回执|已请求另存，请核对文件|请重试另存)?$/.exec(raw);
  if(m){
   const summary=text(m[1]+'结束 · {0} 份，失败 {1} 份。',+m[2],+m[3]);
   return summary+(m[4]?(/[。]$/.test(summary)?'':' ')+text(m[4]):'');
  }
  const retry='已保留核对结果，可重试打包或逐份另存。';
  if(raw.endsWith(' '+retry)){
   const error=message(raw.slice(0,-retry.length-1));
   return error&&error+' '+text(retry);
  }
  return message(raw);
 }
 function tableSummary(raw){
  const m=/^表 (\d+) · (\d+) 行 × (\d+|未知) 列$/.exec(raw);
  if(m)return m[3]==='未知'?text('表 {0} · {1} 行 × 未知 列',+m[1],+m[2]):
   text('表 {0} · {1} 行 × {2} 列',+m[1],+m[2],+m[3]);
 }
 function itemName(raw){
  let m=/^第 (\d+) 段 · 第 (\d+) 位 · 成对引号$/.exec(raw);
  if(m)return text('第 {0} 段 · 第 {1} 位 · 成对引号',+m[1],+m[2]);
  m=/^表 (\d+) 转为三线表$/.exec(raw);
  if(m)return text('表 {0} 转为三线表',+m[1]);
  m=/^第 (\d+) 段$/.exec(raw);
  if(m)return text('第 {0} 段',+m[1]);
 }
 function wordItem(line){
  const check=one(line,'label > input[type=checkbox]');
  if(!check)return;
  const key=sourceOf(check,'aria-label',check.getAttribute('aria-label'));
  if(!key)return;
  write(check,'aria-label',itemName);
  const table=/^表 \d+ 转为三线表$/.test(key);
  caption(one(line,'label > strong'),raw=>{
   const m=/^(\d+ · )(.+)$/.exec(raw);
   if(!m)return;
   const label=table?tableSummary(m[2])||message(m[2]):
    m[2]===key?itemName(key):['正文','成文日期'].includes(m[2])?text(m[2]):null;
   return label&&m[1]+label;
  });
  if(!table)return;
  // For table rows alone word-batch.js emits the generated size summary
  // in place of a sample. Never touch paragraph text or quote pairs.
  caption(one(line,'label + div.wb-text:not(.wb-sample)'),tableSummary);
  bind(line,'small:not(.wb-after)','原稿 · 保留原表内容、列宽及行列顺序');
  bind(line,'small.wb-after','套版 · 改为三线表 · 表顶、首行下方与表底三条横线');
 }
 function wordBatch(box){
  bind(box,'header > #wbTitle','Word 选段套版');
  bind(box,'p','只处理勾选项。简单表格须单独勾选才会改成三线表。自动编号、图片及复杂结构保留原样。关闭前请逐份另存或导出 ZIP，包内按面板序号列出处理结果。','只调整勾选段落的格式。表格、自动编号、图片和无法确认的内容保留原样。副本仅在本次窗口中保留，请在关闭前逐份另存或导出 ZIP。包内以序号对应原稿，含全部项目的处理清单。');
  bind(box,'header > button','添加 Word','关闭');
  const files=one(box,'.wb-split > nav');
  if(files){
   write(files,'aria-label',['原稿与副本']);
   for(const state of files.querySelectorAll(':scope > button[aria-current] > small:first-of-type'))caption(state,fileState);
  }
  const section=one(box,'.wb-split > section');
  if(section){
   if(files&&!files.firstElementChild&&!one(section,'.wb-bar')){
    bind(section,'h3','添加一份或多份普通 .docx 文档');
    bind(section,'p','先逐份预检，再勾选标题或正文。默认不选中任何段落。');
   }
   bind(section,'small','沿用打开面板时选定的段落规则，纸张和页边距保留原稿设置。',
    '原稿列示主要文字样式。套版统一选中段的东亚字体和字号，保留原文与行内强调。核对时显示样式示意，字体和分页以 Word 为准。',
    '引号修正会改动文字，须在末尾逐对勾选。行政编号、引用和原稿均需复核。');
   // The first paragraph names the copy and must not enter the translator.
   bind(section,'p + p:not(.wb-error)','文档没有可选段落。','本文件未选段，将跳过。','没有可安全调整的段落，保留原件。');
   caption(one(section,'p.wb-error'),message);
   for(const line of section.querySelectorAll(':scope > .wb-row'))wordItem(line);
  }
  caption(one(box,'.wb-status[role=status]'),batchStatus);
  bind(box,'footer > small','未加载打包组件，请逐份另存。');
  const select=one(box,'.wb-split > section > .wb-bar > select');
  if(select){
   write(select,'aria-label',['本文件套版样式']);
   options(select,presets);
  }
  bind(box,'.wb-split > section > .wb-bar > button','另存副本','仅重试本件','重试预检','移除',
   '选中可用正文','选中全部可用段落','选中全部可用','清空选择','上一页','下一页');
  for(const el of box.querySelectorAll(':scope > footer > :is(button,span)'))caption(el,batchAction);
 }
 const entries=new Map([['laWriting','文书工具'],['laWritingProject','文书工具'],['formatLaunch','智能套版'],
  ['formatProject','智能套版'],['formatOriginal','智能套版'],['batchLaunch','批量出文']]);
 const center={smart:'智能套版',batch:'批量出文',tabs:'多文档'};
 function apply(el){
  if(el?.nodeType!==1)return;
  if(entries.has(el.id))return caption(el,[entries.get(el.id)]);
  if(el.id==='pages')return caption(el,pages);
  if(['sfCount','sfRange','sfTotal'].includes(el.id))return caption(el,formatCounts);
  if(el.matches('#laTextReview > footer > button.primary'))return caption(el,countLabel);
  if(el.matches('.lt-work > header.lt-bar > button'))return caption(el,tabHeader);
  if(el.matches('.lt-work > .lt-tools > button'))return caption(el,['固定','取消固定','分离窗口','收回窗口']);
  if(el.matches('.lt-work > footer.lt-foot > span:last-child:not([role])'))return caption(el,tabCount);
  if(el.id==='laReadView')return caption(el,viewName);
  if(el.id==='laReadOptions'){
   const bar=el.parentElement;
   if(bar?.matches('.tool.laReadTool'))caption(one(bar,'.navs > #laReadView'),viewName);
   return reading(el);
  }
  if(el.matches('.view > .tool,.tool.laReadTool'))return preview(el);
  if(el.matches('.view')){
   write(el,'aria-label',['文书预览']);
   const tool=one(el,'.tool');
   if(tool)preview(tool);
   return;
  }
  if(el.matches('.la-center,.lc-commands')){
   const area=el.matches('.la-center')?one(el,'.lc-rail > .lc-commands'):el;
   if(area)for(const [key,word] of Object.entries(center))bind(area,'button[data-lc-action="'+key+'"] > .lc-label',word);
   return;
  }
  if(el.matches('dialog#laToolbox'))return toolbox(el);
  if(el.matches('dialog#laTextReview'))return review(el);
  if(el.matches('dialog.lt-work,main.lt-work.lt-child'))return tabs(el);
  if(el.matches('dialog.lt-question')&&el.parentElement?.matches('dialog.lt-work'))return question(el);
  if(el.matches('dialog#batchDialog'))return mapping(el);
  if(el.matches('dialog#letterStylesPanel'))return styles(el);
  if(el.matches('#letterStylesPanel > .ls-grid > .ls-show > .ls-footer-preview'))return footerSample(el);
  if(el.matches('#letterStylesPanel > .ls-grid > .ls-show > .ls-pitch'))return caption(el,gridPitch);
  if(el.matches('#letterStylesPanel > .ls-row > div[role=status]'))return caption(el,stylesStatus);
  if(el.matches('.lt-work > .lt-foot > span[role=status]'))return caption(el,tabStatus);
  if(el.matches('#formatDialog > #sfReview > .sf-config > #sfFooterRow > #sfFooterLabel'))return caption(el,['副本按规则添加页码']);
  if(el.matches('#sfGridRow > #sfGridLabel'))return caption(el,gridLabel);
  if(el.matches('#formatDialog > footer > #sfStatus[data-error]'))return caption(el,formatStatus);
  if(el.matches('#letterWordBatch > .wb-status[role=status]'))return caption(el,batchStatus);
  if(el.matches('dialog#formatDialog'))return format(el);
  if(el.matches('dialog#letterWordBatch'))return wordBatch(el);
 }
 globalThis.letterWorkbenchLabels=Object.freeze({apply,text});
})();
