<img align="left" width="78" height="78" src="packaging/brand.png" alt="飞燕与朝阳">

# 工作联系函助手

作者：熊世洁　邮箱：xxtxtop@gmail.com

可直接打开已有 Word，在左侧修改正文、表格和落款，右侧实时预览。也可以填写表单生成带图问题建议表、内置中文字库和动态页码的 A4 工作联系函。

[下载安装包](https://github.com/XXTX-TOP/letter-assistant/releases/latest) · [Windows 安装测试](https://github.com/XXTX-TOP/letter-assistant/actions/workflows/windows.yml)

## 安装

| 电脑 | 下载文件 | 运行环境 |
| --- | --- | --- |
| Mac M1、M2、M3、M4、M5 | `LetterAssistant-1.2.0-macOS-arm64.pkg` | macOS 11 起，安装后从“应用程序”打开，使用系统 WebKit |
| Windows 10 / 11 | `LetterAssistant-1.2.0-Win10-11-Setup.exe` | 优先使用本机 Edge 或 Chrome 的应用窗口，也可使用 Firefox |
| Windows 7 / 8 / 8.1 | `LetterAssistant-1.2.0-Win7-8-Setup.exe` | 兼容目标为 32 / 64 位系统和 [Firefox 115 ESR](https://support.mozilla.org/en-US/kb/firefox-users-windows-7-8-and-81-moving-extended-support)，请先装好浏览器 |

Windows 安装到当前用户的程序目录，建立桌面和开始菜单入口。两个 Windows 包共用安装位置，选其一即可。浏览器不随安装程序分发。Windows 7、8、8.1 尚未做对应版本的实机测试。两个 Windows 安装包未做 Authenticode 签名，Mac 应用使用本机临时签名，安装包没有 Developer ID 签名或 Apple 公证。系统可能提示未知发布者或阻止安装。请从本仓库核对 SHA-256，受管理电脑遵守单位安装规定。也可在允许的浏览器里打开同版 LetterAssistant.html。

## 1.2.0 打开已有 Word

点 **导入 Word**，或将一份或多份 `.docx` 拖入窗口。默认编辑原稿，点击预览中的文字可定位到输入框。点 **另存 Word** 生成修订副本，原有表格、照片、编号、字体、页眉页脚留在文档中。原稿编辑保存在内存中，离开前请另存。**返回草稿** 可回到此前填写的内容。

- **格式检查与样式** 可查看提示、提取样稿常用正文样式、保存一组本机参数、单独处理标点或按需统一正文。支持多份 Word 的只读检查。
- **套用函件模板** 会把识别到的旧函重新排成助手的固定格式，图片位置和分页可能变化。普通纯文字 Word、UTF-8 文本和简单 Markdown 也可以提取到表单。
- 原稿使用连续预览，模板使用 A4 分页。请用目标 Word 或 WPS 确认实际页数。旧版 `.doc`、`.wps` 和加密文件请先另存为常规 `.docx`。

[完整使用说明、支持边界与设计参考](WORD-IMPORT.md) · [导入与性能复核](PERFORMANCE.md)

## 写一封函

1. 填主题、收文单位和正文。选用收发文双行表头或仅发文单行表头。新建时发文日期取电脑当天，打开旧稿保留原日期，点“今天”即可更新。落款默认同步。编号年、月可分别直接输入，留空的部分跟随发文日期，点“恢复跟随”清除两项覆盖。流水号单独填写，留空时保留手写位置。紧急程度默认普通。
2. 正文按回车分段，可添加标题、分项、结语、附件名称、图纸点位及问题建议表。照片支持 PNG 和 JPG，每组最多两张。附件清单只列名称，附件文件需另附。
3. 在“发文部门、经办人、落款与字体”里可以更改单位、落款日期和字体嵌入选项。签发、签收保留空白。公司、分公司和日期组成同一个居中落款块，放在正文右下方。
4. 预览可缩放和跟随输入。导出后在 Word 或 WPS 里核对实际换行、分页与签发信息。应用参考了五份函件，用统一的字号和行距消除原件差异。原有 Logo 仅用于公文，飞燕图标仅用于软件。
5. 自动暂存一份当前草稿，图片过大或浏览器限制可能导致暂存失败。请在换机、卸载或清理浏览器前点“保存草稿”，把包含图片的 `.草稿.json` 文件复制到另一台电脑，点“打开草稿”。草稿为明文，请妥善保管。

## 页脚

默认与 11 月原件对齐。中文为 9 磅宋体，数字为 9 磅 Calibri，页脚距底端设置为 25.5 磅，沿用原有浮动页码框。页码与总页数均为动态域。可在“发文部门、经办人、落款、页脚与字体”切换 8 月高位页脚或 4、6 月灰色加粗页脚。预览不显示 Word 的编辑标记。

## 字体与数据

- 正文、称谓、落款和日期内置项目提供的仿宋_GB2312 原文件。标题与表头指定宋体 SimSun。Mac 自动查找本机 Word 的宋体，其他电脑可在“落款与字体”里选择本机可嵌入的 simsun.ttc。本机缺少原字库时附带备用字库 Letter Song，由 [Noto Serif SC](https://github.com/google/fonts/tree/main/ofl/notoserifsc) 取 400 字重并重命名。仿宋_GB2312 缺少的生僻汉字由宋体补足。许可信息见 fonts 目录。内部使用的字体文件不代表获得公开再分发授权。
- 默认在 Word 内嵌两套完整字库，不改电脑的系统字体。文件会变大，体积随字体版本和压缩方式变化。需要小文件可关闭字体嵌入，此时 Word 使用本机仿宋_GB2312、宋体。部分阅读器可能替换字体。
- 编辑器离线运行，文稿和图片不上传。仓库包含定制程序和版式所需的公司标识与默认单位。请勿提交客户原件、个人草稿、现场照片或发文材料。

## 构建和测试

- 构建后执行 `node tests/import.cjs dist/LetterAssistant.html msedge`。需已有 Playwright Core 和 Edge，Linux 使用 chrome。测试生成临时样稿，覆盖压缩包回读、合并表格、图片、样稿样式、批量检查与原稿保护。

- `python3 build.py` 生成 dist/LetterAssistant.html，单文件包含应用、字体和图标，无需网络。
- `sh packaging/windows.sh` 用 Unicode NSIS 3 编译两种 Windows 安装包。
- `bash packaging/macos.sh` 在有 Xcode 命令行工具的 Mac 上编译 arm64 应用并生成 PKG。Mac 版本用 python3 build.py --macos 构建专用页面，安装包内分开存放字体，不能单独复制这个专用页面。
- `python3 tests/check.py 示例.docx` 检查默认导出的关系、六列表头、落款、页码和两套内嵌字库。Windows 工作流在 Windows Server 2022 验证发行附件，浏览器测试使用 Edge。

## 对话里起草工作联系函

「项目 Office 工作助手」1.2.0 起可用本仓库的 `src/engine.cjs` 直接生成可编辑 Word 和桌面版草稿。引擎和软件共用 `src/letter.js`、`src/docx.js`、原页脚、标识及字库。桌面版依赖不变。只有插件端需要 Node.js 20 以上、Python 3 和 OfficeCLI，无需浏览器或 npm 安装。保留本仓库在 `~/Documents/letter-assistant` 或设置 `PROJECT_OFFICE_LETTER_HOME` 指向可信仓库根目录。

前往插件技能目录，用 `python3 scripts/letter.py --data 内容.json --out 新函.docx`，也可以在对话中直接说“起草一份工作联系函”。调用方要明确主送、主题和正文，未给流水号时留空。重开草稿可在桌面编辑器的“打开草稿”中选择同名的 `.草稿.json` 文件。草稿和图像数据均留在本机。输出内容和签认状态应分别核实。

执行 `node tests/letter.cjs` 可复核日期、编号、输入校验和草稿往返。

## 给小熊的云端包

桌面 1.2.0 的原稿编辑在本机执行。小熊云端生成工具保持 1.1.3，本次无需重装。

`python3 build_cloud.py` 生成私用 `dist/LetterAssistant-1.1.3-Dot.zip`。按白名单打包公司标识、原版页脚、项目仿宋、备用宋体和两套执行入口，无需连接个人电脑。仅供授权的个人账号使用，勿公开分发。上传资料后由所在平台处理，未附的本机材料不会自动传入。

- 有个人插件导入权限时可尝试在 ChatGPT 网页插件页添加 ZIP，安装可用性以实际账号为准。也可把 ZIP 作为附件交给能在云端解压并运行脚本的助手，按包内 `skills/work-contact-letter/SKILL.md` 生成 Word 与草稿。
- Node 版支持照片和问题建议表。仅有 Python 3.9 以上时，备用版用标准库处理普通双行表头文字函件、附件清单、发文与落款日期、紧急程度和独立文号。云端按北京时间取当天日期，正文使用内置仿宋，标题和表格嵌入备用字库。
- `python3 tests/cloud.py dist/*-Dot.zip` 在独立目录解包并检查两条路径的样本输出，逐项比对 Word 内部结构。此测试不等于某个云端账号已安装。

## 1.1.3 版式与性能复检

在“原稿版式、发文部门、经办人、落款与字体”里选择 4、6 月、8 月或 11 月的原稿页面。旧稿和新建默认沿用通用版。手动切换表头、页脚时回到通用参数。原稿模式锁定页面、页边距、表头行数、六列宽度与页脚距离，较长的纯中文主题可按词组换行。编号、紧急程度与发文时间使用制表位定位。软件图标不会写入函件。

点“检查排版”可以查看版心宽度和页边距，导出时自动复查。未加载可嵌入的宋体时，桌面版会在首次使用备用字库前确认。大图超过浏览器暂存配额后，旧缓存可能仍在，请手动保存完整 JSON 草稿。

参阅[性能与版式核验记录](PERFORMANCE.md)和[自动回归](https://github.com/XXTX-TOP/letter-assistant/actions/workflows/regression.yml)。仅开发测试需要 playwright-core、浏览器或渲染工具。用 sharp 和 macOS iconutil 运行 `node packaging/icons.cjs` 可从矢量源重建飞燕图标。
