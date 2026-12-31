// Display text only. Keys are complete, caller-selected UI phrases, never sheet or draft values.
;(() => {
 'use strict';
 // Same five columns as the editor. These terms share HK/MO and GB/US/SG spellings.
 const columns=new Map([
  ['zh-Hans-CN',0],['zh-Hant-HK',1],['zh-Hant-MO',1],['zh-Hant-TW',2],
  ['en-GB',3],['en-US',3],['en-SG',3],['pt-MO',4],
  ['zh-HK',1],['zh-MO',1],['zh-TW',2],['zh-Hant',2],['en',3],['pt',4]
 ]);
 const labels=new Map([
  ['使用「我的模板」版式…','使用「我的範本」版式…','使用「我的範本」版面…','Use a layout from My Templates…','Usar o formato de Os meus modelos…'],
  ['确认仅使用版式','確認只用版式','確認只用版面','Confirm layout only','Confirmar apenas o formato'],
  ['选择 .模板.json 文件','選擇 .模板.json 檔案','選取 .模板.json 檔案','Choose a .模板.json file','Selecionar ficheiro .模板.json'],
  ['先选择本软件导出的模板，核对文种后再确认。','先選擇本應用程式匯出的範本，核對文種後再確認。','請先選取本程式匯出的範本，核對文件類型後再確認。','Choose a template exported by this app and verify its document type.','Escolha um modelo exportado por esta aplicação e confirme o tipo de documento.'],
  ['请确认模板的文种和用途。','請確認範本的文種和用途。','請確認範本的文件類型與用途。','Check the document type and intended use.','Confirme o tipo e o fim do documento.'],
  ['本次只套版式，请手动确认后继续。单位、正文、文号、日期、金额和明细以本次填写及核号为准。模板中的固定文字、表头、图片、徽标、签章和局部文字格式不带入。','僅套用版式。單位、正文、文號、日期、金額及明細請重新填寫並核對。不沿用固定文字、表頭、圖片、標誌、簽章或局部格式。','僅套用版面。單位、正文、文號、日期、金額及明細請重新填寫並核對。不沿用固定文字、表頭、圖片、標誌、簽章或局部格式。','Layout only. Check the new organisation, body, reference, date, amounts and line items. Fixed text, column headings, images, logos, seals, signatures and inline formatting are excluded.','Apenas o formato. Verifique entidade, texto, referência, data, montantes e detalhes novos. Excluem-se textos fixos, cabeçalhos de tabela, imagens, símbolos, carimbos, assinaturas e formatação local.'],
  ['核对本机 Word 副本（可多选）','核對本機 Word 副本（可多選）','比對本機 Word 副本（可複選）','Compare local Word copies (select one or more)','Comparar cópias Word locais (uma ou mais)'],
  ['筛选核对结果','篩選核對結果','篩選比對結果','Filter comparison results','Filtrar resultados da comparação'],
  ['原件一致','與原件相同','與原檔相同','Identical copy','Cópia idêntica'],
  ['文件已变化','檔案有變','檔案已變更','File differs','Ficheiro diferente'],
  ['疑似改名','可能已改名','可能已重新命名','Possible rename','Possível mudança de nome'],
  ['未提供','未提供','未提供','Not provided','Não fornecido'],
  ['无法唯一对应','未能唯一配對','無法唯一比對','Ambiguous match','Correspondência ambígua'],
  ['无法读取','未能讀取','無法讀取','Unreadable','Ilegível'],
  ['文件过大','檔案過大','檔案過大','File too large','Ficheiro demasiado grande'],
  ['不支持的文件','不支援的檔案','不支援的檔案','Unsupported file','Ficheiro não suportado'],
  ['缺少可靠依据','未能核實','無法確認','Cannot verify','Não verificável'],
  ['未找到记录','找不到紀錄','找不到紀錄','No matching record','Sem registo correspondente'],
  ['正在核对 {0} / {1}','正在核對 {0} / {1}','正在比對 {0} / {1}','Checking {0} / {1}','A verificar {0} / {1}'],
  ['本机记录已变化，请重新选择文件核对。','本機紀錄有變動，請重新選擇檔案核對。','本機紀錄已變更，請重新選取檔案比對。','Local records changed. Select the files again.','Os registos locais mudaram. Selecione os ficheiros de novo.'],
  ['全部核对结果','所有核對結果','所有比對結果','All comparison results','Todos os resultados'],
  ['未按原文件名对应的副本 {0} 份','未以原檔名配對的副本 {0} 份','未依原檔名配對的副本 {0} 份','Copies without a unique filename match · {0}','Cópias sem correspondência única pelo nome · {0}'],
  ['显示更多','顯示更多','顯示更多','Show more','Ver mais'],
  ['一致 {0} · 文件变化 {1} · 其他 {2}','相同 {0} · 檔案有變 {1} · 其他 {2}','相同 {0} · 檔案變更 {1} · 其他 {2}','Identical {0} · Different {1} · Other {2}','Iguais {0} · Diferentes {1} · Outros {2}'],
  ['仅核对本次选择的文件。差异也可能来自另存。核实后可在「查看」中标记保护，原文件不受影响。','只核對已選檔案。另存也可能有差異。核實後可在「查看」標記保護，不影響原檔。','只比對已選檔案。另存也可能有差異。確認後可在「查看」標記保護，不影響原檔。','Selected files only. Saving a copy can change its bytes. Review differences before protecting a record. Originals stay untouched.','Só os ficheiros selecionados. Guardar outra cópia pode gerar diferenças. Reveja-as antes de proteger o registo. Os originais permanecem intactos.'],
  ['合同编号','合約編號','合約編號','Contract number','Número do contrato'],
  // Action and protection codes stay in the ledger's vocabulary.
  ['新增','新增','新增','New','Novos'],
  ['另存新版','另存新版本','另存新版本','Save new version','Guardar nova versão'],
  ['待核对','待核對','待核對','Needs review','Por verificar'],
  ['无变化','沒有變更','無變更','Unchanged','Sem alterações'],
  ['略过','略過','略過','Skipped','Ignorados'],
  ['已签发','已簽發','已簽發','Issued','Emitido'],
  ['已归档','已歸檔','已歸檔','Archived','Arquivado'],
  ['人工改动','人手修改','手動修改','Edited manually','Alterado manualmente'],
  ['生成失败','未能產生文件','產生失敗','Generation failed','Falha na geração'],
  ['受保护','受保護','受保護','Protected','Protegido'],
  ['已保存 v{0}','已儲存 v{0}','已儲存 v{0}','Saved v{0}','Guardado v{0}'],

  // Template selection and spreadsheet mapping.
  ['核对列与字段','核對欄位配對','核對欄位對應','Check column mapping','Verificar correspondência das colunas'],
  ['填写字段','填寫欄位','填寫欄位','Fill in fields','Preencher campos'],
  ['先选择 Word 模板，读取可填写的字段。','請先選擇 Word 範本，再讀取可填寫的欄位。','請先選擇 Word 範本，再讀取可填寫的欄位。','Choose a Word template first, then read its fields.','Escolha primeiro um modelo do Word e depois leia os campos a preencher.'],
  ['模板字段','範本欄位','範本欄位','Template field','Campo do modelo'],
  ['Excel 对应列','對應的 Excel 欄','對應的 Excel 欄','Excel column','Coluna do Excel'],
  ['填写要求','填寫要求','填寫要求','Entry requirements','Requisitos de preenchimento'],
  ['字段','欄位','欄位','Field','Campo'],
  ['要求','要求','要求','Requirement','Requisito'],
  ['填写说明','填寫指引','填寫說明','Instructions','Instruções'],
  ['模板对应关系','範本欄位配對','範本欄位對應','Template field mapping','Correspondência dos campos do modelo'],
  ['可选 {0}','可選 {0}','可選 {0}','Options · {0}','Opções · {0}'],
  ['示例 {0}','例子 {0}','範例 {0}','Example · {0}','Exemplo · {0}'],
  ['、','、','、',', ',', '],
  ['必填','必填','必填','Required','Obrigatório'],
  ['选填','可選填','選填','Optional','Facultativo'],
  ['{0}对应列','「{0}」的對應欄','「{0}」的對應欄','Column for {0}','Coluna de {0}'],
  ['不导入','不匯入','不匯入','Do not import','Não importar'],
  ['无列名','未命名欄','未命名欄','Unnamed column','Coluna sem nome'],
  ['共 {0} 个字段。请先下载填写表。','共 {0} 個欄位。請先下載供填寫的表格。','共 {0} 個欄位。請先下載填寫表。','Fields ({0}). Download the input sheet first.','Campos ({0}). Transfira primeiro a folha de preenchimento.'],
  ['共 {0} 个文种，{1} 个已接入批量字段。示范表和 EXAMPLE- 开头的记录均不生成。','共 {0} 個文件類別，{1} 個支援批量填寫。示範表及識別碼以 EXAMPLE- 開頭的記錄不會產生文件。','共 {0} 個文件類型，{1} 個支援批次填寫。示範表和識別碼以 EXAMPLE- 開頭的記錄不會產生文件。','Batch fields are available for {1} of {0} document types. The example sheet and records with identifiers starting with EXAMPLE- are skipped.','Há campos para geração em lote em {1} de {0} tipos de documento. A folha de exemplo e os registos cujo identificador começa por EXAMPLE- são ignorados.'],
  ['「{0}」共 {1} 条。','「{0}」共 {1} 筆記錄。','「{0}」共 {1} 筆記錄。','Records in “{0}” ({1}).','Registos em «{0}» ({1}).'],
  ['未对应列 {0}','未配對的欄 {0}','未對應的欄 {0}','Unmapped columns · {0}','Colunas sem correspondência · {0}'],
  ['原文件仅供读取。','原檔案僅供讀取。','原始檔案僅供讀取。','The original file is read-only.','O ficheiro original é só de leitura.'],
  ['使用自定义 Word 模板…','使用自訂 Word 範本…','使用自訂 Word 範本…','Use a custom Word template…','Usar um modelo personalizado do Word…'],
  ['其他','其他','其他','Other','Outros'],
  ['需原表填写','須在原表格填寫','須在原表單填寫','Use the original form','Preencher no formulário original'],
  ['已生成填写表。请在「数据」工作表填入记录，每项用独立文本 ID。','已產生填寫表。請在「数据」工作表填寫記錄，每筆使用唯一的文字 ID。','已產生填寫表。請在「数据」工作表填寫記錄，每筆使用唯一的文字 ID。','Input sheet created. Enter records on the “数据” sheet. Use a unique text ID for each record.','Folha criada. Introduza os registos na folha «数据». Use um ID de texto único por registo.'],
  ['正在读取表格，不运行公式…','正在讀取表格，不會執行公式…','正在讀取表格，不會執行公式…','Reading the workbook without running formulas…','A ler o livro sem executar fórmulas…'],
  ['请先选择原 Word 模板和对应的填表草稿。','請先選擇原來的 Word 範本及相應的表格草稿。','請先選擇原始 Word 範本和對應的表單草稿。','Choose the original Word template and its matching form draft first.','Escolha primeiro o modelo original do Word e o respetivo rascunho do formulário.'],
  ['草稿与当前 Word 模板不匹配。','草稿與目前的 Word 範本不符。','草稿與目前的 Word 範本不符。','The draft does not match this Word template.','O rascunho não corresponde a este modelo do Word.'],
  ['自定义草稿','自訂草稿','自訂草稿','Custom draft','Rascunho personalizado'],

  // Results, accessible names, version history and comparisons.
  ['逐行核验','逐行核對','逐列查核','Review each row','Verificação por linha'],
  ['行','行','列','Row','Linha'],
  ['记录 ID','記錄 ID','記錄 ID','Record ID','ID de registo'],
  ['处理','處理方式','處理方式','Status','Estado'],
  ['文号','發文編號','發文編號','Document reference','Referência do documento'],
  ['核对信息','核對資料','核對資訊','Review details','Dados a verificar'],
  ['操作','操作','操作','Action','Ação'],
  ['示范记录','示範記錄','範例記錄','Example record','Registo de exemplo'],
  ['空行','空白行','空白列','Blank row','Linha em branco'],
  ['查看','查看','檢視','View','Ver'],
  ['没有匹配记录','沒有相符的記錄','沒有符合的記錄','No matching records','Sem registos correspondentes'],
  ['收起','收起','收起','Collapse','Recolher'],
  ['取回 v{0} Word','取回 v{0} Word 文件','取回 v{0} Word 文件','Download Word v{0}','Transferir Word v{0}'],
  ['下载草稿','下載草稿','下載草稿','Download draft','Transferir rascunho'],
  ['历史版本','歷史版本','歷史版本','Version history','Histórico de versões'],
  ['取回历史版本','取回舊版本','取回舊版本','Download earlier version','Transferir versão anterior'],
  ['设置只读保护','設定唯讀保護','設定唯讀保護','Set read-only protection','Ativar proteção só de leitura'],
  ['设置保护','設定保護','設定保護','Protect record','Proteger registo'],
  ['将此记录标为「{0}」并停止自动更新。此标记只在本机生效，不能撤回。确认继续？','將此記錄標為「{0}」並停止自動更新。此標記只在本機生效，無法撤銷。確定繼續？','將這筆記錄標示為「{0}」並停止自動更新。此標記僅在本機生效，無法復原。確定繼續？','Mark this record as “{0}” and stop automatic updates? This applies only on this device and cannot be undone.','Marcar este registo como «{0}» e parar as atualizações automáticas? Esta ação só tem efeito neste dispositivo e não pode ser anulada.'],
  ['比对外部 Word 副本，识别人工修改','比較外部 Word 副本，檢查人手修改','比對外部 Word 副本，檢查手動修改','Compare an external Word copy for manual edits','Comparar uma cópia externa do Word para detetar alterações manuais'],
  ['请提供对应的 Word 副本。','請提供相應的 Word 副本。','請提供對應的 Word 副本。','Provide the corresponding Word copy.','Selecione a cópia correspondente do Word.'],
  ['外部副本与这份 Word 完全一致。','外部副本與這份 Word 文件完全相同。','外部副本與這份 Word 文件完全相同。','The external copy is identical to this Word document.','A cópia externa é idêntica a este documento do Word.'],
  ['两份 Word 字节不同。请核实是否修改，并设置人工改动保护。','兩份 Word 文件的位元組不同。請核實是否有人手修改，再設定保護。','兩份 Word 文件的位元組不同。請核對是否有手動修改，再設定保護。','The Word files differ at byte level. Check for manual edits before protecting the record.','Os ficheiros do Word diferem ao nível dos bytes. Verifique se houve alterações manuais antes de proteger o registo.'],
  ['外部副本有变化。确认将这一条标为人工改动，停止自动更新？','外部副本有變更。確定將此記錄標為人手修改並停止自動更新？','外部副本有變更。確定將這筆記錄標示為手動修改並停止自動更新？','The external copy differs. Mark this record as edited manually and stop automatic updates?','A cópia externa é diferente. Marcar este registo como alterado manualmente e parar as atualizações automáticas?'],
  ['本机草稿内容','本機草稿內容','本機草稿內容','Local draft contents','Conteúdo do rascunho local'],
  ['当前值','目前的值','目前值','Current value','Valor atual'],
  ['字段变化','欄位變更','欄位變更','Field changes','Alterações nos campos'],
  ['原内容','原有內容','原始內容','Original content','Conteúdo original'],
  ['导入内容','匯入內容','匯入內容','Imported content','Conteúdo importado'],
  ['无内容变化','內容沒有變更','內容未變更','No content changes','Sem alterações no conteúdo'],
  ['预览 Word 文字','預覽 Word 文字','預覽 Word 文字','Preview Word text','Pré-visualizar texto do Word'],

  // Confirmation, progress and export. Counts may be zero or appear in a different order.
  ['本机版本','本機版本','本機版本','Local versions','Versões locais'],
  ['逐行核对','逐行核對','逐列核對','Review rows','Rever linhas'],
  ['修改对应关系','修改欄位配對','修改欄位對應','Edit field mapping','Alterar correspondência de campos'],
  ['返回字段','返回欄位','返回欄位','Back to fields','Voltar aos campos'],
  ['确认生成 {0} 份','確認產生 {0} 份文件','確認產生 {0} 份文件','Confirm generation ({0})','Confirmar geração ({0})'],
  ['本模板已有 {0} 条记录。可取回历史版本，也可把外部人工改动、签发或归档的文稿标为受保护。','此範本已有 {0} 筆記錄。可取回舊版本，亦可保護在外部人手修改、已簽發或已歸檔的文件。','此範本已有 {0} 筆記錄。可以取回舊版本，也可以保護在外部手動修改、已簽發或已歸檔的文件。','Records for this template ({0}). Download earlier versions or protect documents edited externally, issued or archived.','Registos deste modelo ({0}). Pode transferir versões anteriores ou proteger documentos alterados fora da aplicação, emitidos ou arquivados.'],
  ['本次保存 {0} 份，失败 {1} 份。{2}','本次儲存 {0} 份，失敗 {1} 份。{2}','本次儲存 {0} 份，失敗 {1} 份。{2}','Saved {0}. Failed {1}. {2}','Guardados {0}. Falhas {1}. {2}'],
  ['已停止，未提交部分可重新比对。','已停止，可重新比較尚未提交的記錄。','已停止，可重新比對尚未提交的記錄。','Stopped. You can compare unsubmitted records again.','Processo interrompido. Pode voltar a comparar os registos não submetidos.'],
  ['重新比对只补未完成的记录。','重新比較時只會補回未完成的記錄。','重新比對時只會補上未完成的記錄。','Comparing again only picks up unfinished records.','Uma nova comparação só retoma os registos incompletos.'],
  ['缺少 {0} 条旧记录，不会删除。','缺少 {0} 筆舊記錄，不會刪除。','缺少 {0} 筆舊記錄，不會刪除。','Missing previous records ({0}) will be kept.','Os registos anteriores em falta ({0}) serão mantidos.'],
  ['确认前请先核号，外部手工修改需在本机版本标记。','確認前請先核對編號。如有外部人手修改，請在本機版本標記。','確認前請先核對編號。如有外部手動修改，請在本機版本中標示。','Check document references before confirming. Mark external edits under Local versions.','Verifique as referências antes de confirmar. Assinale as alterações externas em Versões locais.'],
  ['缺少的旧记录 ID（保留）','缺少的舊記錄 ID（保留）','缺少的舊記錄 ID（保留）','Missing record IDs (retained)','IDs dos registos em falta (mantidos)'],
  ['下载 {0} 份 ZIP','下載 ZIP（{0} 份文件）','下載 ZIP（{0} 份文件）','Download ZIP · Documents ({0})','Transferir ZIP · Documentos ({0})'],
  ['下载 第 {0} 包 · {1} 份 ZIP','下載第 {0} 個 ZIP 檔（{1} 份文件）','下載第 {0} 個 ZIP 檔（{1} 份文件）','Download ZIP {0} · Documents ({1})','Transferir ZIP {0} · Documentos ({1})'],
  ['逐份核对并打包中…','正在逐份核對及封裝…','正在逐份核對並打包…','Checking and packing each document…','A verificar e a agrupar os documentos…'],
  ['文件包已生成。请核对下载结果及包内清单。','已產生檔案包。請核對下載結果及包內清單。','已產生檔案包。請核對下載結果和包內清單。','Archive created. Check the download and the enclosed list.','Pacote criado. Verifique a transferência e a lista incluída.'],
  ['重新比对','重新比較','重新比對','Compare again','Comparar novamente'],
  ['读取本机编号与历史记录…','正在讀取本機編號及歷史記錄…','正在讀取本機編號與歷史紀錄…','Reading local numbers and history…','A ler a numeração e o histórico locais…'],
  ['已处理 {0} / {1}　已保存 {2}　失败 {3}','已處理 {0} / {1}　已儲存 {2}　失敗 {3}','已處理 {0} / {1}　已儲存 {2}　失敗 {3}','Processed {0} / {1} · Saved {2} · Failed {3}','Processados {0} / {1} · Guardados {2} · Falhas {3}']
 ].map(row=>[row[0],row]));

 globalThis.letterBatchLabel=(source,...args)=>{
  const row=labels.get(source);
  if(!row)return source;
  const ui=globalThis.letterAppLocale?.get?.()?.ui;
  const text=row[columns.get(ui)??0];
  // Only positional slots in a trusted phrase are expanded. Values are never reinterpreted.
  if(!args.length)return text;
  return text.replace(/\{(\d+)\}/g,(slot,index)=>{
   const value=args[index];
   return typeof value==='string'||Number.isFinite(value)?String(value):slot;
  });
 };
})();
