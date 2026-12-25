# Apple Silicon 候选专项验证：固定源安全接力（设计草案，未启用）

现状：公开仓库的 GitHub-hosted macOS 等待队列可能较长。本机已完成过部分逐条审核、固定提交及文件摘要的合成专项，但自托管机器不是一次性干净虚拟机。**公开 PR 事件不能直接运行本机任务，runner 标签不是授权边界，临时 HOME 也不是隔离边界。** 不把这份工具连接到公开 self-hosted workflow，不改变正式发布的现有全量证据要求。

参见 GitHub 官方 [Secure use reference](https://docs.github.com/en/actions/reference/security/secure-use) 和 [Managing access to self-hosted runners using groups](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/manage-access)：公开仓库的任意 PR 工作流可能危及实际 runner；建议私有仓库及可限制的 runner group。即使当前已有一次性 owner-only 验证分支，不能由此推定其他公开 workflow 无法使用同一台机器。

## 快速候选证据和正式门槛分开

| 类型 | 本机可补充的候选证明（明确授权、固定代码、隔离后） | 不得用其替换 |
| --- | --- | --- |
| Swift/AppKit | 当前 SDK 编译、合成固定 UI 状态 | Intel 架构、正式签名安装包或其他版本 |
| NaturalLanguage / CryptoKit | 本机中文分词、哈希、合成边界和菜单 | 跨平台、完整布局回归 |
| Quick Look | 合成临时文书摘要与清理，绝不选择真实文件 | 其他格式、生产安装兼容性 |
| Spotlight | 仅合成元数据和本机孤立登记，不启动真实系统索引 | 实际 Spotlight 提交/检索/删除、用户搜索续接 |
| Speech | 固定元数据、UI 状态，不触发录音、在线转写或模型下载 | 实际可用语言资源和离线识别 |
| OCR、PDFKit、Foundation Models、MLX | 另行审查专用合成 fixture，按明确授权验证实际能力 | 未测格式/语言/模型、云端专测、正式发布 |

正式门禁仍由原托管工作流完成；配对性能、安装/卸载/跨架构、长测、发布收据和签名均不变。真实系统服务或资源不可用，标记未验证，不把模拟结果说成实际能力通过。

## 推荐持久方案（需另行选择，不在本 PR 中创建或迁移）

1. 公共源码仓保持 hosted。受保护的私有控制仓或独立可信本机调度器只接收可信审核员从云端完成源码审查的、固定 SHA 的请求；绝不从公开 PR 事件直接接受命令、workflow、构建脚本或任意 URL。支持按审核后自动调度，不要求每次用户重复点确认；审核失败即停止。私有控制仓及专用无生产数据账户/隔离 VM 是更强边界，但若用户暂不愿采用，继续维持逐次固定源补充验证，而不要声称公开仓库长期自托管安全。
2. 审核员确认候选完整 40 位 commit、准确 diff、fixture 入口及所有传递依赖，检查是否读取非合成资源、执行外部程序、联网或改变系统服务。仅下载指定 HTTPS raw 源、禁止重定向/不受信 URL、校验 Git blob 及独立 SHA-256。**批准的 manifest SHA-256 独立持有在可信控制面，不能从候选仓库、候选包或其工作流自取。** 不给输入任意命令行、任意路径或任意工具选择能力。签发软件的私钥不用于这套审核。
3. 每个任务一次性独立 staging（权限 0700、文件 0600、临时 HOME/CFFIXED_USER_HOME/TMPDIR），仅允许规定源码两个目录及文件；不打开真实文书、签名目录、钥匙串、办公 App 容器、浏览器、SSH/Git 凭证。工具链和 SDK 使用已知固定路径；不把宿主 HOME、环境变量、credential store 等带入子进程。
4. **先验证，再运行**。可信启动器校验同一不可变 bundle（见下），将每个 profile 映射为编译器固定 argv 和现有合成 fixture 的固定 argv，而不是执行候选中的任意脚本。编译和运行均在 deny-by-default OS/VM 隔离中，禁止网络、非允许系统 API/IPC、真实目录、签发/生产安装、麦克风和模型下载；只允许需要的系统 SDK/框架、固定测试文件和隔离临时写入。隔离失败、权限拒绝或服务不可用时停止，不去掉沙盒重试。临时 HOME 或 macOS sandbox-exec 单独不等同于 VM 隔离，不能抵挡同帐号恶意并发修改；共享生产账户不适合长期通用 runner。
5. 控制面固定运行身份、只读权限和明确 profile；真实服务专测需单独授权，独立随机域，不查询清除全局 Spotlight；同一主机运行限制 UI 并发为 1、控制总内存和磁盘、拒绝大权重及额外下载。仅返回固定阶段、候选 commit、manifest SHA、profile、固定 PASS/FAIL/SKIP 与耗时，不上传原日志、环境、本机路径、文书或私钥。清理合成临时数据，固定时间上限；不重试不可用功能直至降低隔离。不将本机结果写成正式发布 receipt。

## 已实现的离线验证器（不执行代码）

`tools/apple-review-manifest.py` 是可信启动器前的独立只读输入检查，不是启动器、不是签名认证系统，也不证明源码安全。schema 1 固定 ASCII canonical JSON（键排序、紧凑分隔符、尾随换行）：`schema`, `repository`, `commit`, `profile`, `files`。文件列表按 profile 固定顺序，每项仅 `path`, `size`, `sha256`, `git_blob`。支持五种精确的双源码组合；不允许任何脚本、工作流、命令、任意路径、额外文件、符号链接、硬链接或公共权限。摘要从独立审核的实际字节生成，不以本地修改重新批准。

在可信隔离 scratch 内、从外部批准 SHA 传入（示例占位，不是可运行授权）：

```sh
python3 -IB tools/apple-review-manifest.py \
  --manifest <reviewed-manifest.json> --approved-sha <externally-approved-64-hex> \
  --commit <reviewed-40-hex> --profile spotlight-metadata \
  --source-root <isolated-source-root>
```

输出仅 `reviewed-source-verification-only`，固定 `execution_verified:false`。不能据此声称编译、排版、UI 或真实系统服务已通过；可信启动器、安全隔离及实际 Mac 证明需要进一步部署和验证。不要用来自候选仓库的同名验证器脚本来验证该候选；只执行控制面固定审核版本。核验后的文件应保持在独占 staging 目录，并在执行前重新复核；本工具不承诺抵御同一 UID 恶意并发改写。

合成验证：`python3 -IB tests/apple-review-manifest-test.py`。不联网、不触发 workflow、不读生产文档，不改变原签名与发布规则。
