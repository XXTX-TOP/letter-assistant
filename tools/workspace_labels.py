"""Generate AppKit display strings from the reviewed, bundled locale catalog.

The web content supplies a locale tag only. Native commands, targets and
permissions are independent of display names. No draft text is interpolated.
"""
import argparse
import json
import runpy
from pathlib import Path

_locale = runpy.run_path(str(Path(__file__).resolve().with_name('locale_content.py')))
TAGS, CONTENT, VARIANTS = (_locale[key] for key in ('TAGS', 'CONTENT', 'VARIANTS'))
bundle, content, load = (_locale[key] for key in ('bundle', 'content', 'load'))

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / 'packaging/WorkspaceLabels.swift'

# Primary UI labels shared with the editor live in src/locale. These additional
# strings identify native controls, not document content or template IDs.
EXTRA = """AI 已关|AI 已關閉|AI 已關閉|AI off|IA desativada
工作联系函助手 · 预览版|工作聯絡函助手 · 預覽版|工作聯絡函助手 · 預覽版|Letter Assistant · Preview|Assistente de correspondência · Pré-visualização
工作联系函助手 · 个人体验版|工作聯絡函助手 · 個人體驗版|工作聯絡函助手 · 個人體驗版|Letter Assistant · Personal Preview|Assistente de correspondência · Versão pessoal
行内补全|行內補全|行內補全|Inline|Em linha
词库模式|詞庫模式|詞庫模式|Dictionary|Dicionário
加载续写|載入續寫|載入續寫|Load predictions|Carregar sugestões
关闭 Qwen3 逐字续写|關閉 Qwen3 逐字續寫|關閉 Qwen3 逐字續寫|Turn off Qwen3 predictions|Desativar sugestões do Qwen3
开启 Qwen3 逐字续写|開啟 Qwen3 逐字續寫|開啟 Qwen3 逐字續寫|Turn on Qwen3 predictions|Ativar sugestões do Qwen3
允许 AI 补充词组和短句|允許 AI 補充詞組和短句|允許 AI 補充詞組和短句|Allow AI phrases and short sentences|Permitir expressões e frases curtas de IA
我的文稿|我的文件|我的文件|My documents|Os meus documentos
突发事件|突發事件|突發事件|Incidents|Incidentes
查找文种  ⌘K|搜尋文種  ⌘K|搜尋文別  ⌘K|Find a template  ⌘K|Pesquisar modelo  ⌘K
历史记录  ⌘R|歷史記錄  ⌘R|歷程記錄  ⌘R|History  ⌘R|Histórico  ⌘R
Word 模板库  ⌘T|Word 範本庫  ⌘T|Word 範本庫  ⌘T|Word templates  ⌘T|Modelos do Word  ⌘T
查询登记  ⌘L|查詢登記  ⌘L|查詢登記  ⌘L|Find records  ⌘L|Procurar registos  ⌘L
字体与段落  ⌘1|字型與段落  ⌘1|字型與段落  ⌘1|Fonts and paragraphs  ⌘1|Tipos de letra e parágrafos  ⌘1
页面与缩放  ⌘2|頁面與縮放  ⌘2|頁面與縮放  ⌘2|Page and zoom  ⌘2|Página e ampliação  ⌘2
预览与填写  ⌘3|預覽與填寫  ⌘3|預覽與填寫  ⌘3|Preview and edit  ⌘3|Pré-visualizar e editar  ⌘3
切换侧边栏  ⌘0|切換側邊欄  ⌘0|切換側邊欄  ⌘0|Toggle sidebar  ⌘0|Alternar barra lateral  ⌘0
外观 · 自动|外觀 · 自動|外觀 · 自動|Appearance · Automatic|Aspeto · Automático
外观 · 明亮|外觀 · 淺色|外觀 · 淺色|Appearance · Light|Aspeto · Claro
外观 · 暗色|外觀 · 深色|外觀 · 深色|Appearance · Dark|Aspeto · Escuro
显示|顯示|顯示|View|Visualização
格式|格式|格式|Format|Formato
文稿|文件|文件|Document|Documento
常用|常用|常用|Shortcuts|Atalhos
同网协作|區域網絡協作|區域網路協作|Local collaboration|Colaboração na rede local
导出 PDF|輸出 PDF|匯出 PDF|Export PDF|Exportar PDF
窗口已切换，请重新导出 PDF。|視窗已切換，請重新輸出 PDF。|視窗已切換，請重新匯出 PDF。|The active window changed. Please export the PDF again.|A janela ativa mudou. Volte a exportar o PDF.
继续|繼續|繼續|Continue|Continuar
请先确认或取消正在输入的文字。|請先確認或取消正在輸入的文字。|請先確認或取消正在輸入的文字。|Confirm or cancel the current text input first.|Confirme ou cancele primeiro o texto em composição.
正在同步最后一笔…|正在同步最後一次修改…|正在同步最後一次修改…|Syncing the last edit…|A sincronizar a última alteração…
⌘ ↩  完成编辑|⌘ ↩  完成編輯|⌘ ↩  完成編輯|⌘ ↩  Finish editing|⌘ ↩  Concluir edição
命令面板…|指令面板…|指令面板…|Command palette…|Paleta de comandos…
地区模板…|地區範本…|地區範本…|Regional templates…|Modelos regionais…
搜索模板|搜尋範本|搜尋範本|Search templates|Pesquisar modelos
显示或隐藏模板库|顯示或隱藏範本庫|顯示或隱藏範本庫|Show or hide templates|Mostrar ou ocultar modelos
切换仅显示文稿|切換只顯示文件|切換只顯示文件|Toggle document view|Alternar vista do documento
审阅中心|審閱中心|校閱中心|Review|Revisão
文档审阅中心|文件審閱中心|文件校閱中心|Document review|Revisão de documentos
切换外观|切換外觀|切換外觀|Change appearance|Alterar aspeto
常用功能|常用功能|常用功能|Shortcuts|Atalhos
搜索常用功能|搜尋常用功能|搜尋常用功能|Search shortcuts|Pesquisar atalhos
文书模板|文書範本|文書範本|Templates|Modelos
没有匹配的功能|沒有相符的功能|沒有相符的功能|No matching commands|Nenhum comando encontrado
没有匹配的模板|沒有相符的範本|沒有相符的範本|No matching templates|Nenhum modelo encontrado
识别与写作|識別與寫作|辨識與寫作|Recognition and writing|Reconhecimento e escrita
阅读与附件|閱讀與附件|閱讀與附件|Reading and attachments|Leitura e anexos
图片文字识别|圖片文字識別|圖片文字辨識|Image text recognition|Reconhecimento de texto
录音转文字|錄音轉文字|錄音轉文字|Transcribe audio|Transcrever áudio
文种推荐|文種建議|文別建議|Suggest a document type|Sugerir tipo de documento
文字复核|文字覆核|文字校對|Proofread|Revisão de texto
PDF 复核|PDF 覆核|PDF 校對|Review PDF|Rever PDF
OFD 阅读|閱讀 OFD|閱讀 OFD|Read OFD|Ler OFD
文件快览|檔案快速查看|快速查看檔案|Quick Look|Vista rápida
浏览图片|瀏覽圖片|瀏覽圖片|Browse images|Ver imagens
文件完整性校验|檔案完整性檢查|檔案完整性檢查|Verify file integrity|Verificar integridade
独立编辑正文…|在獨立視窗編輯內文…|在獨立視窗編輯內文…|Edit in separate window…|Editar em janela separada…
分栏编辑正文…|分欄編輯內文…|分欄編輯內文…|Edit in split view…|Editar em vista dividida…
原位使用 Mac 输入控件|就地使用 Mac 輸入控制項|就地使用 Mac 輸入控制項|Use native Mac fields|Usar campos nativos do Mac
安装或更新 Word 文书助手…|安裝或更新 Word 文書助手…|安裝或更新 Word 文書助手…|Install or update the Word add-in…|Instalar ou atualizar o suplemento do Word…
工作联系函助手帮助|工作聯絡函助手說明|工作聯絡函助手說明|Letter Assistant Help|Ajuda do Assistente de correspondência
打开本地 PDF 复核…|開啟本機 PDF 覆核…|開啟本機 PDF 校對…|Review a local PDF…|Rever um PDF local…
打开本机文件快览…|快速查看本機檔案…|快速查看本機檔案…|Quick Look a local file…|Vista rápida de um ficheiro local…
接力相机 · 接收扫描附件…|接續互通相機 · 接收掃描附件…|接續互通相機 · 接收掃描附件…|Continuity Camera – Scan an attachment…|Câmara de continuidade – Digitalizar anexo…
本机文件完整性校验…|本機檔案完整性檢查…|本機檔案完整性檢查…|Verify a local file…|Verificar um ficheiro local…
本机文种推荐…|本機文種建議…|本機文別建議…|Suggest a document type locally…|Sugerir tipo de documento localmente…
浏览本机图片缩略图…|瀏覽本機圖片縮圖…|瀏覽本機圖片縮圖…|Browse local thumbnails…|Ver miniaturas locais…
本机 Spotlight 标题索引…|本機 Spotlight 標題索引…|本機 Spotlight 標題索引…|Local Spotlight title index…|Índice local de títulos do Spotlight…
工作联系函|工作聯絡函|工作聯絡函|Work correspondence|Ofício de trabalho
启用 Qwen3 逐字续写…|啟用 Qwen3 逐字續寫…|啟用 Qwen3 逐字續寫…|Enable Qwen3 predictions…|Ativar sugestões do Qwen3…
逐字续写|逐字續寫|逐字續寫|Predict|Sugerir
续写已开|續寫已開|續寫已開|Predicting|Sugestões ativas
续写暂停|續寫暫停|續寫暫停|Paused|Em pausa
加载中|載入中|載入中|Loading|A carregar
关闭 Qwen3 逐字续写（就绪）|關閉 Qwen3 逐字續寫（就緒）|關閉 Qwen3 逐字續寫（就緒）|Turn off Qwen3 predictions (ready)|Desativar sugestões do Qwen3 (pronto)
关闭 Qwen3 逐字续写（加载中）|關閉 Qwen3 逐字續寫（載入中）|關閉 Qwen3 逐字續寫（載入中）|Turn off Qwen3 predictions (loading)|Desativar sugestões do Qwen3 (a carregar)
关闭 Qwen3 逐字续写（暂停）|關閉 Qwen3 逐字續寫（本機工具暫停）|關閉 Qwen3 逐字續寫（本機工具暫停）|Turn off Qwen3 predictions (paused)|Desativar sugestões do Qwen3 (em pausa)
Qwen3 逐字续写（请先关闭行内补全）|Qwen3 逐字續寫（請先關閉行內補全）|Qwen3 逐字續寫（請先關閉行內補全）|Qwen3 predictions (turn off inline suggestions first)|Sugestões do Qwen3 (desative primeiro as sugestões em linha)
本机 AI 行内补全（逐字续写已启用）|本機 AI 行內補全（逐字續寫已啟用）|本機 AI 行內補全（逐字續寫已啟用）|Inline suggestions (Qwen3 predictions enabled)|Sugestões em linha (Qwen3 ativo)
关闭本机 AI 行内补全（加载中）|關閉本機 AI 行內補全（載入中）|關閉本機 AI 行內補全（載入中）|Turn off local AI inline suggestions (loading)|Desativar sugestões em linha de IA local (a carregar)
关闭本机 AI 行内补全（就绪）|關閉本機 AI 行內補全（就緒）|關閉本機 AI 行內補全（就緒）|Turn off local AI inline suggestions (ready)|Desativar sugestões em linha de IA local (pronto)
关闭本机 AI 行内补全（本地工具暂停）|關閉本機 AI 行內補全（本機工具暫停）|關閉本機 AI 行內補全（本機工具暫停）|Turn off local AI inline suggestions (paused)|Desativar sugestões em linha de IA local (em pausa)
允许无确定候选时生成短续写（实验）|沒有確定選項時允許生成短續寫（實驗）|沒有確定選項時允許產生短續寫（實驗）|Generate a short continuation if no match is found (experimental)|Gerar um texto curto se não houver correspondência (experimental)"""


def rows():
    data = bundle(content(), {tag: load(CONTENT / (tag + '.json')) for tag in VARIANTS}, ROOT / 'src/locale')
    output = {}
    for key, row in data['messages'].items():
        if key.startswith('menu.') or key in ('field.search', 'app.title', 'library.common'):
            output[row[0]] = (row, 'messages', key)
    # These are headings for the app's pinned subsets, distinct from the
    # full catalogue's group IDs. Match the aliases used by the web editor.
    surface = load(ROOT / 'src/app-locale/labels.json')
    for key in ('surface.notices', 'surface.engineering'):
        row = surface[key]
        output[row[0]] = (row, 'messages', key)
    for key, row in data['catalog'].items():
        output[key] = (row, 'catalog', key)
    for line in EXTRA.splitlines():
        row = line.split('|')
        if len(row) != 5 or not all(row):
            raise ValueError(line)
        output.setdefault(row[0], (row, 'extra', row[0]))
    result = {}
    for key, (row, source, k) in sorted(output.items()):
        translations = [data['variants'].get(tag, {}).get(source, {}).get(k, row[idx]) for tag,idx in TAGS.items()]
        if translations[0] != key or any(not val or len(val)>160 or '\n' in val or '"""' in val or '\\#' in val for val in translations):
            raise ValueError(key)
        result[key] = translations[1:]
    return result


def generate():
    payload = json.dumps(rows(), ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    payload = payload.replace('],"', '],\n"')
    return '''// Generated by python3 -B tools/workspace_labels.py from reviewed display strings.
// Commands and draft IDs always retain the original values.
import Foundation

struct WorkspaceLabels: Sendable {
    static let supported = ''' + json.dumps(list(TAGS)) + '''
    let tag: String
    private let index: Int

    init(_ code: String = "zh-Hans-CN") {
        index = Self.supported.firstIndex(of: code) ?? 0
        tag = Self.supported[index]
    }

    static func has(_ original: String) -> Bool { rows[original] != nil }

    func text(_ original: String) -> String {
        guard index > 0, let row = Self.rows[original], index <= row.count else { return original }
        return row[index-1]
    }

    private static let rows: [String: [String]] = {
        let data = #"""
''' + payload + '''
"""#
        return (try? JSONDecoder().decode([String:[String]].self, from: Data(data.utf8))) ?? [:]
    }()
}
'''


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    data = generate()
    if args.check:
        if TARGET.read_text(encoding='utf-8') != data:
            raise SystemExit('Rebuild native display names with tools/workspace_labels.py')
    else:
        TARGET.write_text(data, encoding='utf-8')
    print(f'{len(rows())} AppKit strings, {len(TAGS)} locale selections')
