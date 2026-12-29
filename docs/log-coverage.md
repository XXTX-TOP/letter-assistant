# 日志覆盖与验收

这是桌面编辑器及其 Mac 桥接层的候选改动。下表的“通过”仅指离线合成用例通过。表中记录的是可以观测的动作，不由一次调用推断整条业务成功。每个新功能交付时，需补充调用位置、成功与异常用例和未能验证的环境。与现有动作合用同一事件时要说明边界，避免重复计数。

## 补全与本机工具

### 界面语言与记录

打开主窗口底部的“日志”，在“统计与留存”查看当天或全部日期的计数。界面切换语言后再打开面板，操作按钮、采集模式、筛选列表、补全阶段、来源和原因会随界面语言显示。原始事件编号、链号、筛选值和导出结构保持一致。既有技术说明、部分事件说明和排查建议仍可能显示中文。关闭面板不会延长详细记录时间，也不会开启本地 AI 排查。

只查看普通模式下的匿名统计，无需启用详细追踪。需要复现问题时可暂时选择“诊断”及“补全”，关闭面板，输入虚构内容，再从“补全追踪”查询。切换回“正常”可提前结束。缩短保留期会删除超期汇总，清空日志不会删除文稿。

### 逐字生成的计时与采纳

诊断报告的 `direct.sampled` 统计保留的原生输入样本，单列准备请求、写入进程、收到首批结果、此次处理结束、显示、采纳与撤销。取消、超时、无法使用、通信写入失败和没有确认的结果分别计数。写入进程只说明消息发出。收到最终结果后才第一次显示的建议，可计入显示和采纳，首批耗时留空。用户继续打字可能在看到提示后取消尚未完成的后续生成，所以显示数与取消数可能交叉。日汇总与有限时长的明细覆盖范围不同。保留样本、结构完整样本及真实键盘输入总量分别报告。

逐字生成和旧版选词分别验收。逐字进程沿用自己的两阶段回执，只有选词进程接收 `--stage-times`。用 `python3 -IB tests/log-worker-arguments.py` 在获准的 Apple 芯片测试环境检查启动参数与两个解析器。这个检查不加载权重。

逐字模型使用单独的来源编号。只有详细诊断开启时，才按一次已上屏的编辑记录两段模型耗时。首批耗时从进程开始处理到算出首批原始候选，整次耗时从同一起点算到本次处理结束，两者不可相加。模型首批可能被后续过滤。首批耗时不说明首字已经显示。缓存命中指模型报告沿用了前一次的部分词元。明细仅保留复用标记，不记录词元数、设备信息、前文、候选和稿件路径。

同一次输入可同时显示规则和模型建议，两种来源各记一次。折叠菜单中的隐藏建议不计显示。采纳与撤销只归到最终插入的来源。上屏至确认显示按编辑器收到原生绘制回执的时间计算，包含消息传递开销，不能代替物理键盘或屏幕测量。

用 `node tests/log-prediction.cjs` 检查消息、顺序、来源、文稿切换及字段约束。用 `python3 -IB tests/log-prediction-source.py` 检查 Swift 的折叠、分页、来源与撤销，绘制和文本存储均为测试替身。用 `node tests/log-evidence.cjs --stdin-direct` 从标准输入读取合成诊断包，只有模型首批、整次处理与原生显示都能对应同一条输入的样本才进入该组耗时。旧的 `--stdin` 与 `--stdin-han` 仍只验原路径。结构检查无法证明加载过真实模型。报告应同时列出输入数、未返回、未显示与取消数量，不能仅以完整样本计算总体成功率。

补全每次按已提交编辑关联。输入法组词期间不记录拼音，粘贴或一次确认多个汉字不拆出虚构的单字耗时。只有用户选择详细诊断且范围包含相应模块时才形成明细。采样上限、限流和过期会使链条不完整，缺测项按未记录处理。模型排队、准备、首个词元、首个汉字、推理分别计时，首个汉字可能缺席。单次词库或上下文决策的路由耗时和生成耗时可能重叠，不做相加。

| 平台与操作 | 调用文件 | 入口或范围 | 事件 | 对应测试 | 合成结果、局限与待验 |
|---|---|---|---|---|---|
| Mac 另存为 | packaging/main.swift | 打印副本选择器与原生工具回传 | PDF_CANCEL | tests/log-mac-tools.cjs | 路径取消代码静检，工具回执用合成入口，真实输出待验 |
| 文档中心 | src/document-center/home.js | 载入、打开、新建、收藏、清除访问记录 | CENTER_HOME CENTER_NEW CENTER_OPEN CENTER_STAR CENTER_CLEAR | tests/document-center/launch.cjs | 独立操作只计结果，不写模板、标题、路径、文号、搜索词或正文 |
| 启动路由 | src/document-center/launch.js | 保留当前工作台并返回主页 | →CENTER_HOME | tests/document-center/launch.cjs | 保存及输入法状态允许返回后再读取卡片 |
| 继续编辑 | src/document-center/session.js | 编辑器返回 | →CENTER_HOME | tests/document-center/launch.cjs | 不将返回视作保存成功 |
| 收藏操作 | src/document-center/view.js | 按当前版本更新 | →CENTER_STAR | tests/document-center/view.cjs | 持久化能力另验 |
| Mac 收藏 | packaging/DocumentCenter.swift | 同一文档及版本的收藏 | →CENTER_STAR | tests/document-center/NativeCenterInteractionCheck.swift | 原生操作需要在隔离客机复核 |
| Mac 打开文件 | packaging/MacCenterHost.swift | 已批准的稿件传输 | →CENTER_OPEN | tests/document-center/NativeFileCheck.swift | 文件选择、传输和阅读结果单独核对 |
| Mac 返回 | packaging/MacWorkspace.swift | 文件菜单与窗口工具栏 | →CENTER_HOME | tests/document-center/launch.cjs | 返回不触发新建 |
| Mac 窗口关闭 | packaging/main.swift | 返回后保留当前文稿 | →CENTER_HOME | tests/document-center/launch.cjs | 退出时仍检查写入结果，真实窗口待验 |
| 桌面语言 | src/app-locale/app.js | 界面与文稿偏好写入 | UI_LANGUAGE | tests/log-locale.cjs | 存储失败时仍可临时切换，不记语言、偏好值和异常原文 |
| Mac 菜单 | packaging/MacWorkspace.swift | 通过工作台进入语言设置 | →UI_LANGUAGE | tests/log-locale.cjs | 仅记录实际偏好写入，菜单打开不计保存，原生操作待验 |
| 个人体验设置 | packaging/PersonalPreview.swift | 通过受信页面设置网页偏好 | →PREVIEW_PREF | tests/log-locale.cjs | 只覆盖转交网页的选项，原生偏好另验 |
| 个人网页偏好 | packaging/personal-options.js | 保存与回读 | PREVIEW_PREF | tests/log-locale.cjs | 只记结果，不记设置名和值，关闭日志后不再记录 |
| 地区文书入口 | src/region-host/launcher.js | 首次创建地区编辑器 | REGION_INIT | tests/region-host/check.cjs | 只计首次初始化，未打开时不创建窗口，切换文种保留当前内容，单独记录后续保存结果 |
| 地区工作台 | src/region-host/host.js | 读取、恢复、保存、导出 | REGION_OPEN REGION_SAVE REGION_WORD | tests/region-host/check.cjs | 已验取消、损坏、迟到、保存回执及双语导出，浏览器仅完成请求不证明写入 |
| 香港独立页 | src/hk-correspondence/editor.js | 生成 Word 内容 | REGION_BUILD | tests/log-locale.cjs | 有日志宿主时才记录，合成写入器成功和失败均验过 |
| 多语独立页 | src/locale/editor.js | 生成 Word 内容 | REGION_BUILD | tests/log-locale.cjs | 可选日志绑定静检，独立页未接日志时不记录 |
| 英国独立页 | src/regions/en-GB/editor.js | 生成 Word 内容 | REGION_BUILD | tests/log-locale.cjs | 可选绑定静检，不涉及后续下载 |
| 新加坡独立页 | src/regions/en-SG/editor.js | 生成 Word 内容 | REGION_BUILD | tests/log-locale.cjs | 可选绑定静检，不涉及后续下载 |
| 美国独立页 | src/regions/en-US/editor.js | 生成 Word 和转换前的内容 | REGION_BUILD | tests/log-locale.cjs | 可选绑定静检，不推断 PDF 转换或落盘 |
| 台湾地区独立页 | src/regions/zh-TW/ui.js | 生成 Word 内容 | REGION_BUILD | tests/log-locale.cjs | 可选绑定静检，地区工作台复用分页时不重复计数 |
| 普通输入和 Mac 转交 | src/log-trace.js | completion | CP_INPUT CP_REQUEST CP_WAIT CP_ROUTE | tests/completion-log.cjs | 组词后确认、快速输入和范围到期通过，真实拼音待验 |
| 普通输入 | src/inline-completion.js | nativeFallback 与候选选择 | CP_CONTEXT CP_GENERATE CP_RANK CP_FILTER | tests/completion-log.cjs | 本地词、按钮与 Esc 拒绝、外部提供方和撤销通过。排序失败走回退，缺少排序器不虚报耗时 |
| Mac 本机请求 | src/semantic-completion.js | 请求及回包 | CP_BRIDGE CP_TIMEOUT CP_FAULT CP_CANCEL | tests/completion-log.cjs | 超时、离线拒绝和损坏回包通过，真实模型启动待验 |
| Mac 逐字模型 | src/log-trace.js | 只收当前输入的计时与显示回执 | CP_PREDICT_TRY CP_PREDICT_SENT CP_FIRST_READY CP_PREDICT_END | tests/log-prediction.cjs | 合成检查，实体绘制与真实推理待验 |
| Mac 原生推理 | src/log-trace.js | native 固定数字向量 | CP_NATIVE CP_SCHEDULE CP_PREP CP_TOKEN CP_HAN CP_INFER CP_CACHE | tests/completion-log.cjs | 模拟首词、无汉字、顺序错误通过。冷启动和进程复用不等于推理缓存命中 |
| Mac 进程生命周期 | packaging/NativeSemanticCompletion.swift | service | CP_START CP_LOAD CP_FALLBACK CP_TIMEOUT CP_FAULT | tests/CompletionStageReceipt.swift | 纯协议及假工作进程通过，加载权重、真实超时及资源压力待验 |
| Mac 展示与采纳 | src/log-trace.js | offered 和 received | CP_OFFER CP_SHOWN CP_ACCEPT CP_REJECT CP_UNDO CP_STALE | tests/completion-log.cjs | 模拟展示、明确采纳、撤销、拒绝、延迟回复通过，未作屏幕像素断言 |
| Mac 独立和分栏 | src/mac-native-body.js | applyWithOffer | CP_CONTEXT CP_GENERATE CP_FILTER CP_FAULT | tests/completion-log.cjs | 合法候选对照及非法后缀被拒通过，真实编辑器待验 |
| Mac 表单 | src/mac-form-fields.js | queueHint | CP_CONTEXT CP_GENERATE CP_CANCEL CP_FILTER | tests/completion-log.cjs | 普通表单开关对照通过，闭合语及主题专用项待实窗复验 |
| Mac 本机工具 | src/log-trace.js | letterToolReceipt | LOCAL_OCR LOCAL_VOICE LOCAL_PDF LOCAL_OFD LOCAL_TEXT VOICE_ASSETS | tests/log-mac-tools.cjs | 6 类回执成功、取消、失败及重复结束防护通过，真实识别、麦克风及权限待验 |
| Mac 隔离阅读器 | packaging/ofd/reader.js | readResult | →LOCAL_OFD | tests/log-mac-tools.cjs | 首屏状态仅供受限原生桥转交，不在隔离文档中写业务日志 |

模型耗时从 local_ai/completion.py 的可选阶段向量取得。tests/completion_stage_test.py 使用合成推理流。Swift 端以 NativeSemanticCompletion.swift 校验向量，以 NativeBodyBridge.swift、NativeFormBridge.swift 和同组控件回传显示动作。没有匹配回执的提供方不推测首词或首汉字。模拟程序能复现合法协议，协议本身不能证明实际加载了模型。

本机工具的调用点在 packaging/main.swift 中的受信编辑窗口。NativeMedia.swift 负责 OCR，NativeLanguage.swift 负责文本检查，NativeSpeech.swift 负责语音与资源，NativePDFReview.swift 负责 PDF，OFDReader.swift 和 ofd/reader.js 仅传达首屏绘制状态。OFD 隔离文档不新增原生消息入口。tests/log-tools-check.py 只对相关文件和入口摘录做类型检查。

## 文档操作

下表用事件前缀表示同一操作的开始、完成、取消与失败，耗时由开始到结束。异常记录进入失败时的最后阶段。五组沿用旧结束码的操作是 SAVE、WORD、PDF、FILE、FONT。其他操作使用 BEGIN、OK、CANCEL、FAIL 四种后缀。主动取消或无可用结果不等于程序错误。

| 平台与操作 | 调用文件 | 入口或范围 | 事件 | 对应测试 | 合成结果、局限与待验 |
|---|---|---|---|---|---|
| 桌面导入 | src/word-editor.js | open | WORD_OPEN TEXT_OPEN | tests/log-word-open.cjs | 读入、无可编辑字段、部分成功、表单未打开通过，真实 DOCX 操作待验 |
| 桌面原稿审阅 | src/word-editor.js | refreshReview 和批量入口 | WORD_REVIEW WORD_BATCH | tests/log-word-open.cjs | 审阅与批量回调通过，未实跑批量 |
| 桌面另存副本 | src/word-editor.js | saveDocument | WORD_COPY | tests/log-word-open.cjs | 交给保存器与失败分开记录，落盘另见 FILE |
| 桌面原稿差异 | src/word-audit-view.js | difference | DOCX_DIFF | tests/log-comparisons.cjs | 部分可比、解析异常、文稿切换通过，真实图片内容待验 |
| 桌面台账对照 | src/register-ui.js | comparePanel | VERSION_DIFF | tests/log-comparisons.cjs | 缺快照、拒绝跨稿比较和版本变化通过 |
| 桌面离线检索交接 | src/register-ui.js | archiveSemantic 和 archiveSemanticSource | RELATED_READ RELATED_SOURCE | tests/log-comparisons.cjs | 结果核对、撤回、拒绝后不读原稿和格式错误通过，未启动 BGE |
| 桌面台账取回 | src/register-ui.js | archiveExport 和 archiveOriginal | LEDGER_EXPORT ORIGINAL_COPY | tests/log-comparisons.cjs | 下载请求、取回校验失败、取消及筛选变化通过，实际落盘另看 FILE |
| 桌面结构 | src/word-audit-view.js | run | DOCX_AUDIT | tests/log-entrypoints.cjs | 读取取消、检查完成与失败通过，未验证实际重排 |
| 桌面规范 | src/preflight.js | inspect 和 review | DOC_RULES GOV_RULES | tests/log-entrypoints.cjs | 规则执行、连续两次失败和内层异常通过，代表检查运行结果，公文合规仍需复核 |
| 桌面逐页 | src/layout-proof-ui.js | run | PROOF_WORD PROOF_WPS PROOF_PDF | tests/log-stages.cjs | 页数、逐页结果、宿主失败、取消及读取错误通过，Word、WPS 和 PDF 引擎待验 |
| 桌面字体 | src/word-font-ui.js | start | SOURCE_FONTS | tests/log-entrypoints.cjs | 解析、缺证据、取消与失败通过，未验证物理字形 |
| 桌面选择填写项 | src/word-template-ui.js | propose 和确认 | SLOTS_READ SLOTS_SET | tests/log-entrypoints.cjs | 识别、取消、写入与标记失败通过 |
| 桌面个人模板 | src/template-preset-ui.js | save 和 load | PRESET_SAVE PRESET_OPEN | tests/log-entrypoints.cjs | 创建保存、存储失败、交付下载、启用及拒绝通过，原生面板待验 |
| 桌面文库 | src/word-library.js | transact | LIBRARY_READ LIBRARY_WRITE | tests/log-catalog.cjs | 读取、同名写冲突与事务终止通过，真实浏览器存储待验 |
| 桌面日报 | src/daily-ledger-ui.js | run 和填入 | DAILY_SCAN DAILY_APPLY | tests/log-entrypoints.cjs | 汇总、数据变化、取消与填入通过，不证明实际销项 |
| 桌面归档 | src/filing.js | persist 和 append | ARCHIVE_ADD LEDGER_ADD | tests/log-catalog.cjs | 写满、重试合并及跟进冲突通过，签收状态不由日志推断 |
| 桌面台账 | src/register-ui.js | refresh 和 restoreDraft | LEDGER_READ RECOVER_DRAFT | tests/log-stages.cjs | 查询、恢复与中止回调通过，完整业务流程待验 |
| Mac 台账检索 | src/filing-sqlite.js | run | LEDGER_SQL | tests/log-entrypoints.cjs | 查询、索引失败、回退与旧请求通过，SQLite 真机待验 |
| 桌面备份 | src/backup-ui.js | run | BACKUP_MAKE BACKUP_CHECK BACKUP_LOAD | tests/log-entrypoints.cjs | 未确认、组合、校验、恢复、容量失败通过，原生落盘另看 FILE |
| Mac 目录同步 | src/mac-vault.js | sync | VAULT_SYNC | tests/log-stages.cjs | 本地目录结果和未确认状态通过，未验证 iCloud 上传或另一端接收 |
| Mac 原生正文 | src/mac-native-body.js | openCurrent 和 apply | MAC_BODY MAC_WRITE | tests/log-entrypoints.cjs | 独立、分栏、宿主拒绝、写回和版本不符通过，窗口待验 |
| Mac 原生表单 | src/mac-form-fields.js | open 和 apply | MAC_FORM MAC_WRITE FORM_RELEASE | tests/log-entrypoints.cjs | 请求、退回和写回边界，提交打开请求不代表显示成功 |
| 桌面最近草稿 | src/draft-shelf.js | openRecord | SHELF_OPEN | tests/log-stages.cjs | 还原、读取失败及关闭后中止通过 |
| 联系函保存 | src/editor.js | remember | SAVE | tests/log-saves.cjs | 文本与带图、版本过期、冲突和失败通过，真实写入待验 |
| 其他文种保存 | src/project-editor.js | flush | SAVE | tests/log-saves.cjs | 文本与带图、冲突、过期与异常通过，长稿和存储压力待验 |
| 桌面导出 | src/export-client.js | write | WORD | tests/log-existing.cjs | 生成、失败、取消和过期防重通过，带字库性能待验 |
| Mac 和桌面原生保存 | src/save-client.js | saveInChunks | FILE | tests/log-existing.cjs | 保存、取消、失败和排除路径选择等待通过，原生面板待验 |
| 桌面打印及 PDF | src/project-editor.js | start 和 beginPDF | PRINT_PREP PDF | tests/log-saves.cjs | 打印准备、用户取消、解码失败与页面尺寸不符通过，实际 PDF 保存待验 |
| 桌面字体可用性 | src/guide.js | load | FONT | tests/log-saves.cjs | 原字体、替代、取消与加载失败通过，系统字体环境待验 |
| 桌面同网协作 | src/peer.js | start | PEER_HOST PEER_FIND | tests/log-existing.cjs | 建组取消、查找启动、拒绝通过，不代表发现同伴或写入对方文档 |

## 沿用能力与留存

| 平台与操作 | 调用文件 | 入口或范围 | 事件 | 对应测试 | 合成结果、局限与待验 |
|---|---|---|---|---|---|
| 桌面系统 | src/diagnostics.js | 会话与异常 | START END JS RESOURCE PROMISE | tests/diagnostic-privacy.cjs | 清洗规则通过，进程意外退出不主动制造 |
| 诊断中心 | src/log-ui.js | 诊断范围、留存和清除 | READY MARK | tests/log-panel.cjs | 合成面板导出与拒绝过期日期通过，实窗待验 |
| 桌面现有输入 | src/log-trace.js | 输入及预览请求 | IME EDIT SYNC RENDER REQUEST FAILED WAIT FRAME | tests/diagnostics-ui.cjs | 复用原有链，实窗回归待托管 |
| 桌面现有分页 | src/preview.js | 换页和段落更新 | SIGN SPLIT ATTACH PAGE PATCH | tests/diagnostics-ui.cjs | 沿用原有记录，附图与实际页码待托管 |
| Mac 消息转交 | src/mac-workspace.js | 工作区更新 | BRIDGE | tests/diagnostics-ui.cjs | 只统计大小，不读取转交的文字，宿主待验 |
| 历史记录 | src/diagnostics.js | 会话与日汇总 | MODE | tests/log-retention.cjs | 小样本回卷、旧库、重启、磁盘异常、清空和过期通过，十万阶段待托管 |

采用率为明确采纳次数除以已显示次数，撤销单列，无显示不算零。不同来源分开看，模拟测试与真机测试应在不同的空白测试配置中运行。最近事件最多 256 条，详情只留 8 次会话且不超过 7 天。补全链最多 64 条，每链 24 个阶段，异常与慢样本优先。普通模式保存必要结果和匿名日汇总，汇总可选 7、30、60、90 天，暂定 30 天。序列化记录上限不等于数据库物理占用。详细诊断默认 10 分钟，须主动延长，单次上限 60 分钟。退出后无后台上传或定时任务。P50、P95、P99 在日汇总中为区间估计，不能充当精密计时。

## 其他发现和未接范围

- src/semantic-history.js 的可选材料与结果、src/version-diff.js 和 src/word-difference.js 的对照入口已记录。只覆盖本机调用，不检查独立检索工具的索引和向量计算，也不据此判定差异准确率。
- src/mac-predictive-experiment.js 负责实验开关，现有补全事件沿用控制器的实际输出。不得把实验开关状态当作模型参与证明。NativeAI.swift 与 NativeModelManager.swift 中的独立任务、系统预览及搜索扩展未纳入补全计时。
- 当前源中的公文检查由 preflight.js 调用。未登记独立的国标认证过程。Word 任务窗格、Windows 独立原生程序和 Linux 原生编辑器无法直接使用该网页日志对象，不推断它们有相同的本地留存。
- 文件选择器没有传回结果、系统窗口关闭或进程被系统强制退出时，缺失终态应保留为未知。不能只靠启动日志填补成功次数。

## 后续验收

1. 执行 node tests/log-coverage.cjs 核对运行时白名单、绑定与表格。合入前加参数 --base 和已核实的完整基线提交。新入口若未更新对应记录与测试需要复核。本检查只能发现部分常见注册写法，不能替代代码评审。
2. 用合成稿执行表中受影响的单项测试。PR 的 regression 流程在 GitHub 托管 Linux 上运行十万阶段留存和浏览器开销对照。使用同一份离线产物，按六种顺序轮换关闭、普通和详细补全诊断。每组保留六轮各十二次热输入。启动耗时、首次控件操作前的堆内存、打开并关闭诊断面板后的初始堆内存、热输入后的堆内存和输入到提示的 P95 各自不得超过关闭组的 115%。三组都先检查正文框可编辑，只有详细组操作面板。每轮另报控制工具启动前后堆内存及定时器等待、生成到提示、输入到提示、输入到下一帧的原始毫秒数。堆内存仅计浏览器 JS，下一帧表示可见性检查时刻，系统输入法、宿主绘制和模型性能另验。
3. 独立获准的 Mac 环境分别验证关闭、正常及手动诊断。测试真实拼音连打、快速撤销、切稿、拒绝、模型不可用、断网和慢请求。确认模型进程与实际推理后再核对受信回执、来源、阶段时序、候选显示和采纳结果。不传原文、路径、模型文件或个人截图。
4. 仅用合成稿的诊断导出。执行 node tests/log-evidence.cjs --stdin 从标准输入校验完整受信回执，改用 --stdin-han 可额外要求首个汉字。工具仅输出分组数和耗时分位，拒绝不合规事件及超出 2 MiB 的输入，不读外部路径。返回码 0 仅代表存在完整链，1 表示证据不足，2 表示输入不合规。部分链和故障链不用于成功耗时分位，受保留样本选择影响，该输出不能代替用户体验或真实模型证明。
