# 两阶段任务池与交接

[任务池](../script/delivery/pool.json) 只列待办，所有演示均为合成样稿。岗位、时间与状态由本地任务事件推导，不读取会话，不唤醒窗口，不运行测试，也不发布。沿用[私有交接库](delivery.md)的路径、权限、队列和验收规则。

## 从库存到可认领

第一阶段核对保存与换稿、同户计数、文种排版、字库、离线导出、局域网、安装和许可。第二阶段对照跨端输出、真实环境回读、断线重连、卸载和回退。阶段可独立启用，任务仍要等直接依赖全部完成。开发 9 和运营固定暂停，只保留内部演示验证及交接字段储备。

从仓库根用 Python 3.9 或更新版本运行。以下命令仅操作独立的私有临时目录。使用正式私有库时，先让统筹核准具体范围。

```sh
export LA_DELIVERY_DIR="$(mktemp -d)"
python3 -B -m script.delivery.workplan status
python3 -B -m script.delivery.workplan seed coord
python3 -B -m script.delivery.workplan enable coord 1 --task SAVE-1
python3 -B -m script.delivery.workplan next dev06
python3 -B -m script.delivery.workplan advance dev06 SAVE-1 BLOCKED 3 --reason NeedReceipt
python3 -B -m script.delivery.workplan status
```

- 空库查询只预览内置计划。登记后按库存快照读取，重复登记同一任务无变化，旧交接同号、改动已登记目标、越级依赖、缺失依赖、环路和重复编号均拒绝。更改目标时使用新号，保留旧记录。再次执行 seed 只追加新号，新增任务可依赖库中已有编号，仍须显式启用。旧库 LINUX-1 的原始登记和回执不改写，新增的 linux-parity 作为 additional_jobs 在复核和结项时补查。已完成的历史记录不因此取得新验收结论。
- 可重复指定 `--task` 限定范围，省略时启用该阶段所有未暂停项。启用后，依赖已齐的任务写入既有收件箱。认领先看可执行性和优先级，同级优先关键路径，其次比较可解除的直接依赖数、剩余链长度、阶段和编号。文件范围用仓库相对路径，目录占用整棵子树，忽略大小写，不用通配符。开始执行后，待测、复核、集成、阻塞和失败都继续保留文件占用，直到 DONE。阻塞或失败时停止写入，仅在重新认领且无冲突后继续。还要另核其他分支和未登记改动。
- 同岗至多一个 RUNNING，另有两个等待名额，TESTING、REVIEW、INTEGRATION 合计。等待时可以接手文件互不重叠的任务，满额后当前工作须等空位才能转 TESTING。登记时间使用同一时钟，认领不得早于同岗、前置项或重叠文件的最近事件。
- `next` 无候选时返回 null。它只登记本人开始工作。未解除的阻塞和失败不会由该命令重试。同一私有库通过 SQLite 写锁串行核对占用和写入。收件箱的 `claim` 和 `ack` 只管理投递，不代表开始任务或结项。
- `advance` 的最后一个位置参数为任务事件序号，上一次加一。相同事件重报返回 duplicate，冲突或跳号拒绝。任务序号与收件箱投递版本分开。岗位由本地调用人声明，沿用同一操作系统用户下的协作约定，不能鉴别冒用者。

第一阶段的各未暂停岗位均有一项独立备选。例如开发 4 做同户复核时可转查旧稿四图迁移，开发 5 等待目录撤权验证时可核日报的空值与零值。统筹先按 QA-1 核现有托管调度及证据条件，第二阶段按 QA-2 对照索引与看板。预备项仍须符合依赖、文件与权限约束。

## 交接与复核

| 状态变化 | 操作者 | 必备条件 |
| --- | --- | --- |
| BACKLOG → READY | 统筹明确启用后由本地程序登记 | 依赖全为 DONE，岗位未暂停 |
| READY → RUNNING | 本人 | 无冲突，可用 next 认领或按编号指定 |
| RUNNING → TESTING | 本人 | 完整提交 SHA |
| TESTING → REVIEW | 本人 | 同一 SHA 和运行号 |
| REVIEW → INTEGRATION | 复核人 | 同一 SHA、运行号、必过作业与已核实的回执 |
| INTEGRATION → DONE | 统筹 | 再验同一回执，并确认专项验收已满足 |
| RUNNING 或 TESTING → BLOCKED 或 FAILED | 本人 | 简短原因代码 |
| REVIEW 或 INTEGRATION → FAILED | 对应步骤复核人或统筹 | 同一 SHA、运行号及原因代码 |
| BLOCKED 或 FAILED → RUNNING | 本人 | 排除原因后重新检查占用，退回的运行号不可用于复审 |

普通开发由 dev04 独验。dev04 与 sec 的材料交 coord 复核。release 的材料只交 sec 复核，后续由 coord 确认。暂停的 ops 不认领。具体事项始终以任务编号查阅原目标、文件和验收条件。

以下演示承接上面的阻塞任务，需有本次实际托管记录。用私有目录内的 `$PROOF` 保存经核实的 GitHub 运行记录，取数方法见[交接说明](delivery.md)。不同岗位仅执行本人对应步骤。

```sh
python3 -B -m script.delivery.workplan advance dev06 SAVE-1 RUNNING 4
python3 -B -m script.delivery.workplan advance dev06 SAVE-1 TESTING 5 --sha "$SHA"
python3 -B -m script.delivery.workplan advance dev06 SAVE-1 REVIEW 6 --sha "$SHA" --run "$RUN"
python3 -B -m script.delivery.workplan advance dev04 SAVE-1 INTEGRATION 7 --sha "$SHA" --run "$RUN" --proof "$PROOF"
python3 -B -m script.delivery.workplan advance coord SAVE-1 DONE 8 --sha "$SHA" --run "$RUN" --proof "$PROOF"
```

程序复用 handoff.check_pass 对本地记录逐项核对仓库链接、提交、编号、运行结果和必过作业。它无法独自证明文件来源。每项 jobs 列一个主运行内的精确作业名，tests 列专项样本和测试入口。一次主运行未必覆盖全部专项。复核人必须核对实际运行的步骤、其他工作流、同件摘要和真实宿主记录。矩阵名不一致、测试被条件跳过、只有模拟或未取得必要授权时应保留阻塞。不得为通过检查缩减作业、伪造数据或拿 Ubuntu 托管运行替代 UOS 或麒麟。结项不会执行安装、合并或发布。

## 看板和复跑

用 handoff.open_store 打开仓库外私有目录，调用 workplan.snapshot(db, now)。时间为 Unix 秒，返回可直接编码为 JSON 的字典。

- tasks 列出任务、定义、状态、修订号、提交、运行号、依赖缺口 waiting、冲突 conflicts、原因 reason、下一步、可认领标志 eligible 和事件历史。roles 每岗最多显示 current、next、alternate 三个编号。current 只表示 RUNNING。next_eligible 和 alternate_eligible 说明当前能否认领，next_waiting 和 alternate_waiting 列依赖缺口。岗位 waiting 单列等回执的编号，receipts 列状态、提交、运行号和更新时间。stalled 列阻塞或退回项。储备建议不说明已开工。
- edges 的每对编号由前置指向后继。critical_path 按未完成的节点数量取一条最长依赖链，排除暂停项，不预测工期。critical 标记处于任一最长链的任务，unlocks 只计算完成该项后恰好消除最后一个依赖的后继数量，不承诺其已启用或无文件冲突。
- stats 中 counts 是当前状态分布，seconds 累加各状态记录间的墙钟秒数。未启用储备不计时，当前未完状态计到查询时，DONE 停表。并行岗位的合计时长不等于自然经过时间或人工工时。rework 计失败退回次数。

后台轻量复跑单项可用以下命令。完整回归交 GitHub 托管运行器。

```sh
PYTHONPATH=tests/delivery python3 -B -m unittest -v test_workplan.Workplan.test_same_commit_review_unlocks_dependent_once
```
