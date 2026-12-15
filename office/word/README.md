# Microsoft Word 排版采集加载项

在 Word 中打开样稿，读取正文段落、物理分页和原文档的版式属性。采集器不改变选区、文字、样式或文件，不上传文稿和报告。是否适合签发或归档仍需人工复核。

## 启用条件

本版仅支持 Mac 和 Windows 桌面版 Word。在网页版和 iPad 上会提示改用桌面版，采集保持关闭。

使用构建产物中的加载项清单和相配套的网页文件。将 `taskpane.html`、`taskpane.css`、`taskpane.js`、`collector.js` 以及包含共享排版规则和字体检查组件的 `rules.js` 放在同一个受信任的 HTTPS 目录，清单的任务窗格地址须与实际部署地址一致。按所在单位的 Word 加载项管理方式启用。代码和测试均不自动部署或安装。

本加载项从 [Microsoft 官方 CDN 加载正式版 Office.js](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/understanding-the-javascript-api-for-office)，使用时须能访问托管站点和微软组件。安装时会请求 **读写文档** 权限。根据[微软的权限规定](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/requesting-permissions-for-api-use-in-content-and-task-pane-add-ins)，即使只读取正文和分页，调用 Word 专用 API 也必须声明 `ReadWriteDocument`。采集器代码只读当前文档。鉴于该授权允许代码写入文档，启用前请核实加载项来源及托管站点。

## 收件人如何检查字体

收件人需要先在自己的桌面 Word 中启用并打开这个加载项。窗格载入或恢复可见时，默认自动检查当前文档。可在窗格顶部取消「在此窗格内自动检查字体」，也可在安装字体或换稿后点击「复查字体」。相同结果不会反复弹窗。仅收到或打开一份 DOCX 不会启动此检查。

微软的 [OnDocumentOpened 全局事件](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/event-based-activation) 需要管理员部署。本版不注册该事件，不为文稿设置自动打开任务窗格，不写入宏或启动配置。若切换文档时窗格没有重新加载或恢复显示，请手动复查。

自动检查会在本机临时读取正文 XML，按实际用字、直接格式和样式继承识别字体。主题字体无法解析时留待核对。支持 [WordApiDesktop 1.4 的字体集合](https://learn.microsoft.com/en-us/javascript/api/word/word.fontnamecollection?view=word-js-preview) 时会与 Word 可用字体名比较。最多检查 20,000 个文字片段、128 个不同字体名。客户端列表不可用、不完整或超过 4,096 项时，窗格会说明无法确认。不会用网页字体测试来推断系统缺少字体。

“未检出”仅表示 Word 返回的可用字体列表未找到匹配名称。文档存在嵌字引用时会单独提示，引用本身不能证明字体已成功加载。字体名称匹配也不能保证每个字形都可用。请查看正文、标点和换页，必要时与发件人提供的 PDF 对照。字体检查不会自动下载、安装或上传字体，也不会把客户端字体清单写入报告。

## 使用和判读

1. 在 Word 中打开样稿，切换到打印布局，等待字体和分页稳定。打开任务窗格，查看实际检测到的 Word 版本、平台、物理页和 PDF 支持情况。
2. 点击「采集当前文档」。默认结构报告含字段长度、段落角色、页码和版式信息。生成时会在内存中读取正文和 XML。默认下载的 JSON 不含正文、原始 XML、图片或批注，仍含字体名称、样式标识和页面尺寸等信息。
3. 如果要逐页比对，先勾选「JSON 含正文，供助手逐页核对」。由 Word 实际提供分页且采集完整时，将该 JSON 载入文书助手。段落和页面各自记录本范围内的正文，跨页段落按 Word 返回的页面范围划分。
4. 如需另存 PDF 或原始 XML，分别勾选对应选项。它们可能含全文、图像和文档属性，XML 还可能保留批注等内容。两个选项独立于 JSON 正文开关。采集结束后点相应下载链接，文件落盘位置取决于 Word 内置浏览器和本机策略。请打开 PDF 检查实际版面。
5. 采集中可取消。若采集期间文档 XML、页数、页码或逐页正文变化，程序将舍弃结果。编辑后请重新采集。清除结果或离开窗格会释放临时下载链接，已经下载的文件仍保留。

## 数据范围

- 基础采集要求 WordApi 1.3，读取 [Word 正文和段落](https://learn.microsoft.com/en-us/javascript/api/word/word.body?view=office-js)。分页使用 [WordApiDesktop 1.2 的 Range.pages 和 Page.getRange](https://learn.microsoft.com/en-us/javascript/api/requirement-sets/word/word-api-desktop-1-2-requirement-set?view=word-js-preview)。[物理页索引](https://learn.microsoft.com/en-us/javascript/api/word/word.page?view=word-js-preview) 从 1 起算，独立于印刷页码的起始设置。若缺少分页接口，报告会标注 `paragraphs-only`，`pageCount` 为 `null`，`pages` 为空，不能用来逐页核对。
- `letter-layout/v1` 的段落索引从 0 起算，页码从 1 起算。长度按 UTF-16 代码单元计。共享规则自动识别标题、署名等角色，疑似跨页或分离位置须人工检查。正文范围不涵盖页眉、页脚和浮动文本框。
- `metadata` 分开保留正文直接格式、段落标记、文字片段、样式继承关系、文档默认值和分节参数。XML 中的版式属性沿用原始单位，例如页边距以缇计，字号以半磅计。缺失属性不推算为关闭。XML 和 Word 段落数量不一致时，保留两套索引并显示提示。
- 单次处理上限为 12,000 段、1,500 页和 48 MiB XML。分页和段落范围按 64 个一批读取。PDF 选项要求桌面 Word 同时具备 [File 和 PdfFile 接口集](https://learn.microsoft.com/en-us/javascript/api/requirement-sets/common/office-add-in-requirement-sets) 及 [getFileAsync 方法](https://learn.microsoft.com/en-us/javascript/api/office/office.document?view=common-js-preview)。每次请求 256 KiB 分片，单份 PDF 最多 128 MiB 和 2,048 片，核对长度、顺序和文件头。取得文件后，无论成功、取消或中途出错都会请求 [关闭文件](https://learn.microsoft.com/en-us/javascript/api/office/office.file?view=common-js-preview)，未确认关闭时不提供下载。

## 托管测试

只在 GitHub 托管运行器上执行 `node tests/layout/word-host.cjs chrome`，使用仓库既有的 Playwright Core 和 Chrome。脚本从项目 DOCX 生成器取得合成样稿的真实 XML 部件，在离线浏览器中注入模拟 Office 接口，核对批次、样式、分页变化、分片出错后的关闭请求、取消和下载内容。真实 Word 的权限、字体渲染、分页、PDF 质量与下载行为仍需在目标客户端验证。
