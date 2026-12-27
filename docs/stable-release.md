# 正式版连续发布

## 发单和执行

正式版只接受发布 1 从受控 Mac 发出的单次指令。先完成同一候选的独立技术复核。候选应当已推送到本仓库，包含本流程、准确的三段版本号和对应的应用内更新日志，且可以从当前主线快进到达。普通提交、合并、标签、评论、定时器和测试成功都不能发单。Linux 与协作预发布保持独立。

受控设备保留一份已评审、固定版本的 [release_order.py](../script/release_order.py)，不得从候选分支动态下载并执行。使用现有独立 Python 环境、cryptography 和已登录发布身份的 GitHub CLI。保持设备在线，确保该身份有分派 Actions、写入指定分支和发布的权限。不得放宽仓库保护策略。发布程序不安装常驻服务，不接收外部请求。

```sh
# 仅发布 1 执行。VERSION 不带 v，COMMIT 为 40 位小写十六进制。以下变量由受控设备提供。
"$SIGNER_PYTHON" -IB "$ORDER_CLIENT" submit "$VERSION" "$COMMIT"
```

从 1.6.19 起，Mac 仅支持 Apple 芯片和 macOS 26 或更高版本。公开渠道和应用内更新均使用同一份 arm64-Setup.pkg。基础组件只在构建中核对和嵌入安装包，不能单独上传。新客户端从 LetterAssistant-Mac26-Updates.json 读取签名的第二版清单，校验最低系统、架构及完整安装包摘要。

LetterAssistant-Updates.json 继续提供原始 1.6.18 清单，组装、签发、草稿和回检均须核对原件。旧客户端留在 1.6.18，符合条件的用户首次需手动安装新版。1.6.18 及更早的历史发行仍按当时的架构集合验签和下载复核。首次切换前由发布 1 独立确认受控客户端已通过单架构清单审核。旧客户端不具备签发新清单的能力，不能直接替换或绕过签名。

一次只接受一单。提交后后台程序自行推进，关闭聊天不影响已独立运行的进程。私钥保留在原受控路径，只读签署固定格式的 arm64 更新清单与绑定本次组装回执的发布单。设备不下载、不执行安装包，不充当 Actions 运行器。托管端只接收公开签名与非敏感元数据。

| 顺序 | 自动执行 | 失败处置 |
| --- | --- | --- |
| 1 | 创建固定到完整提交的独立分支。GitHub preflight 核版本、更新日志、旧版公钥、主线、正式版、信创渠道和站点基线 | 不开始长测 |
| 2 | 并行调度 regression、platforms、windows、win-native、peer、soak。120 分钟长测和构建共用提交 | 跳过、失败、取消、提交或运行次数变化均拦截 |
| 3 | assemble 从 6 份原生托管档案、1 份完整 regression 便携档案及源码许可证组装 13 件，核对长测对象。签名设备只处理本单的签名请求 | 不签任意字节，私钥不进入工作流或日志 |
| 4 | stage 验双签名并生成校验表。独立上传任务仅新建或续传同一未公开草稿 | 同名异件、说明或目标变化均停止，不覆盖附件 |
| 5 | intake 在 GitHub 回下载全部 15 件，ready 复查同一草稿、长测、主线及旧渠道 | 发布前回执有效期 10 分钟。超时或编号变动则禁止公开 |
| 6 | 程序按发布 1 身份非强制快进 main，公开该草稿为 Latest，触发既有云端、Word 和平台作业 | 分支与公开是两次操作，断线先查实际状态。主线已快进时不强退 |
| 7 | public 匿名回下载、验签、核标签和 Word 站点，并核旧版与 Linux 测试渠道 | 回检通过才记 DONE。已公开但回检失败须立即处置，禁止自动删除或重复发布 |

[GitHub 工作流](../.github/workflows/cloud.yml)只在草稿读取和上传任务申请所需的内容写权限。读取任务仅发 GET，不检出源码。构建、验签和复核任务只有读取权限。正式发布由受控设备上的发布身份执行，以便正常触发[发布事件](https://docs.github.com/en/actions/concepts/security/github_token#when-github_token-triggers-workflow-runs)。Mac 应用内更新签名与 Apple 证书、公证及 Windows 签名分别核实。

## 状态和恢复

发布记录和日志仅在发布设备的 `~/.config/letter-assistant/orders/` 下保存。程序使用互斥锁与原子状态文件，复用已记录的运行编号。网络错误有限次重试。发送结果未知时只接续唯一匹配的记录。没有匹配或多条匹配均停止。失败时按任务编号查看 GitHub 摘要，不反复重跑所有测试。

```sh
"$SIGNER_PYTHON" -IB "$ORDER_CLIENT" status "$VERSION" "$COMMIT"
# 仅在确认原进程已停且原因可恢复后执行
"$SIGNER_PYTHON" -IB "$ORDER_CLIENT" resume "$VERSION" "$COMMIT"
```

重启设备或长时间断网后可用 resume 接续原单。校验失败、证据过期或发布内容变动时不得沿用旧批准。发布 1 处置异常并核清草稿与分支后，可用同一参数将命令改成 archive-failed，仅将尚未进入公开操作的 HOLD 单移到本地 failed 目录，保留所有远端证据。已开始切换的单据必须先查清公开状态。不要手工改状态文件、跳过托管检查或自动删除旧资产。

## 托管核验接口

以下为故障调查和已存在草稿的兼容接口。常规发单无需单独调用，任何单项通过都不产生公开发布权限。校验入口为 [Portable letter package](https://github.com/XXTX-TOP/letter-assistant/actions/workflows/cloud.yml)。

## 一次发行只用一份输入

1. 锁定正式候选提交、源码树和分支。原始包来自同一提交的托管结果。先在独立目录收齐未签发清单。1.6.19 起为 13 件，具体文件名由 `packaging/release_assets.py` 定义。旧 Windows 安装包、Linux 测试包、个人资料不得混入。
2. 单独留存旧正式版、Word 站点和可恢复草稿。确认有对应授权和独立复核。受控设备生成 Mac 应用内更新签名。GitHub 生成校验表，创建目标为完整提交号的唯一未公开草稿并上传清单中的全部文件。只上传公开交付件。Apple 公证、开发者签名、Windows 签名与应用内更新签名分别记录。
3. 选择含校验代码的受审分支。三个阶段必须使用同一校验程序提交。候选与校验程序可来自不同提交，版本号、许可、验签器、公钥、清单程序及长测规则必须相符。不要为了引入校验代码重写正在验收的候选。
4. 仅向工作流提交公开版本号、完整提交号、树、发布文件名、字节数、SHA-256、运行编号和尝试次数。不得附整个本机目录、聊天记录、审阅材料、文稿或私钥。工作流的输入可能随运行元数据保留。

## 三阶段

下面各命令只分派到 GitHub。也可在 Actions 手动选择对应参数。示例环境变量从本次交接单取，不能沿用旧版值。

### 1. 签发件核验 intake

`INVENTORY_PATH` 指向开发与独验双方认可的原始 inventory.json。顶层仅有 sha、tree 和 artifacts。每个文件的值仅有 size 和 sha256。不得从草稿上传结果倒推原始清单。另填签发人提供的 SHA256SUMS.txt 摘要。运行编号按 regression、platforms、windows、win-native、peer、soak 排列，逐个附上斜线和 run_attempt。前五项已成功才开始，允许 120 分钟 projects 长测仍在运行。

```sh
gh workflow run cloud.yml -R XXTX-TOP/letter-assistant --ref "$VERIFIER_REF" \
  -f phase=intake -f release_id="$DRAFT_ID" -F inventory="@$INVENTORY_PATH" \
  -f seal="$SUMS_SHA256" -f runs="$PINNED_RUNS"
```

如果大文件尚在上传，可先把上面的 phase=intake 改为 phase=origins，提前校验原始构建来源和目标草稿。收到所有文件后以 phase=intake、release_id=同一个草稿编号和 previous=来源运行编号接续，不要再传其他参数。origins 阶段没有校验草稿附件，不能用于发布。

本阶段检查托管任务身份、来源档案、草稿附件、更新签名和旧渠道。成功只代表签发件已核。保存操作返回的运行编号。任何提交或草稿内容、附件编号、说明、签名、重跑次数变动都需要重新核验。

### 2. 发布前核验 ready

长测完成后使用上一步运行编号。不要复填草稿清单。

```sh
gh workflow run cloud.yml -R XXTX-TOP/letter-assistant --ref "$VERIFIER_REF" \
  -f phase=ready -f release_id="$DRAFT_ID" -f previous="$INTAKE_RUN_ID"
```

程序读取 GitHub 封存的上一阶段回执，核实 120 分钟实测记录、实际测过的离线编辑器、基线、旧正式版、Linux 预发布、站点与草稿。失败、跳过、取消、未运行、改版和证据过期均暂停。开发 4 的独立复核和发布 1 提交的明确发布单仍为必要前提。候选与发布说明发生变化，停止后从第一阶段重来。

### 3. 发布后核验 public

正式版切换后等待实际发布事件触发的 cloud、platforms、windows 完成，然后使用 ready 的运行编号。自动回读官方公开下载，不使用开发者本机缓存。

```sh
gh workflow run cloud.yml -R XXTX-TOP/letter-assistant --ref "$VERIFIER_REF" \
  -f phase=public -f previous="$READY_RUN_ID"
```

核验匿名下载、版本标签、主线、正式下载入口、旧版文件和 Word 站点。发布事件按现有工作流跳过 Apple 芯片安装，单列记录。正式发布后异常需由发布负责人按回退记录处置，不自动删版、改标签、重签或回写用户数据。

## 故障处理与复用

- 当前正式回归矩阵必须包含 product-contact，平台矩阵必须包含 common 公共成品生成任务，Windows 原生矩阵必须包含 build-resources 公共资源生成任务及原有三架构构建、三架构复验；正式预发单采用默认 verify_shared_artifacts=false，额外 shared-editor-proof 作为可选专项验证，以单项 skipped 记录与其他必需成功项严格区分。公开发布事件也要求 common 成功，Apple 芯片和该额外专项按既定条件跳过。不得用 PR、可选专项或跳步结果代替正式完整回归。仅针对已发布 v1.6.16 的固定历史提交，只读 rehearsal 保留它原来的精确矩阵，不用于签发或发布。

- 工作流摘要给出失败步骤。失败时保留原任务链接，从首个错误查起。缺少读取草稿的权限时停止，不能通过先公开把问题绕过去。
- 回执以 stable-阶段-尝试次数 命名。下阶段校验托管任务身份和回执压缩包摘要。保存期为 30 天，上游安装包、长测附件各有更短有效期，应在发版窗口内完成。已核验过的 6 份原生原始档案无需重新打包。完整 regression（laboratory=true、pane_only=false）成功时另上传 portable-release-尝试次数，包含实际生成并验证的 Offline.html、Assessment.html、Dot.zip、LayoutLab.zip 的版本化成品及 portable-origin.json。assemble 从已锁定的回归运行取回此档案，核对 GitHub ZIP 摘要、来源提交/分支/树、运行编号及尝试、目标架构、工具链记录、准确文件清单及逐件 SHA-256、字节数，避免重复运行三套生成器。缺档、旧尝试、异常内容或摘要不一致直接停止，不回退重建。120 分钟长测编辑器与原始成品仍须逐字节摘要一致；签名、草稿、发布前后门禁不变。
- selftest 使用合成输入。rehearsal 复用已发布版本的六组托管记录，允许为了只读复演历史版本而重建便携件并比对真实公开件；该历史兼容入口不用于正式 assemble。release-reuse.yml 提供无签名、无发布权限的跨任务复用试验与负例。archive 沿用正式离线版的旧检查入口。三个入口均不能生成正式放行回执。
- 若需调整任务矩阵、支持版本或发布模式，同步修改测试契约、负例和文档。请勿把 Linux 预发布或运行中的长测计入正式版通过项。
