# 开发与验收

## 版本与证据

- [正式版 1.6.5](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.5) 来自 [5345df5](https://github.com/XXTX-TOP/letter-assistant/commit/5345df53e7b038345da5986b7e1c2996b8cd2ac5)。核验记录见[回归与版式](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49257312697)、[Mac 和 Windows ARM](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49257532472)、[Windows 完整编辑器](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49257532530)和[云端工具包](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49257532445)。

- [正式版 1.6.4](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.4) 的应用代码来自 [cab8382](https://github.com/XXTX-TOP/letter-assistant/commit/cab83820914d0561a4e03ed21a8f46feca343adb)，后续校验补充了第 21 个侧栏入口和 27 条约谈事项的跨页编辑。约谈测试使用合成记录，覆盖单页空白、跨页明细、手签区、导入回填和发文台账。测试记录见 [Mac 与 Windows ARM](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49206230722)、[Windows 原生版](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49202886034)、[排版与性能](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49206666555)。

- [正式版 1.6.3](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.3) 的应用代码来自 [7214ba0](https://github.com/XXTX-TOP/letter-assistant/commit/7214ba0b3ce1130898eff96545c68f75da75fa27)。修复 Mac 底部留白。工程维改报告的署名栏和预览状态栏应都贴近窗口底边，检查应同时覆盖 810 像素及以下和 811 像素及以上。测试记录见 [Mac 与 Windows ARM](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49200230679)、[Windows 原生版](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49200234816)、[文档与性能](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49200239199)。
- [正式版 1.6.2](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.2) 的应用代码来自 [08a003d](https://github.com/XXTX-TOP/letter-assistant/commit/08a003dbb2f5b60ff41f7603ac271ecd8b43b043)。发版前修正了 Windows 附件筛选规则，在插件包加入非商业许可并更新说明文档。两个 Mac 架构分别核验签名清单和安装包。
- 托管验证记录包括 [Mac 与 Windows ARM](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49198242895)、[三种 Windows 原生架构](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49198248591)和[离线编辑与排版](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49198253124)。
- [开发快照 f9453f0](https://github.com/XXTX-TOP/letter-assistant/tree/f9453f075b4f140ae2177f625190f1b30bf7e03f) 包含同网协作、目录同步和新版存储。该快照曾使用 1.6.2 预览版本号，应用标识独立，上述功能未进入稳定版。
- [性能与版式核验](PERFORMANCE.md)按提交写明测试环境、成功项和未运行项。使用 GitHub 托管运行器执行全量回归、离线长测、多架构安装及跨版本比较。不要在工作电脑上改跑整套任务。
- 发布仓库仅放合成样本。个人原件、带户号和照片的文稿、使用日志、私有字体、私钥和 Token 留在本机。真实问题先缩成一份最小合成样例。保留能暴露问题的段落、换行、合并区域和字符组合。

## 从源码构建

以下命令在仓库根目录执行。开发工具仅用于构建。

| 目标 | 命令 | 输出或要求 |
| --- | --- | --- |
| 完整编辑器和独立日报 | `python3 build.py --daily` | `dist/LetterAssistant.html`、`dist/DailyReport.html`，使用 Python 3.11 或更新版本 |
| 直接打开考核单 | `python3 build.py --forms` | `dist/Assessment.html` 和 `dist/Warning.html`，分别从考核单和警告通知书进入 |
| macOS | `bash packaging/macos.sh arm64` 或 `bash packaging/macos.sh x86_64` | 在 Mac 上使用 Xcode 命令行工具，生成对应芯片的 PKG |
| Windows 完整编辑器 | `bash packaging/windows.sh` | 使用 NSIS 的 `makensis`，生成两种安装包 |
| Windows ARM64 完整编辑器 | `packaging\windows-arm64.cmd` | 在 Windows 构建 ARM64 启动器和 MSI |
| Windows 原生程序 | `windows-native\build.cmd x64` | 在 Windows 使用 Visual Studio C++ 工具链，目标也可选 `arm64` 或 `x86`。安装包流程见 [win-native.yml](.github/workflows/win-native.yml) |
| 脚本调用包 | `python3 build_cloud.py` | 生成带模板和离线引擎的 ZIP，需要能运行脚本的环境 |

只使用仓库中列明的两套可分发字体。请勿将密钥、签名材料或业务数据提交到仓库。正式更新清单由发布者在本机签发。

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
| Mac | [窗口](packaging/main.swift)、[原生工作区](packaging/MacWorkspace.swift)、[更新](packaging/Updates.swift) | Intel 和 arm64 分开验证。预览版隔离、关闭时写入、签名、更新中断和回退。 |
| Windows | [表单桥接](windows-native/model.js)、[引擎](windows-native/Engine.hpp)、[分页](windows-native/Layout.hpp)、[PDF](windows-native/Pdf.hpp)、[存档](windows-native/Data.hpp) | x86、x64、ARM64。草稿保存再开、中文输入、分页、PDF 字形和解包后 Word 对齐。 |
| Office 技能 | [对话入口](skills/work-contact-letter/SKILL.md)、[云端打包](build_cloud.py) | 与桌面复用引擎，验证包内白名单、独立解压与空目录生成。平台账号安装另验。 |

## 预览版新增部分

源文件在[预览快照](https://github.com/XXTX-TOP/letter-assistant/tree/f9453f075b4f140ae2177f625190f1b30bf7e03f)。下表用于定位，功能是否交付以实际测试和发布记录为准。

| 层次 | 入口 | 设计要求 |
| --- | --- | --- |
| 字库和图案 | `packaging/font_payload.py`、`packaging/font_metrics.py`、`src/docx.js`、`packaging/NativeMedia.swift` | 只接受两套许可字库。校验散列、OOXML 字体键和 CRC。固定图案随文种选择。候选版支持小段读取和按需打包。 |
| 协作 | `collab/`、`src/peer-state.js`、`packaging/NativePeer.swift`、`windows-native/PeerRoom.hpp` | 局域网共享仅对当前主动选择的文稿开放。核对双方身份和房间，保留冲突结果与会话内的有限历史。显示名由用户填写。 |
| 附件、备份和同步 | `src/filing.js`、`packaging/VaultStore.swift`、`packaging/NativeVault.swift` | 按内容去重。恢复前预览范围，先留独立备份。同步目录落盘与另一台设备完成回读分别验证。 |
| 使用手册和界面 | `src/handbook.json`、`packaging/handbook.py`、`windows-native/Help.hpp` | 同一来源按平台筛选。Mac 支持系统工具栏，Windows 保留实色界面。明暗两种模式检查白纸、侧栏、键盘和缩放。 |

## 验收顺序

1. **先锁定待验提交。** 记录仓库、提交、基线、平台架构、生成包校验值和受影响功能。确认没有把个人文书或字库带入仓库。
2. **规则与原稿。** 托管运行 [regression.yml](.github/workflows/regression.yml)。模板规则、样式、原稿保留、转换、离线预览、版式检查都要核对。检查实际 Word / PDF 内容与实际恢复的草稿。
3. **桌面与产物。** 用 [platforms.yml](.github/workflows/platforms.yml)、[win-native.yml](.github/workflows/win-native.yml)、[windows.yml](.github/workflows/windows.yml)、[cloud.yml](.github/workflows/cloud.yml) 按用途分别验源码、安装包和发行文件。按每个工作流的触发分支、输入和标签执行。涉及旧系统的承诺需要对应系统结果。
4. **性能。** 在同一台托管运行器上交替测基线与新版本。分别记录启动、输入响应 P95、分页、成品生成、实际写盘、峰值内存和输出大小。应同时给出变慢和变快的数据。记录中位数、样本数及错误，禁止把局部字节节省换算成整体时间。
5. **协作与恢复。** 候选版的 `peer.yml` 验证基础协议。另需在受控桌面环境完成双机发现、身份确认、断线重连、并发修改、撤销、冲突处置和含图片往返。对同一份导出内容比对哈希。iCloud 另验第二台设备、冲突副本、锁定钥匙串、离线后恢复。
6. **长测。** [soak.yml](.github/workflows/soak.yml) 覆盖持续编辑，至少保留一次候选版的 120 分钟结果。保留时间序列和版本号，核对空闲资源、反复开关和照片稿恢复。无运行器时登记为未执行。
7. **再交付。** 下载并校验发行附件。通过升级前后的草稿副本核对、回退和恢复后再扩大范围。草稿、存档和日志的历史版本独立保留，升级失败不删除旧数据。按架构和场景列出仍未验证的内容。

## 长期维护

- 每次改草稿或台账结构时，保留旧版合成样本，并写出旧版读取、新版写入和失败回退的预期结果。恢复演练包括成品、记录、附件和历史事件。清除缓存前先恢复一份可读副本。
- 通用计算只在模型层实现一次。平台适配集中在文件读写、字体、窗口、绘制与系统权限。新语言或加速路径先测瓶颈，再用相同输入核对输出和资源差异。
- 每次交接只需说明交付版本、候选提交、未提交的文件、已验证范围、失败证据、下一项及回退方法。版本报告只使用匿名指标和合成文稿。
- 商业发布前还需要校验第三方与标识授权、安装签名与公证、可支持的系统版本、隐私和数据保留策略、更新中断回退、文档兼容范围、无障碍和问题支持流程。当前版本用于受控范围，未完成商业发布验收。
