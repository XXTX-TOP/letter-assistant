<img align="left" width="72" height="72" src="packaging/brand.png" alt="工作联系函助手">

# 工作联系函助手

**源码公开 · 限非商业使用 · 允许插件二次开发**　[查看许可](LICENSE)

面向物业、工程和项目团队的离线文书工具。选一个模板，在左侧填写内容，右侧实时查看分页和落款，再导出可编辑的 Word 文档。

**[下载最新稳定版](https://github.com/XXTX-TOP/letter-assistant/releases/latest)**　·　[使用手册](GUIDE.md)　·　[模板目录](TEMPLATES.md)　·　[修改已有 Word](WORD-IMPORT.md)　·　[反馈问题](https://github.com/XXTX-TOP/letter-assistant/issues)

## Mac App Store 开发版

[签名工程说明](docs/mac-store/README.md) · [使用与支持](docs/mac-store/support.md) · [隐私政策](docs/mac-store/privacy.md)

商店版使用独立沙盒，尚未提交审核。下方下载安装包属于独立发行版。两个版本的数据分开存放，切换前请备份草稿与发文台账。

## 安装

**初次使用建议先选一个版本。** Mac 用户在“关于本机”查看芯片，Windows 用户在“设置 → 系统 → 系统信息”查看系统类型。下表列出 1.6.11 对应的文件。请先在[发布页](https://github.com/XXTX-TOP/letter-assistant/releases)确认版本。若尚未列出，请使用上方的最新稳定版入口。

| 设备 | 安装包 | 适用场景 |
| --- | --- | --- |
| Mac，Apple 芯片 | [Apple Silicon · arm64](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-macOS-arm64-Setup.pkg) | M 系列，macOS 11 及以上 |
| Mac，Intel 芯片 | [Intel · x86_64](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-macOS-x86_64-Setup.pkg) | macOS 11 及以上 |
| Windows 10 / 11 | [原生版 · x64](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Native-Windows-x64-Setup.exe)　[ARM64](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Native-Windows-arm64-Setup.exe)　[x86](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Native-Windows-x86-Setup.exe) | 无需浏览器，可同网合写文字和表格。常见的 64 位 Intel 和 AMD 电脑选 x64 |
| Windows 完整编辑器 | [Windows 10 / 11](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Win10-11-Setup.exe)　[Windows 11 ARM64](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Win10-11-ARM64.msi) | 浏览器运行，可修改 DOCX、附照片和管理发文台账，无同网协作 |
| Windows 7 / 8 / 8.1 | [旧系统兼容包](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Win7-8-Setup.exe) | 需要兼容浏览器，尚未在旧系统实机验证 |
| 免安装 | [完整离线编辑器](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Offline.html)　[直接打开考核单](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Assessment.html)　[直接打开整改日报](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Daily.html) | 先保存到本机，再用兼容浏览器打开 |

模板填写和 Word 导出可离线完成，无需安装 Office、WPS、Python 或 Node.js。Mac 应用使用系统 WebKit。Windows 原生版无需浏览器，完整编辑器使用本机兼容的 Edge、Chrome 或 Firefox。

安装前可对照 [SHA256SUMS.txt](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/SHA256SUMS.txt) 核对文件。Mac 应用使用临时签名，安装包尚未做 Developer ID 签名和公证。Windows 安装包尚未做 Authenticode 签名。请从本仓库的 [Releases](https://github.com/XXTX-TOP/letter-assistant/releases) 下载，遵循所在单位的安装要求。

本分支的 Mac、Windows 安装包和离线 HTML 均不附带字库。预览优先使用本机字体。新稿导出 Word 默认只写字体名称。需要嵌字时，可在完整编辑器导入获授权的文件，再点“Word 大小”选择完整或精简嵌字。请在收件设备上核对换行与页码。

Mac 首次安装请使用对应芯片的 `Setup.pkg`。旧版更新器可能要求新版内含字库。若出现安装包校验失败，请先保存草稿，退出应用，用同一来源、同一架构的新版 `Setup.pkg` 覆盖安装。

本版共 18 个文件，另提供 [Word 与 WPS 工具包](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-LayoutLab.zip)、[离线脚本工具包](https://github.com/XXTX-TOP/letter-assistant/releases/download/v1.6.11/LetterAssistant-1.6.11-Dot.zip)和[完整清单说明](ENGINEERING.md)。

## 在 Word 内直接填写

Mac 正式版在“帮助”菜单中提供“安装或更新 Word 文书助手…”。首次安装或更新功能区后，先保存文件，完全退出 Word 再打开。使用加载项需要联网载入工具和微软组件，文稿在本机处理。[安装与操作说明](office/word/README.md)包括 Windows 部署、启用权限和使用限制。

- 打开已有文稿，点 **文书助手 → 填写**。窗格显示当前文种和可改位置。识别时不会写入原稿，开始填写后直接同步到当前文档，保留原稿请先另存副本。
- 新建时可以用空白稿或新窗口。修改正文后按模板处理段落和缩进，日报可按总体、加急、已售、未售和单位工种计算。Word 窗格与[完整编辑器](GUIDE.md)共用模板和文档处理代码。
- 点 **选区参数** 查看所选文字的字体、行距、缩进和原始 XML。在支持物理分页的 Word 里还能看到实际所在页。

## 发送前检查

在 Word 选择 **文书助手 → 排版检查 → 发送前检查**。等窗格同步完成后点“检查当前 Word”。Mac 和完整编辑器可从“我的模板”进入，也可在编辑原稿时复查刚改过的副本。断网时可解压上面的 Word 与 WPS 工具包，双击 `Word-Check.html`，用现代浏览器选择普通 DOCX。

- 查看批注、修订、隐藏声明、外部链接和嵌入对象，核对每节页边距、页码域、段落样式来源和字体、图片占用的空间。
- 要复核改稿，先检查修改稿，再选 **与原稿对比 → 选择原稿 DOCX**。可定位正文、附图顺序、尺寸和图注变化。数量相同的图片也能比对。浮动图、复杂图形、签章和实际分页仍需在目标软件核对。
- 检查只读取本次副本。保存的统计没有正文或文件名。修改后请再检查，是否签发、送达、验收或销项均由经办人据实确认。[操作范围及限制](GUIDE.md#发送前检查和原稿对比)

## 第一次使用

![工程维改工作报告示例。左侧录入各批次数据，右侧实时显示汇总和分项进度。](docs/maintenance-editor.png)

*Mac 深色模式中的编辑与预览区。图中项目及数字为演示数据。*

1. **选模板。** 从工作联系函、会议通知、纪要、约谈记录表、考核单、请示、公告、合同、工程表单或日报开始。新建后先核对项目、称呼与落款单位。
2. **填内容。** 预览会随输入更新。写函时可单独修改文号的年月和流水号，选择正文文字可加粗、标红或加下划线。
3. **存草稿，再导出。** 保存 JSON 草稿便于继续填写，导出 DOCX 便于交给同事修改。Mac 与 Windows 原生版可直接导出 PDF，完整离线编辑器可通过打印另存 PDF。
4. **核对成品。** 用目标 Word 或 WPS 查看页码、图片、签字位置和落款。实际发出后再登记发送对象、时间与凭据。

## 把常用文书存成自己的模板

- **已有 Word 原件**　点“导入 Word → 制作模板 → 识别填写项”，或直接在预览中选择会变化的文字。确认位置后存入“我的模板”或导出 `.dotx`。例如，同一编号出现三次，可以只让存根和回执联动，保留举例中的第三处。
- **已有内置文稿**　打开“我的模板 → 将当前文书存为模板”。可保留版式、工种、表格行数等，开新稿时重新录入当天数据。可导出 `.模板.json` 在不同项目、电脑和离线工具包间转用。固定文字或单位信息按需保留。
- **收到多份模板**　Mac 或完整编辑器打开“我的模板 → 批量存入模板”。选择 `.dotx` 和 `.模板.json`，核对后一次存入。同名文件会提示，已有模板保留。
- **版本选择**　Mac 用“文件 → 我的模板”或 ⌘T，完整编辑器可点底部“我的模板”。Windows 原生版用“文件 → 另存当前文种为模板”保存内置文种的模板文件，处理原版 Word 请用完整编辑器。详见[操作手册](GUIDE.md#我的模板)与[离线调用](skills/work-contact-letter/SKILL.md#共用模板)。

## 常用工作

| 想完成的事 | 从这里开始 |
| --- | --- |
| 写函、发通知、出整改通知书 | [模板填写指南](TEMPLATES.md)提供事由、正文、签收与复查的填法。发文台账可按项目、日期和状态筛选。 |
| 填写员工考核 | [考核单和警告通知书](TEMPLATES.md#员工考核)只填一次，自动排成存根和回执。警告等级和次数默认留空，签名与审批留给本人。 |
| 约谈服务单位 | [约谈记录表](TEMPLATES.md#约谈记录表)提供保安、电梯和垃圾清运三种提纲。逐项填写事实、对方说明、整改要求、责任人和时限，末页留双方签字区。 |
| 汇总今日整改 | [户内整改日报](TEMPLATES.md#户内整改日报)按整体、已售、未售和加急分别计算销项率，另算加急户的整户销户率。可[粘贴问题台账](TEMPLATES.md#从问题台账汇总)核对到户，按施工单位和工种生成明细与小计。 |
| 修改原有文档 | [导入 Word](WORD-IMPORT.md)打开普通 DOCX，在预览中选中文字，点击“只改选中内容”并另存副本。旧版 DOC、WPS 格式或加密文档请先转换。 |
| 归档、查找和复用 | [使用手册](GUIDE.md)说明草稿恢复、发文登记、成品备份和常用快捷键。 |

导入已有 DOCX、附照片和发文台账适用于 Mac 与完整离线编辑器。Windows 原生版通过“文件 → 发文台账”筛选本机成品、校验所选文件或定位归档目录。

## 同网协作与备份

- **一起改稿。** Mac 应用和 Windows 10/11 原生版可在同一局域网合写兼容的文字和表格。各自另存草稿后，一方点“共享当前文稿”，另一方点“查找同网邀请”自动发现房间。双方核对设备与数字后，文稿加密传输。参与者可以保存副本。带图合写仅限 Mac 之间，浏览器版不加入房间。
- **处理分歧。** 同一处改动出现冲突时，保留双方副本，逐项选择。断线后先另存本机稿，原共享仍在时会尝试自动重连。确认同步后再导出。详见[同网协作](GUIDE.md#同网协作)。
- **备份台账。** Mac 和浏览器完整编辑器可保存加密的 `.letterpack`。Mac 还可主动选择本人使用的文件夹，含 iCloud Drive，连接后自动同步全部留档。未留档草稿需另存，开启同步不会自动向同事分享。Windows 原生版请备份 `Records` 目录。详见[备份与换机](GUIDE.md#备份与换机)。

## 数据与更新

- 日常填写、预览和导出在本机完成。不同版本与浏览器的暂存区相互独立。换设备、清理浏览器数据或卸载前，请分别备份草稿、附件和成品。
- Mac 从 1.6.9 起通过系统 HTTPS 获取公开更新，无需 GitHub CLI。若仍使用 1.6.8，首次应用内升级需要已登录的 `gh`，也可从[最新稳定版](https://github.com/XXTX-TOP/letter-assistant/releases/latest)手动下载对应芯片的安装包。升级后请重开应用核对版本。
- 提交 [Issue](https://github.com/XXTX-TOP/letter-assistant/issues/new) 时请写明系统、芯片、软件版本、复现步骤和预期效果。公开示例请用虚构项目和数据，移除姓名、房号、签字、联系方式和现场照片。

## 开发与授权

[从源码构建](ENGINEERING.md)　·　[性能与版式记录](PERFORMANCE.md)　·　[托管测试](https://github.com/XXTX-TOP/letter-assistant/actions)　·　[版本历史](https://github.com/XXTX-TOP/letter-assistant/releases)

本项目采用[非商业使用与插件开发许可](LICENSE)。商业使用不在本许可范围内。

| 可以做什么 | 适用条件 |
| --- | --- |
| 学习源码、修改程序、开发插件 | 可在非商业场景下使用、测试和二次开发。插件独立编写的部分无需因本许可而公开源码。 |
| 免费分享插件 | 插件包含项目代码时，请保留署名与版权说明，附上许可全文并说明修改。分享完整软件请使用官方发布链接。 |
| 收费插件、付费部署、商业集成、企业经营性办公 | 本许可不允许。免费向终端用户提供软件也不自动构成非商业使用。 |

仓库中用于测试和独立 Dot 工具包的两款字体按 [SIL Open Font License 1.1](fonts/Font-notice.txt) 分发。[文档解压组件](src/vendor/README.md)、其他第三方代码、企业标识、图片和模板素材按各自许可或授权使用。用户独立创作的文稿权利归属不因使用本软件而改变。

作者　熊世洁　·　[联系作者](mailto:xxtxtop@gmail.com)
