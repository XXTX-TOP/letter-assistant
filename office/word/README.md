# Microsoft Word 文书助手

使用 Word 顶部的“文书助手”处理当前文档。打开窗格识别原稿、查字体、看选区参数和采集分页时不写正文。**在窗格填写、应用格式、重算或载入模板会直接改动当前文档。** 请先另存副本，完成后由你决定是否保存或发送。

## 启用条件

本版仅支持 Mac 和 Windows 桌面版 Word。在网页版和 iPad 上会提示改用桌面版，采集保持关闭。

- **Mac**　先打开一次桌面版 Word。在工作联系函助手正式版中选“帮助 → 安装或更新 Word 文书助手…”。保存当前文档，完全退出 Word，再次打开。如果是首次使用，检查 Word 的“加载项”列表。此后桌面助手会检查由它管理的清单，保留其他加载项和更高的版本。自定义文件名或自托管地址需自行管理。
- **Windows**　使用工具包中的 `word/manifest.xml`，按单位支持的方式部署。可参考微软的[集中部署说明](https://learn.microsoft.com/en-us/microsoft-365/admin/manage/centralized-deployment-of-add-ins)和[共享文件夹测试方法](https://learn.microsoft.com/en-us/office/dev/add-ins/testing/create-a-network-shared-folder-catalog-for-task-pane-and-content-add-ins)。独立的 Windows 编辑器安装包不会更改 Office 的信任设置。
- **自托管**　完整保留打包后的 Word 页面、脚本、样式、图标和版本文件。用 `python3 office/package.py --origin https://example.org/word --site dist/word-site` 生成站点，把 `dist/word-site/word/` 放在指定 HTTPS 目录，注册对应清单。务必替换示例地址，保持站点与清单一致。仅上传静态文件。

本加载项从 [Microsoft 官方 CDN 加载正式版 Office.js](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/understanding-the-javascript-api-for-office)，使用时须能访问托管站点和微软组件。安装时会请求 **读写文档** 权限。根据[微软的权限规定](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/requesting-permissions-for-api-use-in-content-and-task-pane-add-ins)，即使只读取正文和分页，调用 Word 专用 API 也必须声明 `ReadWriteDocument`。输入和功能区命令会用到写入权限。鉴于该授权允许代码写入文档，启用前请核实加载项来源及托管站点。

## 直接使用

| 操作 | 结果与限制 |
| --- | --- |
| 新建 | 选择常用模板或全部模板。当前稿已有文字、表格、控件、修订或页眉页脚时，请另开新文档。 |
| 导入 | 支持 DOCX、DOTX 和助手模板 JSON。保留源文件，填写控件来自明确标记。超过载入限制时可另存副本，移除嵌字须单独选择。 |
| 填写 | 识别当前文种和可改字段，正文按回车分段。输入法选词后才同步。旧稿中含图片、域、签字或定位不确定的内容请用 Word 直接编辑。 |
| 选区 | 只连接同一段内的普通文字。移动光标不会换掉连接位置。要换位置先停止同步。 |
| 文字、段落 | 在功能区设字体、字号、颜色、对齐、缩进或行距，操作前先选中目标文字。 |
| 选区参数 | 随选区查看段落、字体、行距和原始 XML。选中文本格式一致且能完整读取时，可导出正文样式 JSON，包含字体、字号、行距、首行缩进、对齐、段前后间距、与下段同页、段中不分页和孤行控制。 |
| 排版 | 采集当前文档。物理页号以实际返回值为准，不支持的客户端仍可核对段落。 |

**只改落款日期**　打开已有工作联系函，在「填写」中修改「落款日期」。对已识别的日期，输入不完整或日期不存在时保留原文。发文时间与落款日期各自独立，修改其中一项不会重编文号。若同一处包含不同格式、受保护内容或无法唯一定位，请直接在 Word 核对。检查原稿和副本时，可用「排版检查 → 发送前检查 → 与原稿对比」核对图片、图注和差异段落。

**提取样式**　「选区参数」只读取当前选区。导出仅保存排版参数。自动段距、按行段距或同一选区内的分页设置不一致时，不会导出可能失真的样式。要改文字，使用「选区」连接已选中的普通文字，再输入。

日报按累计与正式销项计算差额和比例。新建户内日报时可以设置施工单位及工种、加急户和分专业整改明细行数。后两项可填零省略，总填写项不得超过 500 处。按户明细批量汇总请使用完整编辑器。已售、未售、加急各自计算，总体取你填入的总账。加急事项不再累加。展开“日报核对”可查看无效日期、已售和未售合计与总体不符、加急超出总数、单位工种重复等提醒。核对只读已同步的数字，保留手填原数。直接在 Word 里改数字后点“重新识别当前文档”，确认原数再按提示重算。考核单和警告通知书的同一字段联动两联，签字与审批保留手填。合同金额复核请在桌面版完成。

文稿与照片由当前客户端处理。出现“已暂停”时，先复制需要保留的输入，核对 Word 已有改动，再重新识别。保留原稿时请另存。窗格提示有新版本时先处理未同步内容再更新。功能区按钮的增减需要更新清单并重启 Word。

## 在当前文档中复核

在“排版检查 → 发送前检查”点“检查当前 Word”。本次操作只读取一次当前文档的完整副本。使用 [Office 文档接口](https://learn.microsoft.com/javascript/api/office/office.document#getfileasync-filetype--options--callback-) 分片读取，结束或异常时释放文件句柄。没有相应接口或文档不适用时，可以手动选取已保存的普通 DOCX。若填写尚未同步，请先完成同步或核对冲突。检查完成后如继续编辑，请重新运行。

展开“与原稿对比”选择较早版本。可核对正文、内嵌位图、图组顺序、显示尺寸和紧邻图注，结果只在本次窗口显示。无正文统计不含文件名、正文、链接地址或图片。分页采集属于另一项操作，含正文报告、原始 XML 及 PDF 可能保留个人信息。

窗格写入前会复读已识别的关联位置，包括房号、主送和相关行的单位或工种。修改项目、撤销或换户后如出现暂停，请保留需要的内容并重新识别。本功能不能锁定其他人的编辑，请避免多人同时更改同一字段。

## 收件人如何检查字体

收件人需要先在自己的桌面 Word 中启用并打开这个加载项。点击“查字体”进入字体窗格，默认自动检查当前文档。可在窗格顶部取消「在此窗格内自动检查字体」，也可在安装字体或换稿后点击「复查字体」。相同结果不会反复弹窗。仅收到或打开一份 DOCX 不会启动此检查。

微软的 [OnDocumentOpened 全局事件](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/event-based-activation) 需要管理员部署。本版不注册全局事件。支持的 Word 可在填写窗格勾选“下次打开本稿时显示填写窗格”，保存后生效。直接在空白稿载入内置模板时会尝试为本稿启用，可以取消。若切换文档时窗格没有重新加载或恢复显示，请手动复查。

自动检查会在本机临时读取正文 XML，按实际用字、直接格式和样式继承识别字体。主题字体无法解析时留待核对。支持 [WordApiDesktop 1.4 的字体集合](https://learn.microsoft.com/en-us/javascript/api/word/word.fontnamecollection?view=word-js-preview) 时会与 Word 可用字体名比较。最多检查 20,000 个文字片段、128 个不同字体名。客户端列表不可用、不完整或超过 4,096 项时，窗格会说明无法确认。不会用网页字体测试来推断系统缺少字体。

“未检出”仅表示 Word 返回的可用字体列表未找到匹配名称。文档存在嵌字引用时会单独提示，引用本身不能证明字体已成功加载。字体名称匹配也不能保证每个字形都可用。请查看正文、标点和换页，必要时与发件人提供的 PDF 对照。字体检查不会自动下载、安装或上传字体，也不会把客户端字体清单写入报告。

## 使用和判读

1. 在 Word 中打开样稿，切换到打印布局，等待字体和分页稳定。打开任务窗格，查看实际检测到的 Word 版本、平台、物理页和 PDF 支持情况。
2. 点击「采集当前文档」。默认结构报告含字段长度、段落角色、页码和版式信息。生成时会在内存中读取正文和 XML。默认下载的 JSON 不含正文、原始 XML、图片或批注，常用字体和内置样式保留原名，其他名称在本次报告中改用编号，页面尺寸等参数仍会保留。
3. 如果要逐页比对，先勾选「JSON 含正文，供助手逐页核对」。由 Word 实际提供分页且采集完整时，将该 JSON 载入文书助手。段落和页面各自记录本范围内的正文，跨页段落按 Word 返回的页面范围划分。
4. 如需另存 PDF 或原始 XML，分别勾选对应选项。它们可能含全文、图像和文档属性，XML 还可能保留批注等内容。两个选项独立于 JSON 正文开关。采集结束后点相应下载链接，文件落盘位置取决于 Word 内置浏览器和本机策略。请打开 PDF 检查实际版面。
5. 采集中可取消。若采集期间文档 XML、页数、页码或逐页正文变化，程序将舍弃结果。编辑后请重新采集。清除结果或离开窗格会释放临时下载链接，已经下载的文件仍保留。

## 数据范围

- 「落款同页」表示识别到的单位与日期位于同一页。检查同时核对段落页码和该页文字，兼容单位、部门和日期共用一段的手动换行。跨页会显示页码范围。若该页只读到落款，仍需核对浮动图片等对象。未识别到完整落款、未取得页码或正文对不上时，不能据此判断同页。离开排版页后会清除本次结果和下载链接，已保存到本机的文件不受影响。
- 结构报告的 `signatures` 数组仅记录起止段号 `first`、`last`（均从 1 开始，含表格段落）、物理页号 `pages` 和 `state`。状态依次有同页 `together`、跨页 `split`、疑似单独成页 `isolated`、无法确认 `unverified`。数组为空表示未识别到配对的单位与日期。
- 基础采集要求 WordApi 1.3，读取 [Word 正文和段落](https://learn.microsoft.com/en-us/javascript/api/word/word.body?view=office-js)。分页使用 [WordApiDesktop 1.2 的 Range.pages 和 Page.getRange](https://learn.microsoft.com/en-us/javascript/api/requirement-sets/word/word-api-desktop-1-2-requirement-set?view=word-js-preview)。[物理页索引](https://learn.microsoft.com/en-us/javascript/api/word/word.page?view=word-js-preview) 从 1 起算，独立于印刷页码的起始设置。若缺少分页接口，报告会标注 `paragraphs-only`，`pageCount` 为 `null`，`pages` 为空，不能用来逐页核对。
- `letter-layout/v1` 的段落索引从 0 起算，页码从 1 起算。长度按 UTF-16 代码单元计。共享规则自动识别标题、署名等角色，疑似跨页或分离位置须人工检查。正文范围不涵盖页眉、页脚和浮动文本框。
- `metadata` 分开保留正文直接格式、段落标记、文字片段、样式继承关系、文档默认值和分节参数。XML 中的版式属性沿用原始单位，例如页边距以缇计，字号以半磅计。缺失属性不推算为关闭。XML 和 Word 段落数量不一致时，保留两套索引并显示提示。
- 单次处理上限为 12,000 段、1,500 页和 48 MiB XML。分页和段落范围按 64 个一批读取。PDF 选项要求桌面 Word 同时具备 [File 和 PdfFile 接口集](https://learn.microsoft.com/en-us/javascript/api/requirement-sets/common/office-add-in-requirement-sets) 及 [getFileAsync 方法](https://learn.microsoft.com/en-us/javascript/api/office/office.document?view=common-js-preview)。每次请求 256 KiB 分片，单份 PDF 最多 128 MiB 和 2,048 片，核对长度、顺序和文件头。取得文件后，无论成功、取消或中途出错都会请求 [关闭文件](https://learn.microsoft.com/en-us/javascript/api/office/office.file?view=common-js-preview)，未确认关闭时不提供下载。

## 托管测试

只在 GitHub 托管运行器上执行 `node tests/layout/word-host.cjs chrome` 和 `node tests/layout/word-editor.cjs chrome`，使用仓库既有的 Playwright Core 和 Chrome。脚本从项目 DOCX 生成器取得合成样稿的真实 XML 部件，在离线浏览器中注入模拟 Office 接口，核对批次、样式、分页变化、分片出错后的关闭请求、取消和下载内容。真实 Word 的权限、字体渲染、分页、PDF 质量与下载行为仍需在目标客户端验证。
