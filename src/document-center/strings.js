// Shared by the offline home screen and the native document browser.
// Only application-owned labels belong here. File names, kinds and template
// identities always come from the host. The font and language of a draft are
// independent of these columns (CN, HK/MO, TW, GB/SG, US overrides, MO).
(() => {
 'use strict';
 // Opening directly into the editor needs one accessible label. Keep the
 // full table out of its startup graph until the first Home transition.
 const back = ['返回文档中心','返回文件中心','返回文件中心','Back to document centre','Voltar ao centro de documentos'];
 const usBack = 'Back to document center';
 function labels() {
  return {
  documentTools: ['文书工具','文件工具','文件工具','Document tools','Ferramentas de documentos'],
  smartFormat: ['智能套版','智能套用格式','智慧套版','Smart formatting','Formatação inteligente'],
  batchGenerate: ['批量出文','批量製作文件','批次產生文件','Generate in bulk','Gerar em lote'],
  multiDocument: ['多文档','多份文件','多文件','Multiple documents','Vários documentos'],
  app: ['工作联系函助手','工作聯絡函助手','工作聯絡函助手','Letter Assistant','Assistente de correspondência'],
  center: ['文档中心','文件中心','文件中心','Document centre','Centro de documentos'],
  recent: ['最近文档','最近文件','最近文件','Recent','Recentes'],
  history: ['历史记录','歷史記錄','歷史紀錄','History','Histórico'],
  favorites: ['收藏','喜愛項目','我的最愛','Favourites','Favoritos'],
  all: ['全部文档','所有文件','所有文件','All documents','Todos os documentos'],
  allShort: ['全部','全部','全部','All','Todos'],
  newDocument: ['新建文档','新增文件','新增文件','New document','Novo documento'],
  openFile: ['打开文件','開啟檔案','開啟檔案','Open file','Abrir ficheiro'],
  resume: ['返回编辑','返回編輯','繼續編輯','Resume editing','Retomar edição'],
  settings: ['设置','設定','設定','Settings','Definições'],
  clearHistory: ['清除历史记录','清除開啟記錄','清除開啟紀錄','Clear history','Limpar histórico'],
  clearTitle: ['清除历史记录？','清除開啟記錄？','清除開啟紀錄？','Clear history?','Limpar histórico?'],
  clearMessage: [
   '清空最近文档和历史记录列表。原文件、本机草稿和收藏都会保留。',
   '清空最近文件及歷史記錄列表。原有檔案、本機草稿及喜愛項目均會保留。',
   '清空最近文件和歷史紀錄清單。原始檔案、本機草稿和我的最愛都會保留。',
   'This clears your recent documents list and opening history. Files, local drafts and favourites are kept.',
   'As listas de documentos recentes e do histórico serão limpas. Os ficheiros, rascunhos locais e favoritos serão mantidos.'
  ],
  clearConfirm: ['确认清除','確認清除','確認清除','Clear history','Limpar histórico'],
  cancel: ['取消','取消','取消','Cancel','Cancelar'],
  chooseTemplate: ['选择模板','選擇範本','選擇範本','Choose a template','Escolher modelo'],
  blank: ['空白公函','空白公函','空白公函','Blank letter','Ofício em branco'],
  searchTemplates: ['搜索模板','搜尋範本','搜尋範本','Search templates','Pesquisar modelos'],
  allGroups: ['全部分类','所有分類','所有類別','All categories','Todas as categorias'],
  search: ['搜索文档、项目或文种','搜尋文件、項目或文種','搜尋文件、專案或文別','Search documents, projects or kinds','Pesquisar documentos, projectos ou tipos de documento'],
  sort: ['排序','排序','排序','Sort by','Ordenar por'],
  byAccessed: ['最近使用','最近使用','最近使用','Last used','Última utilização'],
  byModified: ['最近修改','最近修改','最近修改','Last modified','Última alteração'],
  byTitle: ['文档名称','文件名稱','文件名稱','Name','Nome'],
  list: ['列表视图','列表檢視','清單檢視','List view','Vista em lista'],
  grid: ['网格视图','格狀檢視','格狀檢視','Grid view','Vista em grelha'],
  filters: ['筛选','篩選','篩選','Filters','Filtros'],
  project: ['项目','項目','專案','Project','Projecto'],
  kind: ['文种','文種','文別','Document kind','Tipo de documento'],
  date: ['日期','日期','日期','Date','Data'],
  byDate: [
   '按打开日期筛选。旧稿使用保存日期，清除历史后使用修改日期。',
   '按開啟日期篩選。舊稿使用儲存日期，清除記錄後使用修改日期。',
   '依開啟日期篩選。舊稿使用儲存日期，清除紀錄後使用修改日期。',
   'Uses the last opening date, the save date for older drafts, or the modification date if history was cleared.',
   'Usa a data de abertura, a de gravação para rascunhos antigos ou a de alteração se o histórico foi limpo.'
  ],
  fileKind: ['文件','檔案','檔案','File','Ficheiro'],
  format: ['文件类型','檔案類型','檔案類型','File type','Tipo de ficheiro'],
  any: ['不限','不限','不限','Any','Todos'],
  today: ['今天','今天','今天','Today','Hoje'],
  week: ['近 7 天','過去 7 天','最近 7 天','Last 7 days','Últimos 7 dias'],
  month: ['近 30 天','過去 30 天','最近 30 天','Last 30 days','Últimos 30 dias'],
  reset: ['重置筛选','重設篩選','重設篩選','Reset filters','Repor filtros'],
  title: ['文档名称','文件名稱','文件名稱','Document name','Nome do documento'],
  accessed: ['上次打开','上次開啟','上次開啟','Last opened','Última abertura'],
  modified: ['上次修改','上次修改','上次修改','Last modified','Última alteração'],
  savedAt: ['保存时间','儲存時間','儲存時間','Saved','Última gravação'],
  recovery: ['恢复稿','還原草稿','復原草稿','Recovery','Recuperação'],
  manual: ['手动保存','手動儲存','手動儲存','Manual save','Gravação manual'],
  version: ['历史版本','舊版本','歷史版本','Past version','Versão anterior'],
  neverOpened: ['尚未打开','尚未開啟','尚未開啟','Never opened','Nunca aberto'],
  unknownTime: ['时间未记录','未有時間記錄','無時間紀錄','Time not recorded','Hora não registada'],
  addFavorite: ['添加收藏','加入喜愛項目','加入我的最愛','Add to favourites','Adicionar aos favoritos'],
  removeFavorite: ['取消收藏','從喜愛項目移除','從我的最愛移除','Remove from favourites','Remover dos favoritos'],
  missing: ['文件不可用','檔案無法使用','檔案無法使用','File unavailable','Ficheiro indisponível'],
  unknown: ['未知','不詳','不明','Unknown','Desconhecido'],
  untitled: ['未命名文档','未命名文件','未命名文件','Untitled document','Documento sem título'],
  emptyRecent: ['还没有最近文档','未有最近文件','尚無最近文件','No recent documents','Sem documentos recentes'],
  emptyHistory: ['还没有打开记录','未有開啟記錄','尚無開啟紀錄','No opening history','Sem histórico de abertura'],
  emptyFavorites: ['点按文档旁的星标即可收藏','按一下文件旁的星號即可加入喜愛項目','按一下文件旁的星號即可加入我的最愛','Select the star on a document to save it here','Seleccione a estrela de um documento para o guardar aqui'],
  emptyAll: ['还没有文档','未有文件','尚無文件','No documents yet','Ainda não há documentos'],
  noMatches: ['没有找到匹配的文档','找不到相符的文件','找不到符合的文件','No matching documents','Nenhum documento encontrado'],
  noTemplates: ['没有找到匹配的模板','找不到相符的範本','找不到符合的範本','No matching templates','Nenhum modelo encontrado'],
  busy: ['正在处理…','正在處理…','處理中…','Working…','A processar…'],
  documents: ['文档','文件','文件','Documents','Documentos'],
  count: ['{count} 份文档','{count} 份文件','{count} 份文件','Documents · {count}','Documentos · {count}'],
  close: ['关闭','關閉','關閉','Close','Fechar'],
  open: ['打开','開啟','開啟','Open','Abrir'],
  preview: ['预览','預覽','預覽','Preview','Pré-visualizar'],
  storeWarning: [
   '本地记录暂不可用，仍可新建或打开文件。','本機記錄暫時無法使用，仍可新增或開啟檔案。','本機紀錄暫時無法使用，仍可新增或開啟檔案。',
   'Local history is unavailable. You can still create or open files.','O histórico local está indisponível. Pode criar ou abrir ficheiros.'
  ],
  openFailed: ['无法打开，请检查文件并重试。','無法開啟，請檢查檔案後再試。','無法開啟，請檢查檔案後再試一次。','Unable to open this file. Check it and try again.','Não foi possível abrir o ficheiro. Verifique-o e tente novamente.'],
  unsupported: ['请在支持此格式的桌面版中打开。','請在支援此格式的桌面版中開啟。','請使用支援此格式的桌面版開啟。','Open this file in a desktop version that supports its format.','Abra o ficheiro numa versão para computador que suporte este formato.'],
  missingFile: ['原文件已移动或不可用，请重新选择。','原有檔案已移動或無法使用，請重新選擇。','原始檔案已移動或無法使用，請重新選取。','The file was moved or is unavailable. Select it again.','O ficheiro foi movido ou está indisponível. Volte a seleccioná-lo.'],
  restoreFailed: ['草稿已变更，请刷新后重试。','草稿已變更，請重新整理後再試。','草稿已變更，請重新整理後再試一次。','The draft has changed. Refresh and try again.','O rascunho foi alterado. Actualize e tente novamente.'],
  notSaved: ['未保存的更改仍保留在编辑器，请另存后再关闭。','尚未儲存的更改仍在編輯器內，請另存後再關閉。','未儲存的變更仍保留在編輯器中，請另存後再關閉。','Unsaved changes are still in the editor. Save a copy before closing.','As alterações continuam no editor. Guarde uma cópia antes de fechar.'],
  returnCenter: back,
  savedDraft: ['本机草稿','本機草稿','本機草稿','Local draft','Rascunho local'],
  emptyDraft: ['空白文档','空白文件','空白文件','Blank document','Documento em branco'],
  editorFailed: ['未能载入编辑器，请重开应用。','無法載入編輯器，請重新開啟應用程式。','無法載入編輯器，請重新開啟應用程式。','Unable to load the editor. Reopen the app.','Não foi possível carregar o editor. Volte a abrir a aplicação.'],
  language: ['界面语言','介面語言','介面語言','Interface language','Idioma da interface'],
  auto: ['跟随系统语言','跟隨系統語言','使用系統語言','Use system language','Usar idioma do sistema'],
  theme: ['外观','外觀','外觀','Appearance','Aspecto'],
  system: ['跟随系统','跟隨系統','跟隨系統','System','Sistema'],
  light: ['浅色','淺色','淺色','Light','Claro'],
  dark: ['深色','深色','深色','Dark','Escuro'],
  preferenceFailed: ['当前设置只在本次窗口有效。','目前設定只在此視窗有效。','目前設定只在此視窗有效。','These settings apply to this window only.','Estas definições só se aplicam a esta janela.'],
  quickStart: ['快速新建','快速新增','快速新增','Quick start','Criação rápida'],
  moreTemplates: ['更多模板','更多範本','更多範本','More templates','Mais modelos'],
  clearSearch: ['清空搜索','清除搜尋','清除搜尋','Clear search','Limpar pesquisa'],
  actionFailed: ['操作未完成，请重试。','操作未完成，請再試。','操作未完成，請再試一次。','Action not completed. Try again.','Não foi possível concluir a operação. Tente novamente.']
  };
 }
 const cache = new Map();
 function columnKey(ui) {
  const tag = String(ui || '').replace(/_/g,'-').toLowerCase();
  const column = /^pt(?:-|$)/.test(tag) ? 4 : /^en(?:-|$)/.test(tag) ? 3 :
   /^zh-(?:hant-)?(?:hk|mo)$/.test(tag) ? 1 : /^zh-(?:hant|tw|hant-tw)$/.test(tag) ? 2 : 0;
  return tag === 'en-us' ? 'us' : column;
 }
 function letterCenterStrings(ui) {
  const key = columnKey(ui);
  if (!cache.has(key)) {
   const column = key === 'us' ? 3 : key;
   const table = Object.fromEntries(Object.entries(labels()).map(([name, values]) => [name,values[column]]));
   if (key === 'us') Object.assign(table, {
    center:'Document center', returnCenter:usBack,
    favorites:'Favorites', addFavorite:'Add to favorites', removeFavorite:'Remove from favorites',
    clearMessage:'This clears your recent documents list and opening history. Files, local drafts and favorites are kept.'
   });
   cache.set(key,Object.freeze(table));
  }
  return cache.get(key);
 }
 letterCenterStrings.back = ui => {
  const key = columnKey(ui);
  return key === 'us' ? usBack : back[key];
 };
 globalThis.letterCenterStrings = letterCenterStrings;
})();
