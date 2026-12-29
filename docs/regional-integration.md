# 地区文书与主稿

在主编辑器的“语言与地区”旁选择“地区文书”。每种文书在当前窗口保留一份编辑内容。选回原文种或返回主稿后再打开，未存的字仍在。文种名称旁的圆点表示有未保存的修改。退出或刷新前，请分别保存需要保留的文稿。

“打开草稿”只读取用户选择的地区草稿。若同一文种已有未保存内容，替换前会要求确认。在读取、导出或保存期间继续输入，旧的结果不会清掉新改动。“新建”只重置选中的文种。地区文书不写入普通稿件、最近草稿或发文台账。

## 接入范围

| 入口 | 原文种或编号 | 版式 |
| --- | --- | --- |
| 通用双语 | 函、通知 | 主文与第二语言分别填写，纸张随所选地区或明确指定 |
| 中国香港 | 香港公函横式、直式短函 | 繁体，A4 |
| 中国澳门 | oficio、carta、informacao、proposta、parecer | 中葡双语，A4 |
| 中国台湾 | tw-letter | 繁体，A4，使用原模块的分页和民国纪年 |
| 英国 | reply、notice、decision | 英式英语，A4 |
| 新加坡 | letter、notification、certificate | 新加坡英语，A4 |
| 美国 | block、state-letter、state-memo、fhwa-memo | 美式英语，Letter |

通用文书在新建时读取界面之外的文稿语言、地区和纸张偏好。地区专用文种保留原来的字段、语种、字号、纸张及校验规则。切换界面不翻译正文、重建表单或改变原文种。专用字段与规范提示沿用各地模块的用语。香港使用普通信笺，不请求徽号。示例、签章和个人资料不会自动写入新稿。

先用“保存草稿”保存可继续编辑的 JSON。香港、台湾和通用双语文书沿用已有的草稿文件结构。其他四地使用 `region-document/v1`，保存原文种编号、地区、文稿语言、纸张与严格限定的字段。文件上限为 2 MiB。桌面保存回执为真时清除已保存文稿的修改标记。仅发出下载请求时保留该标记，请核对实际文件。

“另存 Word”通过各地区原来的写入器生成可编辑的 DOCX。屏幕预览用于核对内容和版式，最终分页、字体和缺字需在目标 Office 或 WPS 上核实。地区窗口拦截主稿的打印入口。需要 PDF 或纸本时，先导出 Word，按文稿的 A4 或 Letter 设置打印。没有复用主稿的 A4 屏幕截图。

## 集成与复核

构建时在语言层之后调用 `src/region-host/bundle.py` 的 `embed(html, root, native)`。语言层提供 `#laRegionalSlot`、`window.letterAppLocale.get()` 与 `window.letterLocale`、`window.letterLocaleUI`、`window.letterLocaleDocument`。所有模板按固定编号路由，文稿只作为纯文本或字段值处理。编辑区使用模态对话框和独立的 Shadow DOM，不加载外部页面、不接收外部消息。地区表单复用宿主的 `download` 与本地文件选择器。

宿主接收 `la-region-visibility` 的 `detail.open` 及 `detail.dirty`，可查询 `window.letterRegional.isOpen()` 与 `hasUnsaved()`。只要地区窗口已打开，新建、打开、保存、Word、打印和返回操作分别交给 `action('new'|'open'|'save'|'export'|'print'|'close')`。返回值为异步结果，取消、拒绝或未回执时均不得转向主稿执行。关闭后仍须在退出前检查所有文种的未保存状态。

- `node tests/region-host/check.cjs` 在内存中加载构建脚本的实际模型、表单和共享 Word 写入器。使用合成事件检查切换文种和语言、未确认输入、迟到读写、保存取消、普通稿隔离，并读取一份中葡合成 DOCX 的正文。
- `node tests/region-host/browser.cjs dist/LetterAssistant.html chrome` 用于托管回归。它检查普通编辑器的可见入口、20 个文种、切换时的选区、打开与下载，以及无外部请求。
- 真机验收还要核对 macOS 与 Windows 的系统保存回执、当前稿件和地区稿的快捷键与退出保护。地区模块的原生字体、实际 Word 与 WPS 分页对照另计。
