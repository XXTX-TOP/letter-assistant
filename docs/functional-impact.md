# 普通 PR 功能回归按改动范围执行

本规则只作用于 `regression.yml` 普通 pull_request。不是发布门禁、跨平台宿主测试或性能测试的替代方案。

| 改动范围（全部路径同时满足，混合改动取并集） | product-contact | word-pane | visual | regression |
|---|---|---|---|---|
| 明确登记的普通项目说明文件 | 实测 | 跳过 | 跳过 | 跳过 |
| 独立 Word/WPS 任务窗格前端资源 | 实测 | 实测 | 跳过 | 实测 |
| 独立 Visual 测试入口 | 实测 | 跳过 | 实测 | 实测 |
| 独立 Word 窗格测试入口 | 实测 | 实测 | 跳过 | 实测 |
| 独立离线功能测试入口 | 实测 | 跳过 | 跳过 | 实测 |
| 共享 src、字体、模板、生成器、宿主、CI、测试编排和未知路径 | 实测 | 实测 | 实测 | 实测 |

具体名单只以 `tests/functional-impact.py` 的精确路径集合为准，不使用整目录或任意 .md 扩展名。当前离线编辑器由共享源文件串联生成，Word 引擎和 DOCX 也复用其中的部分代码；因此任何 src 路径（包括看似单一的功能）仍须完整功能回归。独立 Office 前端不是 LibreOffice 合成 DOCX 视觉测试的输入，但仍须跑独立窗格和离线回归中的加载项、共享打包、格式检查。无有效、完整 PR diff，未知/新路径、双边重命名涉及共享路径或分类程序自身修改，一律完整运行。Git 实际三点比较取全部改动，而非 GitHub 路径过滤的有限列表。

product-contact 原有真实构建与联系信息烟测始终执行，它在同一任务先输出范围。其失败、输出缺失或不明确时，其余任务保守启动（取消运行除外）；仅明确 false 才跳过，任务显示 GitHub **skipped** 而不是声称通过。GitHub 摘要列出各组实际范围。既有 required check 名称不变。独立性能门禁 `tests/perf-impact.py` 保持原逻辑；如果它仍要求执行，承载它的 regression 任务也保留，不能通过功能分类间接跳过性能比较。

push、定时、正式发布使用的 workflow_dispatch（laboratory=true、pane_only=false）始终全量。原先手动 pane_only=true 仍只用于非发布的 Word 专项诊断，并不产生正式便携件回执。正式发布门禁继续验证同一提交、workflow_dispatch 事件、五个原有回归任务的成功状态和正式产物来源回执；没有将任何普通 PR 跳过结果认定为正式验收。平台安装、发布后回检、Linux 独立预发布门禁均未修改。参见 [正式发布](stable-release.md)。

每次 product-contact 先在托管运行器运行 `python3 -B tests/functional-impact.py --self-test`，包含实际临时 Git 提交与 CLI 输出验证，覆盖纯说明文件、Office、视觉、离线测试、共享排版、重命名、未知路径、缺失/疑似不完整 diff、空改动，以及 push、release、workflow_dispatch、schedule 的全量正反例。该测试不发版、不伪造正式回执。分类一旦修改，当前 PR 本身仍做原有全量回归。
