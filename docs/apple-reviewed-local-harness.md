# 三项固定 ARM64 非 GUI 本机补证启动器（独立草稿，非 CI 触发器）

这是 [固定源审核设计](apple-reviewed-ci.md) 的有限实现，**不是公共仓库的通用 self-hosted runner、不是发布校验工具**。不注册迁移机器，不新增 Actions workflow，不接收 PR webhook，不提交正式 release 收据。公共仓库仍使用原托管检查。

## 固定范围

只允许已逐项真实验证的三个候选提交。其他 commit、清单、任意脚本、命令、URL、环境、路径或模型均不能输入。未来若要支持新的候选，须重新独立审核 commit 和精确文件并更新控制面固定锁，不能让程序自己从候选生成批准值。

| Profile | 固定 commit | 外部审核 manifest SHA-256 | 本机补证范围 |
| --- | --- | --- | --- |
| doc-kind-core | be30897795030578053de922e3fe3c0519a16720 | 36610b30a5d236e5e6ba67d5f9ba513c887d7b369cc7aace3845d0d05ae17557 | 418B 固定规则模型编译；7组 CPU/.all 实际推理、Accelerate/标量对照、弃答和长度限制。无窗口、无 ANE 结论 |
| ocr-core | 9ac29075d5dda3fce13a1d41799ff4ce4e32c9c0 | 9c0a23048e02e59526bbaac2793cb2f163e845bb52a684ef9ac18c65e90a943e | 原97行非GUI合成图、Vision实际英文及可用中文、边界/取消/回退；仅TMPDIR一行适配，无截图、录音、剪贴板 |
| pdf-core | 34a9298c3d3bef173c8e1affa0273bf4e5e1765f | a200bd095cb7b22bf7ed0c5e70333db1a77b725d530a10e5ef39d5fbae2a2e00 | 原59行PDF生成、静态只读导入、去注释、页数/文字/原字节/畸形及远端拒绝，加实际PDFDocument文字匹配；无菜单/窗口/缩放 |

非 GUI 提取文件各有固定独立 SHA，原完整 fixture 仍保存在候选中并由原托管检查执行；不使用抽取的入口伪装 GUI 或 Intel 验证。真实中文 Vision 模型如不具备则如实报告 fallback，不称中文已验证。

## 如何使用（可信操作者，显式授权的本机合成样本）

先从可信审核控制面得到指定 Profile 的审核清单及外部批准的 64 位 SHA，不能以候选目录自行生成的 hash 填充批准值。将审核的文件逐字节集中到临时私有目录（`mktemp -d /private/tmp/letter-reviewed-input.XXXXXXXX`，0700，文件0600），其内仅 `manifest.json` 和 `src/packaging`、`src/tests` 的准确白名单文件。不要复制真实文书、用户字体、运行目录或签名材料。清单必须由可信控制面给出，不能接受任意 ZIP 解包或额外内容。

**独立审核/锁定整个启动器文件和附带 helper/fixture 后**，用受信任副本调用，不从 PR checkout 直接运行，例（以下是占位）：

```sh
/usr/bin/python3 -IB tools/apple-reviewed-local.py \
  --profile pdf-core --staging-id ABCD1234 \
  --approved-sha <trusted-reviewer-approved-digest>
```

默认只校验，不执行候选。若操作者本次明确授权上述固定范围的实际测试，增加 `--run-reviewed-fixture`。本机仅 Darwin/arm64，固定 Xcode 路径；输入只接收 profile、临时目录八位 ID 和外部审批 hash，不能传入任意路径、环境变量、命令。验证器、Worker、提取 fixture 自身再核固定 SHA；测试前将已批准材料复制至新私有 scratch，再验证同一精确字节与完整文件集合。

## 边界和停止

真实执行复用此前在本机通过的技术 profile：拒绝网络、`/Users`、`/Volumes`、系统钥匙串/凭据及其他临时目录数据读取，仅本次 scratch 与必要设备可写，禁止调用签名/系统安装工具。隔离后首先实际执行私人及钥匙串目录拒绝、随机相邻合成文件读写拒绝和 loopback bind 拒绝负探针；任何一项失败立即终止，绝不改为普通进程。锁定实际编译、测试入口和安全临时路径；Shell 不执行候选文本。候选不接触生产签名、真实资料、系统 Spotlight、可见 UI 或下载。输出仅固定 stage 类别、摘要、时间和 supplemental 标记；原始日志在 scratch 内，不上传。阶段时间/输出长度限制，外层会话进程组失败/取消/超时时终止；临时文件清理。

该 profile 是与之前实际成功的本机固定样本一致、加强敏感路径和实际负探针的技术隔离，非通用安全沙箱。没有将 macOS sandbox-exec 或临时 HOME 误称强隔离 VM，不能抵御同 UID 恶意进程或 OS 漏洞，也不允许未审代码。此前 deny-default profile 在此主机连 `true` 都无法启动，因此不得从失败结果推导软件本身故障。若当前已审 profile 下系统服务不可用，应保留未验证结论，不扩大权限。长期安全自托管仍建议独立无生产数据的控制面/环境（由用户选择），当前未迁移或启用。

## 合格结果

实际运行需要完整有序阶段的固定 PASS，并且真实进程退出 0。结果 JSON 的 `kind:local-supplemental-only` 及 `hosted_gate_replaced:false` 明确不构成正式发布证据。默认检查或失败绝不能出具实际运行通过声明。真实系统 Spotlight 与 App Intents/Shortcuts 注册未包含，托管全量、双架构、GUI、签名和发布门禁原样保留。

本草稿的直接试验：固定 `pdf-core` 样本走新 CLI，默认验证输出 `execution_verified:false`；另外故意传入错误 digest，实际拒绝；随后同一精确批准样本以显式执行开关真实运行，负探针、manifest、副本、Swift ARM64 编译（4.06s）、Mach-O 架构（1.11s）和 PDFKit 核心（0.05s）均 PASS，退出 0，结果明确不替代托管。其他两 profile 的核心 fixture 已在同一审核边界独立验证，但未用新 CLI 重新跑，不将其称为新 CLI 的三项真机回归。

云端控制面合成测试：`python3 -IB tests/apple-reviewed-local-test.py`（10项，包含超时/输出限制的真实合成子进程），以及原 `python3 -IB tests/apple-review-manifest-test.py`（15项）。无私有文件和网络。
