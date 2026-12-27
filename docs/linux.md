# Linux 桌面测试版离线部署

目标为统信 UOS V20、银河麒麟 V10 的 Debian 系桌面环境。提供 amd64（x86_64）、arm64（aarch64）、龙芯旧世界（loongarch64）和新世界（loong64）四种 deb。请先在隔离机器上使用虚构稿件。目标系统的具体补丁级别、硬件、显卡、输入法及 WPS 实机复排均待验。Ubuntu 托管结果只对应运行记录中的架构、提交及安装包。

本包使用独立名称 `letter-assistant-preview`。它未进入正式升级通道，不含企业内置页眉图或个人字库。试用范围须符合随包许可。本次仅供非商业测试，单位经营使用、商业收费和重新分发需要另行授权。请勿导入涉密资料。

## 龙芯安装包的选择

请以系统原生 `dpkg --print-architecture` 为第一依据，同时核对加载器和 `getconf GNU_LIBC_VERSION`。两个世界都可能报告 `uname -m = loongarch64`。混装可能造成加载器找不到或符号版本不兼容。不要改包名、强制安装、开启外来架构、改链接或替换系统库。

| 系统包架构 | 运行条件 | 随包运行环境 |
| --- | --- | --- |
| `loongarch64` 旧世界 | glibc ≥ 2.28，`/lib64/ld.so.1` | [Loongnix 31.7.7](https://ftp.loongnix.cn/electron/LoongArch/v31.7.7/) |
| `loong64` 新世界 | glibc ≥ 2.38，`/lib64/ld-linux-loongarch-lp64d.so.1`，LSX | [darkyzhou 43.7.7](https://github.com/darkyzhou/electron-loong64/releases/tag/v43.7.7) |

旧世界采用龙芯社区发行的运行时，新世界采用社区移植的运行时。**旧世界运行时已超出 [Electron 上游支持周期](https://releases.electronjs.org/schedule)，只供隔离环境验证。** 不处理生产数据、敏感文件及来源不明的内容。新世界可用 `grep -iw lsx /proc/cpuinfo` 辅助核对，缺少支持的机器不运行该包。仅适用 Debian 系桌面，龙芯 MIPS 和 RPM 包不在本次范围。不能保证任何旧系统都能运行。

龙芯托管验证使用 QEMU 系统仿真。旧世界使用 Loongnix 20 的 4.19 内核、引导程序和用户空间，新世界使用 Loongnix 25 的 6.6 内核和用户空间，分别运行对应的包管理器和桌面程序。测试用固件、内核和引导程序不进入安装包。模拟器不配网卡，使用虚拟显示。只对所列模拟条件作结论。统信 UOS、银河麒麟、真实 CPU、真实输入法与 WPS 仍需实机验证。

## 准备介质

1. 在目标机用 `dpkg --print-architecture` 和 `uname -m` 核对架构配对。确保管理员允许普通用户使用用户命名空间。若被禁用，本版暂不能运行。请勿以 root 启动、添加特权助手、关闭沙盒或修改系统安全策略。
2. 从项目 GitHub Releases 测试版页取得本架构的 deb、SHA256SUMS.txt 和安装说明。仅下载一包请执行 `sha256sum letter-assistant-preview_*.deb`，核对校验表中相同文件名的完整摘要。以下第一条命令用于已下载四包及说明的目录。离线转移前后都在只含这一组文件的目录里执行下列检查。摘要应与独立取得的记录一致。随包校验表不能证明签名或发行人身份。
3. 按 `Depends` 从目标发行版同架构、同版本的可信离线软件源或安装介质预备依赖，包含其下级依赖。不要把 Ubuntu 测试机的系统库搬到目标机。若库版本不足，先停止安装并交管理员复核。本版不附带系统库仓库。

```sh
sha256sum -c SHA256SUMS.txt
dpkg-deb -f ./letter-assistant-preview_*.deb Package Version Architecture Depends
dpkg-deb -I ./letter-assistant-preview_*.deb
```

## 安装和自检

依赖就绪后，断开外网。管理员只执行安装步骤。普通用户在本机桌面会话运行预检。无需登录服务、下载安装字体或打开文稿。

```sh
sudo apt install ./letter-assistant-preview_*.deb
letter-assistant-preview --preflight
```

预检不弹窗，不改设置，不读文稿，不输出用户名、IP 或目录。它仅检查原生架构、临时用户命名空间能否建立，以及已安装的受信任主程序能否解析动态库。退出码 0 表示上述检查通过，1 表示缺项或无法核实，2 表示应改用普通用户。输入法和显示仅提供环境提示。

| 输出 | 排查办法 |
| --- | --- |
| `arch=unsupported` 或 `binary=invalid-install` | 复核 Debian 架构、处理器、安装包来源、系统安装记录及文件权限。 |
| `userns=blocked-or-unknown` | 请管理员确认 util-linux 的 unshare 是否可用、当前账户是否受限。不要绕开限制。 |
| `x11_bridge=unresolved` 或缺少 `libX11-xcb.so.1` | 通过相同发行版和架构的软件源配齐 `libx11-xcb1`。旧版 linux.1 的自检可能仅显示 `linkage=ok`，启动时仍需要这个动态加载库。 |
| `linkage=unresolved` | 核对 `missing` 行、包的 Depends 和 build.json 中的 GLIBC、GLIBCXX、CXXABI 要求。缺少库版本时可能没有具体库名。 |
| `package_version`、`os_hint`、`os_version_hint` | 分别标明已安装包版本、系统家族提示和系统版本提示。系统提示只从本机发行版标识中读取，不能证明兼容。 |
| `ime_hint`、`display_hint` | 只辨认 fcitx、ibus、X11 或 Wayland 的环境提示。unknown 不能判定没有输入法。需要用真实中文候选、标点和撤销另测。 |
| `software_render=--software-render` | 这是可选启动参数。若桌面显示异常，请保存退出后运行 `letter-assistant-preview --software-render`。下次正常启动即恢复默认。 |

从应用菜单打开“工作联系函助手（测试版）”，或执行 `letter-assistant-preview`。应用只加载随包编辑页，阻止外部请求、导航、弹窗和设备权限。请自行选用本地目录保存。挂载网络盘或会被同步的目录由所在系统管理。

## Deepin DDE 与 openKylin UKUI 桌面集成（候选）

通用 Linux 安装包保留原程序、排版引擎和用户数据目录，不新增 Qt、DTK 或 UKUI 依赖。桌面会话按有限的 XDG 桌面标签识别 DDE 或 UKUI；缺失/矛盾的标签返回通用 Linux。它只是提示，不是系统版本、运行资格或权限依据。

- 启动器与窗口共享相同应用标识，补充 StartupWMClass；Wayland 仍需实际桌面验证。
- DDE 与 UKUI 窗口外壳背景读取系统主题并随其变化；文稿页面、字库、打印和 Word/PDF/OFD 仍原样。
- 文件选择继续使用 Electron 系统对话框；Word、OFD 和 PDF 请使用新文件名。即使系统询问是否覆盖并选择了确认，程序也会保留已有文件，提示改名重试。下载先写入目标目录下的私有临时目录，完成后以硬链接生成最终文件。请使用允许创建目录和硬链接的本地文件系统。不强制 GTK、KDE、Portal 或 Qt 后端。实际 Portal FileChooser 版本须在目标会话核实：Electron 使用 Portal 时，低于 v4 不保证默认目录，后端也可忽略建议目录。
- 在原生菜单“帮助 → 桌面兼容性”查看桌面/会话/主题提示，不展示用户目录或系统配置原文。

这里不代表原生 Qt 界面，也未链接 [DTK Widget](https://github.com/linuxdeepin/dtkwidget)、[DTK Core](https://github.com/linuxdeepin/dtkcore) 或 [UKUI Qt 平台主题](https://github.com/ukui/qt5-ukui-platformtheme)。DTK Widget/Core 上游说明 LGPL-3.0-or-later，UKUI Qt 平台主题上游标注 LGPL-3.0，实际 openKylin 包版权文件具体区分 LGPL-3+、部分 GPL-3+ 及 GPL-2+ 源码；没有将这些库随包分发。未来若有特定的原生对话框需要，可独立评估系统原生版本、架构、ABI、许可证和署名，不能把其他发行版的 Qt 库复制到目标机。

需在真实 Deepin DDE 和 openKylin UKUI 各自会话中，逐项验证 X11/Wayland（系统提供者）、任务栏分组、深浅主题切换、中文输入法提交、菜单/选择取消、无意外覆盖、导出和沙盒阻止联网；无桌面或其他 Linux 应保持原默认。上述候选尚未完成目标桌面验收。

## 首稿验收

- 以虚构长函插入四张不同图片及图注，另存草稿，关闭后重开。核对图序、图注、落款和日期。旧稿若显示内置标识缺失，请另选有权使用的本机图片，或明确决定不显示。
- 在填写区下方选择“导出 PDF”或按 Ctrl+P。确认预览后另取新文件名，核对 A4 尺寸、页码、文字、落款及图片。先试取消，再试同名保存，旧文件应保持原样。程序通过同目录临时文件和硬链接提交，文件系统须支持硬链接。若不支持，请另选支持该功能的本地目录。PDF 不代替可编辑草稿。
- 专用表单纸型请保留 Word。导入原稿模式请用原编辑器打印。随包开放字体属于替代字体，未证明原版宋体及仿宋已安装。限制嵌入的字体可能引起字形与分页变化，请逐页核对。请用目标 WPS 另开 Word 核验。
- 选择党政公文排版，用同一份虚构公告导出 PDF 和开放字库 OFD 校样，分别用独立阅读器复核标题、页数、正文及末页署名。OFD 首批仅支持规定的文字和表格内容。四图测试使用联系函的 PDF 及 Word。导出不代表已签章或通过合规验收。

## 升级、回退和卸载

退出应用并确认保存完成。除另存草稿和台账备份外，可由使用人将完整的 `${XDG_CONFIG_HOME:-$HOME/.config}/letter-assistant-preview` 目录冷备份到受控介质。此目录可能包含原稿、图片、台账和导入字体。禁止上传、混入问题报告或跨账户共用。

升级前保留原版本安装介质及校验表。核对新包来源、架构和版本后，在新包目录重复安装及自检。用副本检查旧稿和四图，确认独立阅读器可以重开成品。失败时先保留升级后的目录与新稿副本，退出应用，移除测试包，再安装已核实的旧包。恢复旧版冷备份时使用空目录，勿覆盖唯一副本。旧版读取新版数据的兼容性需要另验。

```sh
sudo dpkg --remove letter-assistant-preview
```

卸载移除软件文件，保留用户目录和另存的文稿。需要清除资料时由资料持有人先核备份、留存要求及另外导出的文件，再按本单位规定处理。安装包没有替用户删除资料的维护脚本。

## 材料清单和证据

- `/usr/share/letter-assistant-preview/` 下的 build.json 记录版本、架构、提交、运行时、ABI 和编辑器及清单摘要。sbom.json 按 CycloneDX 1.5 列明直接组件、已知版本、输入摘要及 Debian 依赖。图标随应用分发，来源和原始提交见 sbom.json。
- `/usr/share/doc/letter-assistant-preview/copyright` 含应用许可、Electron、字体、解压、摘要与字体子集组件声明。Chromium 明细见 `/opt/letter-assistant-preview/LICENSES.chromium.html`。系统依赖以目标机实际安装版本和各包 copyright 为准。清单没有逐项展开 Chromium 内嵌依赖，也不代表签名、漏洞扫描或分发批准。
- 托管测试先联网准备系统库和测试工具。安装、启动、草稿写入、模拟升级（amd64 和 arm64）、重装、重开导出及卸载通过独立无外网网络命名空间执行。升级夹具只降低同一程序的包控制版本，不能证明历史版本迁移。保存路径由测试代选，原生对话框的人工操作待验。独立阅读器和 PDF 检查器在测试环境运行，不随包安装。仅以同提交同成品的实际运行回执判定通过。

## 离线文字联想（候选功能）

工程联系函等限定文种中的已提交文字可本地显示专业短词、短语和开放术语建议；Tab 只采纳明确的首选或所有候选共同拥有的后缀，无共同段则仅展示备选供点击。Esc 关闭，撤销按原编辑器事务处理。未采纳建议不写入正文、Word、PDF或台账；不读取其他字段、历史稿或系统输入法词库，不联网，不需要 AI 模型。现有 Linux 字体、OFD、印发通知和原生 PDF 路径不变。模型语义生成和各安装架构的验证另行处理。词库来源、许可与行为界限见 [专业短词联想](professional-word-candidates.md)及[开放术语](general-office-lexicon.md)。
