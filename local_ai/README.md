# Qwen2.5 / Qwen3 本地审阅伴侣（开发预览）

这是工作联系函助手的 **可选设备端模型候选**，与原生 Apple Foundation Models 使用相同的三种任务：润色、摘要、拟定标题。本候选同时提供原生 App 菜单和独立 JSON 命令行提供者。在「编辑 → 本地 AI 审阅…」选择 Qwen2.5 或 Qwen3，模型文件与运行时由本人主动安装；原文只读、生成后手动复制，不改变原有默认排版或发布流程。仅将小体积脚本、清单及依赖锁纳入 Mac 签名资源；模型及运行时不会打包。真实模型推理与跨架构验收仍未完成，不是正式发行能力。

## 模型和验证

| 显式模型参数 | 固定上游模型 | revision | 文件合计 |
| --- | --- | --- | --- |
| `qwen25`（推荐先试） | [Qwen2.5-1.5B-Instruct-4bit](https://huggingface.co/mlx-community/Qwen2.5-1.5B-Instruct-4bit) | `8b403126fc14f14cfc99bb4cfa72ecbc129ea677` | 880,169,797 B / 880 MB |
| `qwen3` | [Qwen3-1.7B-4bit](https://huggingface.co/mlx-community/Qwen3-1.7B-4bit) | `3b1b1768f8f8cf8351c712464f906e86c2b8269e` | 984,013,244 B / 984 MB |

两款均标示 Apache-2.0；每款九个必要文件。另需 Python/MLX 运行时、推理内存；首次导入需预留下载源和目标的双份空间。来源是 [Qwen2.5 固定 revision 元数据](https://huggingface.co/api/models/mlx-community/Qwen2.5-1.5B-Instruct-4bit/revision/8b403126fc14f14cfc99bb4cfa72ecbc129ea677?blobs=true) 及 [Qwen3 固定 revision 元数据](https://huggingface.co/api/models/mlx-community/Qwen3-1.7B-4bit/revision/3b1b1768f8f8cf8351c712464f906e86c2b8269e?blobs=true)。LFS 权重和 Qwen3 tokenizer 用 SHA-256 校验；普通 Git 文件按上游 Git blob SHA-1（含 blob header）及字节数校验。

- 权重、缓存、用户内容都不进入仓库。导入时从用户指定的本地目录只复制固定清单，暂存后复核，正式推理前再逐项读取并验证。拒绝缺失、不一致、直接符号链接及未列出的模型文件；不允许远程代码加载。

## 仅在用户主动选择时安装

要求 Apple Silicon Mac、macOS 14+、原生 arm64 Python 3.12、适配的 MLX 运行时及系统 `/usr/bin/sandbox-exec` 网络隔离工具。若该系统工具不可用，App 中 Qwen 功能暂不可用，不会绕过。下列首次安装会联网下载依赖及模型；**非应用后台执行**。使用自有目录，系统 Python 无需修改。已为该指定平台解析并下载 40 个官方 PyPI wheel，按实际 wheel SHA-256 锁定；Darwin 依赖关系静态复核通过。正式发行前仍需许可/SBOM/版本安全及实机安装复核。Apple 原生 MLX Swift 若直接链接到现有 swiftc 原生构建，需明确 SwiftPM 包、Metal shader、签名、Intel 与旧系统回退等约束，故本预览不将其打入应用。

在仓库根目录选择一款模型安装。以下以体积更小、非思考模式的 Qwen2.5 为例：

```sh
python3.12 -m venv "$HOME/.letter-qwen-env"
"$HOME/.letter-qwen-env/bin/python" -m pip install --require-hashes --only-binary=:all: -r local_ai/requirements-macos-arm64-py312.txt
"$HOME/.letter-qwen-env/bin/hf" download mlx-community/Qwen2.5-1.5B-Instruct-4bit \
  --revision 8b403126fc14f14cfc99bb4cfa72ecbc129ea677 \
  --include 'added_tokens.json' 'config.json' 'merges.txt' 'model.safetensors' \
    'model.safetensors.index.json' 'special_tokens_map.json' 'tokenizer.json' \
    'tokenizer_config.json' 'vocab.json' \
  --local-dir "$HOME/.letter-qwen25-download"
"$HOME/.letter-qwen-env/bin/python" -B local_ai/qwen.py import --model qwen25 \
  --source "$HOME/.letter-qwen25-download" --model-dir "$HOME/.letter-qwen25-model"
```

如选择 Qwen3，将下载仓库和 revision 改为上表对应值，下载目录及目标目录换为独立的 Qwen3 路径，导入及审阅参数改成 `--model qwen3`；不得混用两款模型文件。

如果能从可信的离线介质取得相同 revision 文件，跳过 `hf download`，直接把对应文件所在目录作为 `--source`。导入失败不会删除现有模型。模型目录必须为用户独立管理的本地目录，不应与其他用户共享写权限。

## App 内使用（显式选择）

1. 安装后打开工作联系函助手，选中标题或正文内容，点击「编辑 → 本地 AI 审阅…」。
2. 选择 Apple Intelligence、Qwen2.5、Qwen3 之一，默认保持 Apple。无模型则提示安装，不会自动切换。
3. 选择润色、摘要或拟标题，明确点击「生成建议」。本机模型文件每次推理前进行哈希验证；Qwen 子进程由 macOS 网络拒绝规则隔离。
4. 只读查看并核对日期、金额、未审批等关键事实；如采纳，点「复制建议」后手动粘贴。系统通用剪贴板可能依照您自己的系统设置跨设备同步，和本地模型推理不同。取消会终止当前子进程，超时上限 180 秒。

## 单次本地审阅示例

先断网进一步确认无网络依赖（已安装模型及运行时后），示例不涉及真实业务资料：

```sh
/usr/bin/sandbox-exec -p '(version 1) (allow default) (deny network*)' \
  "$HOME/.letter-qwen-env/bin/python" -I -B local_ai/qwen.py review --model qwen25 \
  --model-dir "$HOME/.letter-qwen25-model" <<'JSON'
{"action":"polish","text":"示例事项拟于2026年12月25日办理，预计费用100.20元，现尚未审批。"}
JSON
```

输入为 UTF-8 JSON，只有 `action`（`polish`/`summary`/`title`）和 `text` 两项，最多 800 个 UTF-16 单元。输出为一行 JSON：

- 成功：`{"ok":true,"suggestion":"……"}`
- 失败：`{"ok":false,"error":"错误代码"}`，非零退出；不返回原文、路径、异常详情。

本地模型不具事实核验能力。不要直接用于签发、审批、修改文号、发函或法律结论。建议只读，使用者须核对日期、金额、名称及“尚未审批”等否定状态，再手工采纳。Ctrl-C 或结束本次本地进程取消，未完成结果不交付。不同模型不会自动切换。

Qwen2.5 使用原本的非思考聊天模板，Qwen3 显式关闭 thinking；最多 2048 tokens 总上下文、384 tokens 输出、1600 UTF-16 单元结果，单次独立会话。通过已验证本地模型路径、HF/Transformers 离线变量、遥测关闭及 Python 网络审计钩子拒绝联网；审计钩子并非原生第三方代码的 OS 沙箱；App 入口另要求固定 `sandbox-exec` profile 拒绝网络，直接 CLI 则请主动通过同一 profile 执行。运行时无内容日志、持久聊天记录、工具调用、HTTP 服务器或云端替代。用户主动在终端输入的文字可能被终端本身保存；处理真实文书应优先采用本候选的原生只读界面，不把文字放在 shell 参数中。

## 验证边界

`python3 -B tests/qwen_provider_test.py` 是合成的协议、文件哈希校验、模型专用模板参数、结果边界和拒绝网络单元测试。它不下载模型，不调用推理，也不证明真实模型准确性。新增专用托管 Apple Silicon 真实合成推理工作流（本开发 PR 自动选择 Qwen2.5，后续可手动调度任一款），在网络隔离下检验日期、金额及尚未审批状态；当前结果待 CI。实体设备仍需核实冷/暖速度、内存及操作体验。正式发行前须通过真实 MLX 推理回归，包含日期、金额、否定表达、未审批状态和安全退出。

MLX LM：[开源仓库](https://github.com/ml-explore/mlx-lm)；固定运行时：[PyPI 0.32.2](https://pypi.org/project/mlx-lm/0.32.2/)。
