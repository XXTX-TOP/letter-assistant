# CI 队列管理与持续质量验证

## 运行方式

* 主分支合并后，`CI queue manager` 每小时第 13、43 分运行；GitHub 定时事件可能延迟，不承诺实时调度。
* 手动运行默认仅审计（apply=false）；apply=true 执行有界恢复。
* 始终按 PR 当前 head SHA 检查，不用 dispatch 的检查结果冒充 PR 必需检查。未触发、冲突、等待批准、真正失败的检查由维护者处理。优先 ready PR；`ci:priority` 提升可恢复队列优先级。
* 默认仅对首次 timed_out、至少 20 分钟前结束的 ready PR 工作流重试失败任务（最多每次 1 次）。取消任务仅在显式添加 `ci:retry-interrupted` 标签时可重试；草稿同样须显式标签。已经排队、运行或成功的任务不重复提交。
* 只有旧 head 仍 queued，且同一 PR 分支、同一仓库、同一工作流已有当前 head 的运行或成功证据时，才取消旧排队项；每次最多 3 个。不会取消当前 head 或运行中的任务。
* 发布和 PR 已有队列优先，后台长测仅在无活动工作流、无可恢复任务、无 ready PR 待触发检查时启动；不会为占用运行器而空跑。保留原 release gate 和所有既有检查名称、事件及路径条件。

## 预算与覆盖

- Repository variable `CI_RETRY_LIMIT`: 默认 1，范围 0–2；活动工作流达到 8 时不追加重试。
- `CI_QUALITY_DAILY_LIMIT`: 默认 1，范围 0–4，滚动 24 小时自动派发次数上限。手动压力测试不受该自动派发上限控制。设 0 禁止自动派发。
- 6 个标准托管平台各覆盖 projects、letters 两套合成 30 分钟压力测试。项目/函件压力脚本、锁定 npm 缓存和原有校验直接复用。每个提交、每个平台、每个场景只自动尝试一次；失败由维护者复核。
- 仅标准 GitHub-hosted runner，不申请付费 larger runner；该预算是派发数而非账户账单上限。GitHub 负责实际排队和配额，调度器不是全局运行器预留服务。
- 历史 Deepin/UKUI 平台验证仍使用现有专项工作流及正式验证流程。浏览器长测不能代替原生 UI/安装验收。

## macOS 路由探测（可选，默认官方）

遵循仓库 AGENTS.md，不注册办公电脑、不执行本机重型测试、也不将 PR 代码交给 self-hosted runner。仅手动启动默认分支 `Trusted macOS runner routing probe`，用固定合成 Swift 检查架构。默认走 macos-26；仅当维护者已部署**隔离、一次性、无用户文件/凭据**的 runner（标签 letter-mac-arm64-isolated）、设置变量 CI_EPHEMERAL_MAC_ENABLED=true 并配置仅用于 runner 状态读取的 CI_RUNNER_READ_TOKEN 时才考虑本机候选。读取失败、offline、busy 或标签不匹配直接走官方标准 runner。公开仓库不得连接非隔离个人设备。选中后 runner 仍可能离线；此时取消探测并以 prefer_self_hosted=false 手动重派。预分配检测不是原生自动抢占和运行中迁移。原生、发布及长测检查始终在官方托管执行。

## 验证与回滚

PR 的 CI queue manager / policy-test 运行纯策略单元测试；合并后先手动 audit，再核对 summary 和实际 Actions 运行记录。出现异常时禁用 CI queue manager 或设置预算为 0；取消已发出的后台任务，既有检查不受影响。对已有阻塞 PR，比较当前 head、运行状态、失败步骤和代码差异，不通过强制合并或手改 check status 绕过。
