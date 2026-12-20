# 按任务开发、核验与交接

先阅读 [工程索引](../ENGINEERING.md) 中对应模块与它的 AGENTS.md，再查当前差异和相关测试。沿用现有回归与版式实验室。本文工具使用 Python 3.9 及以上的标准库，从仓库根运行。不会发消息、调模型、安装后台服务、部署或发版。

[变更索引与测试调度](testing.md) · [两阶段任务池](workplan.md)

## 1. 选工作范围

一单固定任务号、负责人、目标、接口和验收用例。例如保存时继续编辑，只认同一稿件的回执，以四张合成照片及原图注复开为验收。用独立目录隔离改动。

```sh
git worktree add -b "codex/$TASK" "../$WORKDIR" origin/main
cd "../$WORKDIR"
python3 -B script/delivery/checks.py --base origin/main --plan-only
python3 -B script/delivery/checks.py --base origin/main
```

本地单页预览可用 `python3 -B script/delivery/incremental.py`，Mac 编辑页加 `--macos`。每个工作区同一时间只运行一次构建。重新核对编辑器、字体、手册、版本、授权文件和已生成的页面内容，全部一致才复用。添加构建输入时同步更新清单与测试。多模板、验收及发版继续运行原始全量构建，禁止使用本地缓存作为验收证据。

检查包括未跟踪的非忽略文件、暂存与未暂存的改动、删除和重命名两端。未分类、核心功能、CI 或混合变更保留完整审查。JS 构建片段由打包后的脚本检查及托管回归验证。工具只提示受影响的模块，不取消任何作业。

| 改动 | 先核对 | 交付还要看 |
| --- | --- | --- |
| 编辑、保存、归档 | 旧回执、阻断、同窗重试、错项目和四图换稿 | 托管重开、升级与回退 |
| 预览、字体、Word | 逐行及分页证据、原字体字节、页码域、版心、段距和签名 | [合成样本](../tests/layout/SAMPLES.md)、重复 PDF、指定 Word/WPS 宿主 |
| 性能 | 同一运行器、相同字库、配对样本 | [原有阈值](../tests/compare.py)及[基准范围](../PERFORMANCE.md) |
| 发布、存储、安全 | 接口、权限、授权、升级清单 | 独立复核、真实平台与负责人批准 |

两次托管排版实验先核对提交、产物摘要和 `environment.txt` 中的浏览器、引擎及字体。请把两次原始附件分别保存在两个目录，每个目录保留 `results.json` 和同批 `environment.txt`。程序自动核对浏览器、引擎、七组字体映射和字库摘要。任一缺失或不同，仍可分别汇总，禁止把两次结果合成变化值。

```sh
python3 -B tests/layout/evidence.py "$NEW/results.json" --previous "$OLD/results.json" --markdown "$PRIVATE/delta.md"
```

工具按输入和样本归组，拒绝不同版本的引擎、错配样本、缺少 PDF 的数据。分别列出 DOCX 部件变化、排版测量变化和本次已有的页数差异。PDF 容器字节仍按原始校验表独立验真。结果相同不能代替真实 Word/WPS 验收。

## 2. 私有队列

共用同一台电脑、同一用户的私有目录。默认位置为 `~/.local/state/letter-assistant`，也可通过 `LA_DELIVERY_DIR` 或全局选项 `--dir` 指定。目录放在所有仓库与云盘之外，POSIX 权限 0700。不要在消息中放姓名、账号、客户资料、正文、密钥或原始日志。编号和短码只指向已脱敏的接口或验收项。

```sh
python3 -B -m script.delivery.handoff put '{"task":"SYN-1","rev":1,"phase":"queued","owner":"dev06","goal":"save","contract":"receipt.v1","check":"four-photos"}' --need regression --need visual
python3 -B -m script.delivery.handoff claim dev06
python3 -B -m script.delivery.handoff ack dev06 "$TICKET"
python3 -B -m script.delivery.handoff status
```

示例只在独立临时目录试用。把领取结果中的 `ticket` 交给本地处理程序，已落盘后再确认。领取保留 90 秒，过期可重新领取，旧票不得确认。处理方按任务号和版本幂等。确认不产生新消息。状态变化会使旧票失效。常规进度只保留最新检查点，重发同一版本同一内容不会重复入队。冲突、跳号、过期和终态回写均不改当前结果。

- `queued → working → review → accepted`。每次变更将 rev 加一，保留四个固定字段。进度可带 change。阻塞带 reason，解除后从 blocked 转 working。返工从 review 经 rework 转 working，复审要有新运行。
- 排队和返工只给 owner。开发复验交 dev04，dev04 的独验结论交 coord。发布 release 与运营 ops 只向 sec 交材料，sec 汇总给 coord。严重阻塞立即报相关负责人。日常状态查询不发信，也不会自动启动任何窗口。窗口编号是协作约定，同一系统用户下没有额外身份认证。
- 立项时逐项给出 `--need '<必过作业全名>'`，后续不能缩减。review、rework、accepted 带完整提交 sha 和 GitHub run 号。后两者要匹配待验件。提交 accepted 前须独立审核，附 `--proof /私有目录/run.json`。用 `gh run view "$RUN" --repo XXTX-TOP/letter-assistant --json databaseId,url,headSha,status,conclusion,jobs` 在仓库外取数。工具只会核对这份本地记录。须另行确认来源、成品摘要和专业审查结论。通过不等于批准发布。
- `status --watch` 是手动按需运行的本地命令，30 秒检查一次，有变化才输出。结束进程即停止，无后台驻留。可选 `--scope "$SCOPE"` 只读本地选定窗口的最后索引状态。历史失败不等于进程还在运行。新建窗口时单独核对范围，无需全员广播。

## 3. 用量与复盘

`$SCOPE` 为私有 JSON 文件。threads 显式映射角色到已获准的窗口 UUID，turns 可按回合 ID 映射 task 及 purpose（development、management、review）。未标记的不推测归属。下方值均为虚构。

```json
{"threads":{"dev06":"00000000-0000-0000-0000-000000000001"},"turns":{"turn-example":{"task":"SYN-1","purpose":"development"}}}
```

```sh
python3 -B -m script.delivery.handoff status > "$PRIVATE/status.json"
python3 -B script/delivery/usage.py "$SCOPE" --since "$START" --until "$END" --outcomes "$PRIVATE/status.json" --warn-tokens 10000000
```

起止时间用含时区的 ISO 8601，左闭右开，每次最多一天。按事件或阶段采样，不挂在 30 秒查询上。示例阈值仅做提醒。只读本机可用的 state_5、thread_history_1 索引及目标回合的用量和模型元数据。未找到索引时不改写平台数据库，不回退为抓取对话。

- 总计只加有效的增量记录。累计值可能继承自较早的会话，不能直接求和。缓存输入已包含在输入，推理输出已包含在输出。重复快照、倒序、缺失和不一致分列。工具读写次数和同一窗口对在 30 秒内的重复读取单独统计，不能推算模型实际调用或费用。
- 每个任务保留周期、返工轮数与运行证据。只有任务完整落入区间、已验且用量可用时，才给出每百万可观测 Token 对应的验收任务数。须同时检查标记完整性、交付难度、返工和测试。官方计费额度、实际调用及隐藏辅助路由不明时留空，不做硬预算中断。
- 同一基线要固定窗口集合、时长、任务和验收范围。改变范围只能做观察，不宣称节省比例。账号级限额只供用户本人查询，不进仓库或 CI。
- 每项任务分别显示可见的模型及推理设置、按已登记用途归集的 Token。只有复核记录、未登记用途、用途小计不符或区间内仍有未归属用量时，不计算开发产出率。跨任务的长回合保留未归属，不把整段消耗压给最后一个任务。
