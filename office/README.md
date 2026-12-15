# Word 文书助手与 WPS 排版实验室

这个工具包供要从办公软件读取当前文档排版的用户和开发人员使用。日常起草、模拟预览和 Word 导出均可离线使用，Mac 桌面版也可直接在“精准校验”中选择本机 Word、WPS 或已有 PDF，不要求加载项。

## 断网检查与原稿对比

从发行包解压后，直接用现代浏览器打开根目录的 `Word-Check.html`。该页面不需要加载项、脚本运行环境或联网。选择普通 DOCX 后可核对隐私标记、文件体积、分节和段落声明。需要核对旧稿时，先选修改稿，再展开“与原稿对比”选择原稿。位置、图片及画面请在最终使用的 Word 或 WPS 中再核实。

## 核对一份文件

1. 先保留草稿并导出对应 Word。请在办公软件中打开这份副本，等重新分页完成。
2. 在对应加载项勾选“含正文”，启动采集并保存 JSON。Word 任务窗格和 WPS 本地加载项各有一份部署说明，见 [Word](word/README.md) 和 [WPS](wps/README.md)。
3. 保持助手内的草稿不变，在预览下方点“精准校验”，再点“导入校验报告”。没有物理页数据、内容不完整或只保留了统计数据时，助手会提示重新采集。来自外部的 JSON 只能证明这份报告和当前预览是否相符。
4. 正式发出前，请在实际使用的办公软件中检查图片、印章、落款及表格。JSON、PDF 和 XML 可含正文或个人信息，不要提交至公开仓库。

## 部署范围

- Word 桌面加载项使用 [微软应用专用接口](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/requesting-permissions-for-api-use-in-content-and-task-pane-add-ins)，微软要求声明读写文档权限。“排版”“选区参数”和字体报告只读。Word 中的“填写”“选区”、载入模板、重算和样式按钮会直接改稿，请先另存副本。请先确认任务窗格的托管者可信。
- Word 清单默认指向 `https://xxtx-top.github.io/letter-assistant/word/taskpane.html`。加载项需访问该 HTTPS 目录和微软 Office.js。自行托管时运行 `python3 office/package.py --origin https://example.org/word`，把示例地址改为实际路径，整套替换页面、静态资源和清单。单独修改入口地址会使功能区仍指向旧版本。
- WPS 使用本地目录，由支持离线加载项的 WPS 客户端生成入口页。启用后采集不联网，不改现有文稿。首次部署或更新可能需要访问单位的 WPS 加载项发布站点。可用能力以任务窗格检测结果为准。
- 两个加载项按同一份 `print-rules.json` 分类和导出 `letter-layout/v1`。字符、坐标和页号均有独立的缺测状态。仅有段落数据时，不推算物理页。
- 发行包仅含两套加载项及规则和说明。合成文书、浏览器测试、PDF 分析和 SQLite 工具均在源代码仓库的 [tests/layout](https://github.com/XXTX-TOP/letter-assistant/tree/main/tests/layout)。
