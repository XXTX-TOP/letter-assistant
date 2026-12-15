# WPS 文字桌面加载项

用本机 WPS 打开一份样稿，采集正文在当前字体、纸张和打印布局下的分页。采集器使用临时范围，不移动选区、不写回原稿、不联网。加载项不会自行安装，也不会注册启动项。

## 部署边界

发行包中的 `wps/` 是本地运行所需的文件目录。解压后仍需由支持离线加载项的 WPS 客户端按单位配置启用。按照[金山的发布部署说明](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/wps-integration-mode/wps-addin-development/wps-addin-development-instructions)，推荐的 `publish.xml` 模式在首次部署或更新时可能要访问发布站点和加载项压缩包。较早的 `jsplugins.xml` 模式从 12.1.0.16910 起受到限制。此工具包不提供发布站点或安装配置，也不会改写 WPS 的配置文件。

当前入口只接受本机 `file:` 页面，启用后的采集和另存均在本机完成。在线调试服务或网页版 WPS 不适用于此入口。

## 收件人如何检查字体

收件人需在自己的 WPS 文字客户端启用加载项，并打开「文书助手」中的「核对实际分页」窗格。默认会检查当前文档。客户端提供[文档和窗格事件](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/addin-api/event/wps-event) 时，打开文档或切换文档窗口会自动复查，相邻事件会合并。隐藏窗格会暂停检查，关闭窗格时解除监听。没有安装加载项或没有打开窗格时，DOCX 自身不会触发检查，文稿中不添加任何宏。

可取消「在此窗格内自动检查字体」，也可点击「复查字体」。若客户端缺少相应事件或切换文档后提示未更新，请手动复查。自动检查只读取正文前 512 段的文字和可识别字体属性，最多核对 128 个不同的字体名。混合字体、图形中的文字及未识别的文字可能遗漏。自动检查不读取完整 XML，也不使用保存设置来判断嵌字是否成功。

窗格会与 [WPS 可用字体列表](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/wps/Application/member/FontNames) 核对。列表不可用、不完整或超过 4,096 项时只提示无法确认。“未检出”表示列表中没有匹配名称，嵌字和替换情况仍待核对。字体名匹配也不能证明每个字符都有对应字形。请查看实际字形和换页，必要时与发件人提供的 PDF 对照。不会自动下载、安装或上传字体，也不会把客户端字体清单写入报告。

## 使用

1. 保持 `wps/` 目录完整，按本机允许的方式将其作为文字加载项启用。目录内应有 `ribbon.xml`、`main.js`、`taskpane.html`、`taskpane.css`、`taskpane.js`、`collector.js` 和含排版规则与字体检查组件的 `rules.js`。入口 `index.html` 由 WPS 离线模式生成，单独用浏览器打开任务窗格无法访问文稿。
2. 打开样稿，在「文书助手」选项卡中点击「核对实际分页」。展开「本机接口」查看可用项。[桌面端开发说明](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/wps-integration-mode/wps-client-dev-introduction) 和 [任务窗格接口](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/addin-api/TaskPane/task-pane-overview) 不能保证每个 Mac 版本都已实现全部功能。需要以本机的检测和实际导出结果为准。
3. 默认点击「采集当前文档」只会保留排版信息。段落识别和页边界核对会临时读取正文。若需在文书助手中逐页比对，先勾选「含正文，供助手逐页核对」。如需字符坐标，再指定起始字符与个数。一次最多 256 个字符，起点从 1 计。采集时暂停编辑，改动文字、字体或纸张后应重新采集。
4. 填写文件名，再点击另存按钮并选择本机文件夹。每次只写入所选文件，取消选择会停止保存。同名或无法检查文件状态时停止，不会主动替换文件。WPS 提供的[文件接口](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/addin-api/FileSystem/obj) 先检查再写入，请避免其他程序同时写同名文件。支持回读时会核对 JSON 或 XML 的内容。清除结果只清空窗格中的数据，磁盘文件仍保留。
5. PDF 和 XML 分别针对点击时的当前文档，不受「含正文」选项控制。调用 [ExportAsFixedFormat](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/wps/Document/member/ExportAsFixedFormat) 和 [PDF 格式 17](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/wps/enum/WdExportFormat) 后仅检查文件是否存在，须打开复核分页。只有单独选择另存 XML 才会读取 [WordOpenXML](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/wps/Document/member/WordOpenXML)。XML 可能带有原文、图片、批注和作者等属性。请将这些文件和含正文的 JSON 保存在受控目录。

## 如何判读

- 使用 `letter-layout/v1`。实际页码 `page` 从文首按 1 起算，`adjustedPage` 记录文稿设置后的页码。逐页由 [Range.GoTo](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/wps/Range/member/GoTo) 和 [Document.Range](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/wps/Document/member/Range) 定位，核对每一页头尾的实际页码，并将各页依序与全文比较。一个段落可以占多页，每页只保留属于这一页的部分。
- 若页边界或完整性无法确认，`pagination` 为 `paragraphs-only`，`pages` 为空。此时即使有文档总页数或段落首尾页码，也不提供逐页正文。可另存 WPS 的 PDF 用于版面复核。一次最多采集 12,000 段，超过 1,500 页时只采集段落和可用的页码。
- `paragraphs[].index` 和 `characters[].index` 从 0 起算。段落的 `pages` 记录实际页码范围，`role` 由共享排版规则自动识别，可能需要人工复核。长度按 JavaScript UTF-16 代码单元计，范围起止位置沿用 WPS 提供的偏移量。
- [Range.Information](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/wps/Range/member/Information) 的[枚举值](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/jsapi/wps/enum/WdInformation) 1、3、4、5、6、10 分别用于调整后的页码、实际页码、总页数、相对页面的横纵坐标和行号。坐标单位为磅，屏幕外的 `-1` 写作 `null`，实际的 0 保留。未取得的属性不补估算值。默认 JSON 不含正文、字符内容、原文件名、路径或 XML，但仍有页面尺寸、字体和段落结构。

## 单项核对

在源码根目录执行 `node office/wps/test.cjs`。它仅使用 Node 标准库、一份内存合成文稿和模拟文件接口，验证跨页段落、保密默认值、坐标、降级、切换文稿和导出保护。实际加载、文件权限及 PDF 版面仍需在对应 WPS 客户端验证。
