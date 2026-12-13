<img align="left" width="78" height="78" src="packaging/brand.png" alt="三把金钥匙与折角公文纸">

# 工作联系函助手

作者：熊世洁　邮箱：xxtxtop@gmail.com

左边填写内容，右边实时排成 A4 工作联系函。支持带图问题建议表、可编辑 Word、离线草稿和内置中文字库。

[下载安装包](https://github.com/XXTX-TOP/letter-assistant/releases/latest) · [Windows 安装测试](https://github.com/XXTX-TOP/letter-assistant/actions/workflows/windows.yml)

## 安装

| 电脑 | 下载文件 | 运行环境 |
| --- | --- | --- |
| Mac M1、M2、M3、M4 | `LetterAssistant-1.0.2-macOS-arm64.pkg` | macOS 11 起，安装后从“应用程序”打开，使用系统 WebKit |
| Windows 10 / 11 | `LetterAssistant-1.0.2-Win10-11-Setup.exe` | 优先使用本机 Edge 或 Chrome 的应用窗口，也可使用 Firefox |
| Windows 7 / 8 / 8.1 | `LetterAssistant-1.0.2-Win7-8-Setup.exe` | 兼容目标为 32 / 64 位系统和 [Firefox 115 ESR](https://support.mozilla.org/en-US/kb/firefox-users-windows-7-8-and-81-moving-extended-support)，请先装好浏览器 |

Windows 安装到当前用户的程序目录，建立桌面和开始菜单入口。两个 Windows 包共用安装位置，选其一即可。浏览器不随安装程序分发。Windows 7、8、8.1 尚未做对应版本的实机测试。两个 Windows 安装包未做 Authenticode 签名，Mac 应用使用本机临时签名，安装包没有 Developer ID 签名或 Apple 公证。系统可能提示未知发布者或阻止安装。请从本仓库核对 SHA-256，受管理电脑遵守单位安装规定。也可在允许的浏览器里打开同版 LetterAssistant.html。

## 写一封函

1. 填主题、收文单位和正文。选用收发文双行表头或仅发文单行表头。日期默认为电脑当天，紧急程度默认普通。编号年份和月份跟随发文日期，流水号手填，留空时保留手写位置。
2. 正文按回车分段，可添加标题、分项、结语、附件名称、图纸点位及问题建议表。照片支持 PNG 和 JPG，每组最多两张。附件清单只列名称，附件文件需另附。
3. 在“发文部门、经办人、落款与字体”里可以更改单位、落款日期和字体嵌入选项。签发、签收保留空白。公司、分公司和日期组成同一个居中落款块，放在正文右下方。
4. 预览可缩放和跟随输入。导出后在 Word 或 WPS 里核对实际换行、分页与签发信息。应用参考了五份函件，用统一的字号和行距消除原件差异。原有 Logo 仅用于公文，新金钥匙图标用于软件。
5. 自动暂存一份当前草稿，图片过大或浏览器限制可能导致暂存失败。请在换机、卸载或清理浏览器前点“保存草稿”，把包含图片的 `.草稿.json` 文件复制到另一台电脑，点“打开草稿”。草稿为明文，请妥善保管。

## 页脚

默认与 11 月原件对齐。中文为 9 磅宋体，数字为 9 磅 Calibri，页脚距底端设置为 25.5 磅，沿用原有浮动页码框。页码与总页数均为动态域。可在“发文部门、经办人、落款、页脚与字体”切换 8 月高位页脚或 4、6 月灰色加粗页脚。预览不显示 Word 的编辑标记。

## 字体与数据

- 正文、称谓、落款和日期内置项目提供的仿宋_GB2312 原文件。标题与表头指定宋体 SimSun。Mac 自动查找本机 Word 的宋体，其他电脑可在“落款与字体”里选择本机可嵌入的 simsun.ttc。本机缺少原字库时附带备用字库 Letter Song，由 [Noto Serif SC](https://github.com/google/fonts/tree/main/ofl/notoserifsc) 取 400 字重并重命名。仿宋_GB2312 缺少的生僻汉字由宋体补足。许可信息见 fonts 目录。内部使用的字体文件不代表获得公开再分发授权。
- 默认在 Word 内嵌两套完整字库，不改电脑的系统字体。文件会变大，体积随字体版本和压缩方式变化。需要小文件可关闭字体嵌入，此时 Word 使用本机仿宋_GB2312、宋体。部分阅读器可能替换字体。
- 编辑器离线运行，文稿和图片不上传。仓库包含定制程序和版式所需的公司标识与默认单位。请勿提交客户原件、个人草稿、现场照片或发文材料。

## 构建和测试

- `python3 build.py` 生成 dist/LetterAssistant.html，单文件包含应用、字体和图标，无需网络。
- `sh packaging/windows.sh` 用 Unicode NSIS 3 编译两种 Windows 安装包。
- `bash packaging/macos.sh` 在有 Xcode 命令行工具的 Mac 上编译 arm64 应用并生成 PKG。
- `python3 tests/check.py 示例.docx` 检查默认导出的关系、六列表头、落款、页码和两套内嵌字库。Windows 工作流在 Windows Server 2022 验证发行附件，浏览器测试使用 Edge。
