// Opt-in bindings for fixed workbench controls. Never use displayed labels as action IDs.
;(() => {
 'use strict';
 // Existing shell labels keep their regional overrides. New rows follow the same
 // CN, HK/MO, TW, GB/US/SG and MO Portuguese column order as the locale layer.
 const shared=new Map(Object.entries({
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

 const us=new Map([['文档中心','Document center'],['纸张颜色','Paper color'],['单位常用','Organization preset']]);
 function text(source,...args){
  if(typeof source!=='string')return source;
  const app=globalThis.letterAppLocale;
  const ui=app?.get?.()?.ui;
  if(source==='‹ 文档中心')return '‹ '+(globalThis.letterCenterStrings?.(ui)?.center||text('文档中心'));
  if(source==='＋ 新建')return '＋ '+text('新建');
  if(source==='最近关闭 ({0})')return text('最近关闭')+' ('+(Number.isSafeInteger(args[0])&&args[0]>=0?args[0]:'{0}')+')';
  if(source==='{0} 个字符')return columns.has(ui)?text('{0} 字符',...args):
   (Number.isSafeInteger(args[0])&&args[0]>=0?args[0]+' 个字符':source);
  const key=shared.get(source);
  if(key)return app?.text?.(key,source)||source;
  const row=rows.get(source);
  if(!row)return source;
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
  // Reasons, samples, suggested replacements and source lines are never targets.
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
   '收回主窗口','撤销','重做'].includes(raw))return text(raw);
 }
 function question(box){
  const controls=one(box,'.lt-options');
  if(!controls)return;
  // The first button is always Cancel. Other buttons can be draft titles
  // or personal group names, even when their text happens to be a command.
  bind(controls,'button:first-child','取消');
  const group=one(box,'input.lt-name');
  if(!group){
   // Other prompt bodies can contain a draft name. Only this fixed prompt
   // has a static description and user-named buttons next to Cancel.
   if(sourceOf(box,'aria-label',box.getAttribute('aria-label'))==='最近关闭'){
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
 function tabs(box){
  write(box,'aria-label',['多文档工作台']);
  bind(box,'header.lt-bar > strong','多文档工作台','独立编辑');
  for(const b of box.querySelectorAll(':scope > header.lt-bar > button'))caption(b,tabHeader);
  bind(box,'header.lt-bar > label.lt-pref','中键关闭');
  bind(box,'header.lt-bar > span','修改保留在主窗口，收回后另存。');
  bind(box,'.lt-reader .lt-word-nav > button','上一节','下一节');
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
  for(const field of box.querySelectorAll(':scope > '+path+'.lt-panel > .lt-paper > :is(input.lt-subject,textarea.lt-body)')){
   write(field,'placeholder',['输入文书标题','输入函件主题','从这里开始起草正文…']);
   write(field,'aria-label',['文书主题','函件主题','文书正文','函件正文']);
  }
  caption(one(box,'footer.lt-foot > span:last-child:not([role])'),tabCount);
  const prompt=one(box,'dialog.lt-question');
  if(prompt)question(prompt);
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
 function wordBatch(box){
  bind(box,'header > #wbTitle','Word 选段套版');
  bind(box,':scope > p','只处理勾选项。简单表格须单独勾选才会改成三线表。自动编号、图片及复杂结构保留原样。关闭前请逐份另存或导出 ZIP，包内按面板序号列出处理结果。','只调整勾选段落的格式。表格、自动编号、图片和无法确认的内容保留原样。副本仅在本次窗口中保留，请在关闭前逐份另存或导出 ZIP。包内以序号对应原稿，含全部项目的处理清单。');
  bind(box,'header > button','添加 Word','关闭');
  const files=one(box,'.wb-split > nav');
  if(files)write(files,'aria-label',['原稿与副本']);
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
  if(el.matches('dialog#formatDialog'))return format(el);
  if(el.matches('dialog#letterWordBatch'))return wordBatch(el);
 }
 globalThis.letterWorkbenchLabels=Object.freeze({apply,text});
})();
