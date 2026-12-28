# 开发与验收

## 版本与证据

本页按 [1.6.18 源码版本](.codex-plugin/plugin.json)说明构建与验证范围。下载以[实际发布记录](https://github.com/XXTX-TOP/letter-assistant/releases)为准，验收请核对对应提交的[托管运行记录](https://github.com/XXTX-TOP/letter-assistant/actions)。下列历史结果只对应各自的版本。

- 1.6.16 的预览改动来自 [623a1ab](https://github.com/XXTX-TOP/letter-assistant/commit/623a1ab0ce8c73ed80dac918b0354dddba460cf3)。[托管 Mac 三轮对照](https://github.com/XXTX-TOP/letter-assistant/actions/runs/50952532965)中，百页合成联系函第 2 页和第 80 页插字后，收到输入至预览帧回调的 P95 中位数分别从 39、32 毫秒降至 23、22 毫秒。24 组中 15 组降低、3 组持平、6 组升高。短文组词确认及带图长文仍需跟踪。该记录仅适用于开发样本，正式发布另核同一提交的托管结果。
- Mac 预览优化分支 [ffac8f8](https://github.com/XXTX-TOP/letter-assistant/commit/ffac8f85559988b83a5911bf19da8e87281468b5) 与 v1.6.14 的[输入与分页对照](https://github.com/XXTX-TOP/letter-assistant/actions/runs/50637099486)和[启动分段记录](https://github.com/XXTX-TOP/letter-assistant/actions/runs/50636847685)使用 GitHub 托管的 Apple Silicon 环境。计时终点为预览更新后的下一帧回调，设备实际显示时间需另测。详见[测试口径](docs/mac-preview-performance.md)。正式版的托管记录按发布提交号单独核对。

- [正式版 1.6.5](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.5) 来自 [5345df5](https://github.com/XXTX-TOP/letter-assistant/commit/5345df53e7b038345da5986b7e1c2996b8cd2ac5)。核验记录见[回归与版式](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49257312697)、[Mac 和 Windows ARM](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49257532472)、[Windows 完整编辑器](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49257532530)和[云端工具包](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49257532445)。

- [正式版 1.6.4](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.4) 的应用代码来自 [cab8382](https://github.com/XXTX-TOP/letter-assistant/commit/cab83820914d0561a4e03ed21a8f46feca343adb)，后续校验补充了第 21 个侧栏入口和 27 条约谈事项的跨页编辑。约谈测试使用合成记录，覆盖单页空白、跨页明细、手签区、导入回填和发文台账。测试记录见 [Mac 与 Windows ARM](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49206230722)、[Windows 原生版](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49202886034)、[排版与性能](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49206666555)。

- [正式版 1.6.3](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.3) 的应用代码来自 [7214ba0](https://github.com/XXTX-TOP/letter-assistant/commit/7214ba0b3ce1130898eff96545c68f75da75fa27)。修复 Mac 底部留白。工程维改报告的署名栏和预览状态栏应都贴近窗口底边，检查应同时覆盖 810 像素及以下和 811 像素及以上。测试记录见 [Mac 与 Windows ARM](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49200230679)、[Windows 原生版](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49200234816)、[文档与性能](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49200239199)。
- [正式版 1.6.2](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.2) 的应用代码来自 [08a003d](https://github.com/XXTX-TOP/letter-assistant/commit/08a003dbb2f5b60ff41f7603ac271ecd8b43b043)。发版前修正了 Windows 附件筛选规则，在插件包加入非商业许可并更新说明文档。两个 Mac 架构分别核验签名清单和安装包。
- 托管验证记录包括 [Mac 与 Windows ARM](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49198242895)、[三种 Windows 原生架构](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49198248591)和[离线编辑与排版](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49198253124)。
- [开发快照 f9453f0](https://github.com/XXTX-TOP/letter-assistant/tree/f9453f075b4f140ae2177f625190f1b30bf7e03f) 包含同网协作、目录同步和新版存储。该快照曾使用 1.6.2 预览版本号，应用标识独立，上述功能未进入当时的 1.6.2 正式版。
- [性能与版式核验](PERFORMANCE.md)按提交写明测试环境、成功项和未运行项。使用 GitHub 托管运行器执行全量回归、离线长测、多架构安装及跨版本比较。不要在工作电脑上改跑整套任务。
- 发布仓库仅放合成样本。个人原件、带户号和照片的文稿、使用日志、私有字体、私钥和 Token 留在本机。真实问题先缩成一份最小合成样例。保留能暴露问题的段落、换行、合并区域和字符组合。

## 从源码构建

以下命令在仓库根目录执行。Mac 和 Windows 原生版通过 [build_peer.py](packaging/build_peer.py) 调用本地 Go 工具链构建同架构的 LetterPeer，最低版本见 [go.mod](collab/go.mod)。浏览器完整编辑器、旧系统启动器及独立 HTML 均不包含该组件。

| 目标 | 命令 | 输出或要求 |
| --- | --- | --- |
| 完整编辑器和独立日报 | `python3 build.py --daily` | `dist/LetterAssistant.html`、`dist/DailyReport.html`，使用 Python 3.11 或更新版本 |
| 直接打开考核单 | `python3 build.py --forms` | `dist/Assessment.html` 和 `dist/Warning.html`，分别从考核单和警告通知书进入 |
| macOS | `bash packaging/macos.sh arm64` | 在 Apple 芯片 Mac 的原生会话中使用 Xcode 命令行工具，生成 arm64 PKG |
| Windows 完整编辑器 | `bash packaging/windows.sh` | 使用 NSIS 的 `makensis`，生成两种安装包 |
| Windows ARM64 完整编辑器 | `packaging\windows-arm64.cmd` | 在 Windows 构建 ARM64 启动器和 MSI |
| Windows 原生程序 | `windows-native\build.cmd x64` | 在 Windows 使用 Visual Studio C++ 工具链，目标也可选 `arm64` 或 `x86`。安装包流程见 [win-native.yml](.github/workflows/win-native.yml) |
| 脚本调用包 | `python3 build_cloud.py` | 生成带模板和离线引擎的 ZIP，需要能运行脚本的环境 |

只使用仓库中列明的两套可分发字体。请勿将密钥、签名材料或业务数据提交到仓库。正式更新清单由发布者在本机签发。

## 发行清单与 Mac 更新

[发行白名单](packaging/release_assets.py)为 1.6.18 生成 16 个文件名，另加 `SHA256SUMS.txt`，共 17 件。包括 2 个带字体说明的 Mac Setup PKG、2 个基础 Mac PKG、1 个 LayoutLab ZIP、3 个 Windows 原生安装包、2 个 Windows 完整编辑器安装包、3 个独立 HTML、1 个 Dot ZIP、`LetterAssistant-Updates.json`、`LICENSE.txt` 和校验表。仅上传清单内的文件，勿将整个构建目录作为发行附件。

1. 发布 1 在受控设备用固定版本的[发布单程序](script/release_order.py)提交版本和完整提交号。GitHub 托管运行器负责预检、构建、回归、长测、组装和验签。本机只签署同一发布单和 Mac 更新清单。
2. 仅在[连续发布流程](docs/stable-release.md)的签发件与发布前核验全部通过后，程序才按发布 1 的身份快进主线并公开指定草稿。发布后托管任务回下载 17 件并复核现有渠道。任何异常先停下核对。
3. [Mac 更新器](packaging/Updates.swift)从 1.6.9 起优先通过系统 HTTPS 获取公开更新清单和对应架构的安装包，无需安装或登录 GitHub CLI。仅下载失败时尝试已有的 `gh`。清单签名、版本、文件长度或摘要校验失败会拒绝更新。仍运行 1.6.8 的用户首次应用内升级需要已登录的 `gh`，也可手动安装。正式版在正常退出时执行已验证的更新，重新打开后再核对版本。

## 从需求找源码

| 要处理的行为 | 先看哪些源文件 | 改动后核对 |
| --- | --- | --- |
| 模板名、入口、项目默认值 | [目录](src/catalog.js)、[项目模型](src/project.js)、[表单](src/forms.js) | 名称也是旧草稿的标识。更名前要验证旧标识仍能打开。核对新建、恢复、导出和空白表。 |
| 发函与固定页面 | [函件](src/letter.js)、[版式](src/layout.js)、[预览](src/preview.js) | 页眉、编号独立年月、最后两页、签字位和动态页码。 |
| 文字选区与颜色 | [样式范围](src/marks.js)、[预览选区](src/preview-selection.js) | UTF-16 偏移、增补字符、跨行选择、撤销、旧草稿。 |
| 员工考核 | [两联布局](src/assessment.js)、[表单导入](src/word-forms.js) | 一份输入两份输出，保留工号前导零。字号不随内容缩小。额外签字和两联差异禁止静默合并。 |
| 台账汇总 | [逐条归类](src/daily-ledger.js)、[复核写入](src/daily-ledger-ui.js) | 加急按条计数，销户核对全户问题。先预览确认，不保存粘贴原文。 |
| 日报、整改、合同 | [日报](src/daily.js)、[整改](src/rectification.js)、[合同](src/contract.js) | 未知与零分开，开项与销项互斥，加急数据不重复计数，金额核对舍入。 |
| 导出 Word | [通用 DOCX](src/docx.js)、[项目文种](src/project-docx.js)、[离线引擎](src/engine.cjs) | 解包后核对关系、部件、文本、页脚域及确切字体。相同输入在不同端解包后逐部件比较。 |
| 修改原稿 | [ZIP 读取](src/word-archive.js)、[原稿编辑](src/word-editor.js) | 另存后重开，核对只读部件、图片、原文件未改写及异常退出恢复。 |
| 本机台账 | [规则](src/register.js)、[存档](src/filing.js)、[列表](src/register-ui.js) | 保存与发出分离，撤回、重复号、逾期、复查、销项、复发、失败重试。 |
| Mac | [窗口](packaging/main.swift)、[原生工作区](packaging/MacWorkspace.swift)、[更新](packaging/Updates.swift) | 后续只验 Apple Silicon，1.6.18 及以前的双架构清单保留只读复核。预览版隔离、关闭时写入、签名、更新中断和回退。 |
| Windows | [表单桥接](windows-native/model.js)、[引擎](windows-native/Engine.hpp)、[分页](windows-native/Layout.hpp)、[PDF](windows-native/Pdf.hpp)、[存档](windows-native/Data.hpp) | x86、x64、ARM64。草稿保存再开、中文输入、分页、PDF 字形和解包后 Word 对齐。 |
| Office 技能 | [对话入口](skills/work-contact-letter/SKILL.md)、[云端打包](build_cloud.py) | Dot 与桌面共用版本及引擎。[托管检查](tests/cloud.py)核对包名、插件清单和跟办脚本，再从解压目录验证出文及待办。平台账号安装另验。 |

## 桌面协作、备份与帮助

| 功能 | 源码入口 | 核对要点 |
| --- | --- | --- |
| 同网邀请和传输 | [发现](collab/discovery.go)、[身份](collab/identity.go)、[会话](collab/session.go) | 用户主动共享或查找后才启用局域网发现。IPv4 组播邀请不含文稿、姓名和标题。文稿走 TLS 1.3，首次建立会话由双方核对数字和设备。 |
| 编辑与冲突 | [共享模型](src/peer-state.js)、[合并](collab/merge.go)、[历史](collab/history.go)、[Windows 会话](windows-native/PeerRoom.hpp) | Mac 与 Windows 10/11 原生版合写兼容的文字和表格。核对并发改同一字段、逐项选择、离线另存、原房间自动重连和共享结束时保留本机修改。 |
| 照片与附页 | [Mac 协作](packaging/NativePeer.swift)、[原图核验](src/peer-media.js)、[分块传输](collab/media.go) | 仅支持照片的 Mac 之间共享带图稿。核对原图接收确认、断线续传、顺序与摘要，协作中锁定照片和点位。Windows 原生版应拒绝带附页或照片的协作稿。 |
| 台账备份 | [留档](src/filing.js)、[备份包](src/archive-pack.js)、[恢复界面](src/backup-ui.js) | Mac 和浏览器版可导出明文或加密的 .letterpack，恢复前预览范围与冲突。Windows 原生版保留 Records 目录，由完整编辑器迁入。 |
| Mac 文件夹同步 | [连接](packaging/NativeVault.swift)、[加密存储](packaging/VaultStore.swift)、[同步状态](src/mac-vault.js) | 主动选择目录后加密同步全部留档。iCloud Drive 可选，未留档草稿留在本机。核对断开、冲突保留、目录权限和第二台设备的实际回读。 |
| 字库和图案 | [字库](packaging/font_payload.py)、[度量](packaging/font_metrics.py)、[Word](src/docx.js)、[媒体](packaging/NativeMedia.swift) | 发行包只含两套可分发字库。校验散列、OOXML 字体键和 CRC，检查文种图案与按需打包。 |
| 本机手册 | [正文](src/handbook.json)、[分端生成](packaging/handbook.py)、[Windows 帮助](windows-native/Help.hpp) | Mac 与 Windows 原生版列出同网协作。浏览器帮助仅显示可用操作，可搜索“归档时间”找到发文台账。检查明暗模式、键盘、缩放和白色预览纸面。 |

## 验收顺序

发布校验统一使用 [GitHub Actions 正式版校验流程](docs/stable-release.md)。本机只执行必要的私钥签名，来源核验、签名验证、长测结果判定和发布后回下载都由托管任务完成。

1. **先锁定待验提交。** 记录仓库、提交、基线、平台架构、生成包校验值和受影响功能。确认没有把个人文书或字库带入仓库。
2. **规则与原稿。** 托管运行 [regression.yml](.github/workflows/regression.yml)。模板规则、样式、原稿保留、转换、离线预览、版式检查都要核对。检查实际 Word / PDF 内容与实际恢复的草稿。
3. **桌面与产物。** 用 [platforms.yml](.github/workflows/platforms.yml)、[win-native.yml](.github/workflows/win-native.yml)、[windows.yml](.github/workflows/windows.yml)、[cloud.yml](.github/workflows/cloud.yml) 按用途分别验源码、安装包和发行文件。按每个工作流的触发分支、输入和标签执行。涉及旧系统的承诺需要对应系统结果。
4. **性能。** 在同一台托管运行器上交替测基线与新版本。分别记录启动、输入响应 P95、分页、成品生成、实际写盘、峰值内存和输出大小。应同时给出变慢和变快的数据。记录中位数、样本数及错误，禁止把局部字节节省换算成整体时间。
5. **协作与恢复。** [peer.yml](.github/workflows/peer.yml) 用合成稿件和回环连接验证协议，并在 Linux 测试模拟参与者。另需在受控桌面环境完成双机发现、身份确认、断线重连、并发修改、撤销、冲突处置和含图片往返。对同一份导出内容比对哈希。iCloud 另验第二台设备、冲突副本、锁定钥匙串、离线后恢复。
6. **长测。** [soak.yml](.github/workflows/soak.yml) 覆盖持续编辑，至少保留一次候选版的 120 分钟结果。保留时间序列和版本号，核对空闲资源、反复开关和照片稿恢复。无运行器时登记为未执行。
7. **再交付。** 下载并校验发行附件。通过升级前后的草稿副本核对、回退和恢复后再扩大范围。草稿、存档和日志的历史版本独立保留，升级失败不删除旧数据。按架构和场景列出仍未验证的内容。

## 长期维护

- 每次改草稿或台账结构时，保留旧版合成样本，并写出旧版读取、新版写入和失败回退的预期结果。恢复演练包括成品、记录、附件和历史事件。清除缓存前先恢复一份可读副本。
- 通用计算只在模型层实现一次。平台适配集中在文件读写、字体、窗口、绘制与系统权限。新语言或加速路径先测瓶颈，再用相同输入核对输出和资源差异。
- 每次交接只需说明交付版本、候选提交、未提交的文件、已验证范围、失败证据、下一项及回退方法。版本报告只使用匿名指标和合成文稿。
- 商业发布前还需要校验第三方与标识授权、安装签名与公证、可支持的系统版本、隐私和数据保留策略、更新中断回退、文档兼容范围、无障碍和问题支持流程。当前版本用于受控范围，未完成商业发布验收。
