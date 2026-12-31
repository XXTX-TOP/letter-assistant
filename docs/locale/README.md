# 多语言界面与地区设置

适用于 `62ea83dfc75997748fd80bb990b79f29670f84cf` 上的独立组件。它提供语言接口、共享翻译、两个能录入和导出的普通业务模板，以及一个可离线操作的编辑页。主应用的菜单注册、平台桥、地区专用文种和发布由集成方管理。此目录的脚本不会安装应用或启动发布。

## 先试一份文稿

在仓库根目录用 Python 3 生成独立 HTML。成品使用本机字体，运行编辑器无需另装工具或联网。所需字符能否显示取决于目标设备实际可用的字库。省略 `--example` 即从空白稿开始。

```sh
python3 -B src/locale/bundle.py --example editor.html
```

1. 界面选简体中文，文稿选繁體中文（澳門），地区选中国澳门，第二语言选 Português (Macau)。也可直接点“澳门中葡双语示例”。
2. 编辑共用的编号、发文日期，再通过语言按钮分别填写标题、收文对象、正文、结语、署名。业务函要求填写收文对象，通知可省略。正文每行一段，手动空行保留。
3. 切换界面语言核对标签，切换文稿语言核对落款日期。两项操作都保留用户文字。若只需单语，可先保存两种文字的草稿，再切到单语。已有第二语言文字时须确认移除，取消会保留两份文字。
4. 选择“第二语言另起一页”可在两份文字之间插入分页。屏幕上的纸面反映显式分页，长文自然分页请查看目标软件或打印预览。
5. “保存草稿”下载本编辑页的 JSON。“导出 Word”生成可编辑 DOCX。“打印或另存 PDF”使用系统打印。请核对纸型、比例、页眉页脚和导出的实际文件。下载请求发出后，系统可能仍会取消。
6. “检查字体文件”只读用户主动选择的本机字库。多字体文件须选择具体字型，结果只说明这个文件的码位映射。清除结果、打开另一稿或关闭页面会解除引用。若目标客户端缺字，请选用能覆盖所需字符的合法字体，并在目标端重新核对。

本页仅能打开 `business-locales/v1` 草稿。旧版正文、插图、图注、台账和第三方稿件仍由原编辑器处理。本页将拒绝未知格式或额外字段，保留正在编辑的内容。手动界面语言可保存在本机偏好中，未保存的文稿应在关闭前主动下载。控制台测试均使用虚构材料。

请求保存草稿时，编辑页会尝试在当前标签页的 `sessionStorage` 记录最近一次编辑位置。键为 `letter.office.cursor.v1`，仅包含存稿字节的 SHA-256 摘要、语言段、字段、起止位置和选取方向。不会把正文、文件路径或文号写入此记录。摘要只用于比对，不用作保密、签名或身份验证。浏览器自行决定会话记录的保留期。原标签页刷新后重开完全相同的文件才尝试复位。换设备、内容或空白序列变化、存储受限、无可用摘要接口、选区越界时均可正常打开，位置可能不恢复。下载可能被取消，记录本身不能证明保存成功。

## 接入既有宿主

```sh
python3 -B src/locale/bundle.py --host locale.js
```

宿主将 `locale.js` 作为一个普通脚本加载一次，在同一脚本环境调用 `letterLocale`、`letterLocaleUI`、`letterLocaleCoverage`、`letterLocaleDocument`。这些是全局词法绑定。请勿重复注入。CommonJS 可分别加载 `src/locale/index.js`、`controls.js`、`coverage.js`、`document.js`。仅使用共享设置不要求有 Word 引擎。

```js
// Existing UI must supply an empty mount point. Chromium/WKWebView can pass OS choices.
const localeView = letterLocaleUI.mount(settingsNode, {
  initial: { document: 'zh-TW', region: 'TW', paper: 'auto' },
  languages: ['zh-HK', 'en-GB'],
  storage: preferences,     // optional getItem/setItem/removeItem adapter
  onChange(state, key) {
    if (key === 'ui') {
      letterLocaleUI.hostChrome(appRoot, state.ui);
      letterLocaleUI.updateLabels(appRoot, state.ui);
      return;
    }
    // Only the host owns per-draft options. Never change body text on a locale switch.
    updateDraftFormat({document: state.document, region: state.region, paper: state.paperSetting});
  }
});
const state = localeView.state();
letterLocaleUI.hostChrome(appRoot, state.ui);
const card = letterLocale.profile(state.document, state.region, state.paperSetting);
const rows = letterLocaleUI.entries(documentCatalog.items.keys(), state.ui);
```

- `mount` 只在空容器建立四个控件。初始化及 `load({document, region, paper})` 不发编辑、保存或切换事件，`destroy()` 注销监听。载入时沿用当前使用者的界面语言。主程序按需保存文稿设置，切稿时调用 `load`。传入固定 `languages` 后，宿主负责刷新其优先序。留空时读取浏览器语言偏好和 `Intl` 设置，跟随系统模式响应 `languagechange`。
- `state().uiSetting` 保留 `auto` 或手动选择。`state().paperSetting` 同理。`ui`、`document`、`region`、`paper` 是可直接渲染的值。`unavailable` 表示偏好存储被拒绝，此时窗口内仍可操作。唯一偏好键为 `letter.office.ui.v1`。用户恢复跟随系统时移除该键。
- `resolve(input, languages)` 供预检和界面提示。依次检查宿主语言，优先匹配明确地区，再尝试兼容文字或语言，最后使用简体中文。示例为 `en-HK` 可使用英国英语文案且保留 HK 地区，`zh-SG` 可使用简体中文并保留 SG。`issues` 可能包含 `uiFallback`、`documentFallback`、`document`、`region`、`paper`、`rtl`。不得把显式未知稿件设置回写成默认值。`profile`、`restore` 和 `mount` 会拒绝无效的显式文稿参数。
- `normalize(tag)` 识别 `zh-CN`、`zh-HK`、`zh-MO`、`zh-TW` 及明确的脚本标签，接受下划线形式。通用 `zh`、`zh-Hans`、`zh-Hant`、`en`、`pt` 依资源表映射。语言扩展不会改变模板使用的公历和数字。中文拉丁转写不等同于简体中文。仅显式 `document:'auto'` 才在新建时按宿主语言初始化文稿，后续系统语言变化只影响界面。
- `text(ui, key, tokens)` 通过地区差异表、共享列与基础列逐级回退。构建的资源另存默认标签。完全未知的键由低层接口原样返回，已标记的宿主控件保留现有标签。版面文号前缀只读文稿语言配置，缺失菜单译文不会改变正文。`templateName(id, ui)` 与 `entries` 保留原标识，搜索支持显示名和原标识。148 个模板和 13 个分类均有显示名称。这个数量仅描述名称覆盖范围。示例页可编辑的模板为业务函和通知。原稿自定义名称原样显示。
- 可选地区组件的显示名在 `messages.json` 的 `template.<原始 ID>` 下维护，现有目录名称优先。宿主仅把已接入的组件 ID 传给 `entries`，按返回的 `id` 打开并保存。台湾地区公函用 `tw-letter`（草稿格式为 `tw-letter/v1`），香港公函用完整的 `HK/official-correspondence/3.2021-01/zh-Hant/horizontal` 或将末段换成 `vertical`。切换语言时只更新标签。可用 `node tests/locale/region-names.cjs` 核对，追加由 `bundle.py --host` 生成的文件路径可一并检查宿主资源。
- `hostChrome` 仅处理既有表头、侧栏标题、工具栏、帮助、预览命令等稳定节点。不会改 SVG、快捷键、表单值或正文。动态重绘应用菜单后由宿主重新应用。`src/workspace.js` 和 `src/mac-workspace.js` 仍以部分按钮文字选择模板，集成时先把路由改用 `id`，再显示 `label`。本补丁保留这些按钮的原文字。新控件通过 `data-la-text`、`data-la-label`、`data-la-placeholder` 或 `data-la-template` 绑定，`data-la-text` 只标注纯文字叶节点。
- `formatDate('2026-12-28', tag)` 以公历年月日为单位，避免时区移动日期。`formatNumber(value, tag)` 只格式化显示，接受有限安全数值或 BigInt，空值不转成 0。`sort` 返回新数组，`segment` 给出 `unit` 及 `items`。`capabilities(tag)` 反映地区数据是否可用。缺少 Intl 分词器时返回码位序列，不能当作词数。无地区排序支持时采用普通字符串顺序。`profile` 返回纸张毫米尺寸、`geo` 整数 twip、标点、字号、行距、字族候选及 Word 语言。
- `letterLocaleDocument.create(options, example)` 返回新草稿。`restore` 检查结构，`validate` 返回字段及语言段落错误，`checked` 生成排版计划。`docx` 返回 Blob，复用 `src/docx.js` 与 `src/project-docx.js`。浏览器宿主须先备有项目的 `letterTools`、`northLayout`、`officeFaces`、`textMarks`、`makeDocx` 和 `writeProject`。`--host` 不重复打入宿主引擎，独立 HTML 按需打入同一引擎的本地源文件。
- 若地区专用模板有法定字段、专用纪年或不同版心，其适配器负责决定是否采用共享默认值。不得将官署格式强加给通用企业稿，也不得用“地区默认”覆盖既有 Word 原稿的节、字体、徽号和分页控制。

## Word 宿主和界面语言

`letterLocale.resolveOffice(context, input)` 仅读取传入的两项语言，不启动 Office，也不修改宿主。宿主初始化后可传入 `Office.context`。独立编辑页照常使用浏览器偏好。

- `displayLanguage` 对应 Word 的界面语言。助手的 `ui` 为 `auto` 时才跟随它。手动界面选择不回写 Word 功能区。
- `contentLanguage` 是宿主的编辑语言提示。仅在新稿显式传入 `document: 'auto'` 时采用它。无法读取时带 `documentFallback`。遇到 `document`、`rtl`、`region` 或 `paper` 问题须提示并保留原稿，不能自动写回默认设置。
- 已有稿直接传原 `document`、`region` 和 `paper`。副语言和正文由原编辑器持有。不要把返回的显示纸型替代原稿的 `paper: 'auto'`。
- 通过 `templateName` 取得显示名称，按原始编号选模板。Word 独有的 `整改告知书`、`印发通知（联合发文）` 单列，分别与 `整改通知书`、`印发通知` 区分。

语言角色参考 [Microsoft 的加载项本地化说明](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/localization) 与 [Office.Context](https://learn.microsoft.com/en-us/javascript/api/office/office.context?view=common-js-preview)。清单字段和覆盖规则参见 [Resources](https://learn.microsoft.com/en-us/javascript/api/manifest/resources?view=common-js-preview) 与 [Override](https://learn.microsoft.com/en-us/javascript/api/manifest/override?view=common-js-preview)。静态查表无法确定某一版本的真实宿主如何选择最接近的语言。

## 地区标签约定

| 文稿标签 | 兼容标识 | 默认地区 | 默认纸型 | 日期与词汇示例 |
| --- | --- | --- | --- | --- |
| `zh-Hans-CN` | `zh-CN` | CN | A4 | 2026年12月28日，电梯 |
| `zh-Hant-HK` | `zh-HK` | HK | A4 | 2026年12月28日，升降機、行人路 |
| `zh-Hant-MO` | `zh-MO` | MO | A4 | 2026年12月28日，升降機、行人道 |
| `zh-Hant-TW` | `zh-TW` | TW | A4 | 2026年12月28日，電梯、檔案 |
| `en-GB` | `en-Latn-GB` | GB | A4 | 28 December 2026，lift |
| `en-US` | `en-Latn-US` | US | Letter | December 28, 2026，elevator |
| `en-SG` | `en-Latn-SG` | SG | A4 | 28 December 2026，estate |
| `pt-MO` | `pt-Latn-MO` | MO | A4 | 28 de dezembro de 2026，iluminação |

双语共享文号、发文日和纸张，正文与署名各自维护。关闭第二语言但仍存文字、两种语言重复、必填项空白、无效 XML 字符及未支持的双向控制符均阻止正式导出。可保留未完成的 JSON 草稿。尚未提供 RTL 版式、竖排、自动简繁转换或自动互译。界面和业务术语为本项目译稿，正式发送前请由熟悉收件地区用语的人复核。

## 复核

只在空临时目录操作合成样稿。以下是单件检查，不执行完整应用或安装矩阵。在已有 `playwright-core` 和获准的无界面 Chromium 环境运行编辑检查。`LA_CHROME` 可指向已安装的无界面可执行文件。PDF 回读需要 PyMuPDF。缺依赖时脚本会报错。不要把未执行项记为通过。

```sh
work=$(mktemp -d)
node tests/locale/locale.cjs --reference-fonts
python3 -B src/locale/bundle.py --example "$work/editor.html"
node tests/locale/editor.cjs "$work"
python3 -B tests/locale/readback.py "$work"
```

另可用 `python3 -B tests/locale/notice.py "$work"` 单独核对一份美式通知的 DOCX。核对空收文对象、特殊字符、日期、语言属性和 Letter 尺寸。

可选的同一 DOCX 异源回读使用已有的 OfficeCLI 和 foffice。它会报告字体替代，结果不能代替 Word 或 WPS 实际排版。

```sh
officecli view "$work/example.docx" pdf --render foffice -o "$work/roundtrip.pdf" --json > "$work/render.json"
python3 -B tests/locale/readback.py "$work" --roundtrip "$work/roundtrip.pdf" --renderer-report "$work/render.json"
```

`locale.cjs` 对照本次基线目录和原始键，检查语言回退、日期、数字、排序、分词、错误键、双向文字边界、未知文稿和合成字库。`--reference-fonts` 只另读该基线随附的两款 OFL 字体。`editor.cjs` 以一个离线页面验证双语编辑、取消移除、延迟读取、存档重开、两种文件下载、字体选择和窄窗口。`readback.py` 校验同一虚构稿的 16 段、显式分页、语言、缩进、页码、页界和文本，同时对改标题、改段落语言、删分页、少页、改葡文及替换字符做反向检查。字体标识无法从 PDF 充分核实时保持未确认。

### 可选的多语言内容与 Word 验证

独立编辑器默认只打包公共资源。项目有附加语言源码时，`--content` 可在构建时合并。缺少 `tools/locale_content.py` 时明确报错。合并只接收消息、目录和地区差异，不携带内部审阅记录。新增的地区列可改变原先通过共享列显示的名称。需把这些变化与双方都有同名条目的译法分歧分别复核。

在纯后台环境下用两份小型虚构稿检查下载和重开。测试只接受无界面的 Chromium shell，可指定新目录收集 JSON 和 DOCX。

```sh
work=$(mktemp -d)
python3 -B src/locale/bundle.py --content "$work/ui.html"
python3 -B src/locale/bundle.py --content --host "$work/host.js"
node tests/locale/ui-drafts.cjs "$work/ui.html" "$work/samples"
node tests/locale/region-names.cjs "$work/host.js"
```

以下是当前基线的候选清单复核。先在独立副本准备地区内容生成器，将 `review` 指向同版的 `ribbon-matrix.json` 和 `decisions.json` 所在目录。省略 `--matrix` 可仅检查结构和默认值。改动主打包器后，应以 `--reference` 指定原始默认清单，并用主打包器的实际输出作为 `--candidate`。

```sh
python3 -B tools/locale_manifest.py --core src/locale > "$work/manifest.xml"
python3 -B tests/locale/word-manifest.py --candidate "$work/manifest.xml" \
  --matrix "$review/ribbon-matrix.json" --out "$work/word.json"
node tests/locale/office-languages.cjs "$work/host.js" "$work/word.json"
node tests/locale/locale-decisions.cjs "$work/host.js" "$review/decisions.json" "$work/word.json"
```

`office-languages.cjs` 运行实际命令、窗格选择逻辑及模板目录，模拟控件、宿主和文件准备。它验证到达的原始模板编号，不向文档写入内容。清单复核不包含安装、商店校验、实际 Word/WPS 运行或系统字体复排。

详见[依据和限制](sources.md)。
