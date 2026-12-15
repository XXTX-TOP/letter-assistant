# Apple 芯片协作复验

安装启动与协议检查有各自的结果。优先使用已有的 GitHub 运行记录，查看记录不会重新排队，不启动桌面程序。

## 复核已有记录

使用已经登录的 GitHub CLI 在命令行读取一次运行。示例复核的是协作分支的指定提交。换版本时同时指定目标运行编号、分支和完整提交。旧提交的通过记录不能证明新提交已经通过。

```sh
GH_PROMPT_DISABLED=1 gh run view 49567026312 --attempt 2 \
  --repo XXTX-TOP/letter-assistant \
  --json databaseId,headSha,headBranch,workflowName,attempt,url,jobs |
python3 -B tests/peer-apple.py report --run 49567026312 \
  --branch codex/lan-live-1215 --commit 966b15afd1dc6ed2e97c841eccb6de408ef1185b
```

- 仅查协议时给 `report` 添加 `--only protocol`。只看安装时用 `--only install`。省略时两项都须通过。
- 已保存这份 JSON 时，可从文件重定向到 `report`，无需联网。离线复核检查记录的一致性，数据来源由 GitHub 运行链接核对。
- 退出码 0 表示所选任务和必需步骤均完成并成功。1 表示没有成功证据，包括尚未完成、被取消、被跳过、缺少任务或必需步骤。2 表示输入错误或与目标运行不符。不要把一项成功解释成两项成功。
- 首次 [运行记录](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49567026312/attempts/1)中，两项 Apple 芯片任务均已取消，执行步骤为空。GitHub 检查注记报告托管机资源不足。将上例的 `--attempt 2` 改成 `--attempt 1` 应得到退出码 1。
- 同一提交复跑的 [协议检查](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49567026312/job/152636633520)和[安装启动](https://github.com/XXTX-TOP/letter-assistant/actions/runs/49567026312/job/152636632849)均通过。该记录来自已有的工作流，对新增入口本身只做了记录复核与本机拒绝执行检查。

## 需要重新执行单项时

仅供现有托管任务的负责人选用。入口不会创建工作流、调度新机器、改动签名、上传或发布。不要在个人 Mac 上运行安装或协议检查。独立托管环境暂不可用时保留任务链接并标为待验。

| 入口 | 前置条件和范围 |
|---|---|
| `python3 -B tests/peer-apple.py protocol` | 已检出对应提交的 GitHub 托管 Apple 芯片 Mac，有 Node 和与 `collab/go.mod` 相容的 Go 工具链。仅生成合成样本，运行 `go vet` 及协议测试，无需安装桌面软件。 |
| `python3 -B tests/peer-apple.py install` | 在全新托管机的协作预览构建完成后执行。需要同一提交的唯一 ARM64 协作预览包、构建时生成的界面和原有 `tests/peer-installed-mac.sh`。委托原脚本检查签名、架构、安装、启动和启用协作前的状态。没有预览构建目标的分支应标待验。 |

两种执行入口都先验证托管环境、目标架构与实际检出的提交。原工作流仍是正式的托管运行记录入口。操作系统的中文输入、两台真实电脑间的网络与文稿联调另计。
