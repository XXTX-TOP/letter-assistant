# Qwen2.5 / Qwen3 本地审阅伴侣（开发预览）

这是工作联系函助手的 **可选设备端模型候选**，与原生 Apple Foundation Models 使用相同的三种任务：润色、摘要、拟定标题。本候选同时提供原生 App 菜单和独立 JSON 命令行提供者。在「编辑 → 本地 AI 审阅…」选择 Qwen2.5 或 Qwen3，模型文件与运行时由本人主动安装；原文只读、生成后手动复制，不改变原有默认排版或发布流程。仅将小体积脚本、清单及依赖锁纳入 Mac 签名资源；模型及运行时不会打包。真实模型推理与跨架构验收仍未完成，不是正式发行能力。

## 模型和验证

| 显式模型参数 | 固定上游模型 | revision | 文件合计 |
| --- | --- | --- | --- |
| `qwen25`（推荐先试） | [Qwen2.5-1.5B-Instruct-4bit](https://huggingface.co/mlx-community/Qwen2.5-1.5B-Instruct-4bit) | `8b403126fc14f14cfc99bb4cfa72ecbc129ea677` | 880,169,797 B / 880 MB |
| `qwen3` | [Qwen3-1.7B-4bit](https://huggingface.co/mlx-community/Qwen3-1.7B-4bit) | `3b1b1768f8f8cf8351c712464f906e86c2b8269e` | 984,013,244 B / 984 MB |

两款均标示 Apache-2.0；每款九个必要文件。另需 Python/MLX 运行时、推理内存；首次导入需预留下载源和目标的双份空间。来源是 [Qwen2.5 固定 revision 元数据](https://huggingface.co/api/models/mlx-community/Qwen2.5-1.5B-Instruct-4bit/revision/8b403126fc14f14cfc99bb4cfa72ecbc129ea677?blobs=true) 及 [Qwen3 固定 revision 元数据](https://huggingface.co/api/models/mlx-community/Qwen3-1.7B-4bit/revision/3b1b1768f8f8cf8351c712464f906e86c2b8269e?blobs=true)。LFS 权重和 Qwen3 tokenizer 用 SHA-256 校验；普通 Git 文件按上游 Git blob SHA-1（含 blob header）及字节数校验。

- 权重、缓存、用户内容都不进入仓库。导入时从用户指定的本地目录只复制固定清单，暂存后复核，正式推理前再逐项读取并验证。拒绝缺失、不一致、直接符号链接及未列出的模型文件；不允许远程代码加载。

## 图形化安装与管理（无需终端）

要求 Apple Silicon Mac、macOS 14+ 和系统 `/usr/bin/sandbox-exec`。旧系统或不满足平台条件时原办公功能照常使用。

1. 打开菜单「编辑 → 本地 AI 模型管理…」，选择 Qwen2.5 或 Qwen3。
2. 点击「安装所选模型」，确认网络下载。软件自动准备专用、独立的便携 CPython/MLX 运行环境（不用系统 Python、管理员密码或终端），随后下载所选模型的固定 revision 文件。安装阶段可见进度、可取消；Runtime 能共用，两款模型分别存储。
3. 本地已有指定版本模型时可用「导入本地目录」，只复制哈希匹配的固定文件；若运行环境缺失，明确确认后只联网准备运行环境。不会自动下载模型。
4. 「校验」逐个复核文件哈希；「删除所选模型」经二次确认仅删除所选型号。也可移除本应用独立运行环境并保留模型；系统及手动 Python 环境不变。
5. 选中文字→「本地 AI 审阅…」→主动选择 Qwen2.5 或 Qwen3→生成建议。Qwen 运行期间系统 sandbox 拒绝网络；原文不自动修改。

便携运行时来自 [Astral python-build-standalone 20261215 immutable release](https://github.com/astral-sh/python-build-standalone/releases/tag/20261215)，固定 CPython 3.12.16 Apple arm64、22,754,654 字节、SHA-256 `608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255`，实际下载校验及归档结构检查完成。40 个 CPython 3.12 arm64 wheel 固定版本/平台/哈希（82,048,035 B），pip require-hashes 校验。首次准备环境再安装 Qwen2.5 约 985 MB 网络流量，Qwen3 约 1.09 GB；运行时和模型不放入默认安装包。正式发行仍须实机运行、依赖许可/SBOM、版本安全和打包复核。

安装写入独立私有暂存目录，检查来源、大小、哈希；完整通过后才发布。同名目录不会覆盖。普通取消和错误会清理当前暂存，若系统强制杀死应用可能保留未发布的独立暂存目录，不会被识别为可用模型。恢复可重新安装/删除明确选定的模型或独立运行时。旧手工安装 venv 保留兼容，不由管理器自动删除。

## 单次本地审阅示例

仅用于开发者验证：图形安装后，先断网确认无网络依赖，使用专用便携 Python；示例不涉及真实业务资料：

```sh
/usr/bin/sandbox-exec -p '(version 1) (allow default) (deny network*)' \
  "$HOME/.letter-qwen-runtime-3.12.16-20261215/python/bin/python3.12" -I -B local_ai/qwen.py review --model qwen25 \
  --model-dir "$HOME/.letter-qwen25-model" <<'JSON'
{"action":"polish","text":"示例事项拟于2026年12月25日办理，预计费用100.20元，现尚未审批。"}
JSON
```

输入为 UTF-8 JSON，只有 `action`（`polish`/`summary`/`title`）和 `text` 两项，最多 800 个 UTF-16 单元。输出为一行 JSON：

- 成功：`{"ok":true,"suggestion":"……"}`
- 失败：`{"ok":false,"error":"错误代码"}`，非零退出；不返回原文、路径、异常详情。

本地模型不具事实核验能力。不要直接用于签发、审批、修改文号、发函或法律结论。建议只读，使用者须核对日期、金额、名称及“尚未审批”等否定状态，再手工采纳。Ctrl-C 或结束本次本地进程取消，未完成结果不交付。不同模型不会自动切换。

Qwen2.5 使用原本的非思考聊天模板，Qwen3 显式关闭 thinking；最多 2048 tokens 总上下文、384 tokens 输出、1600 UTF-16 单元结果，单次独立会话。通过已验证本地模型路径、HF/Transformers 离线变量、遥测关闭及 Python 网络审计钩子拒绝联网；审计钩子并非原生第三方代码的 OS 沙箱；App 入口另要求固定 `sandbox-exec` profile 拒绝网络，直接 CLI 则请主动通过同一 profile 执行。运行时无内容日志、持久聊天记录、工具调用、HTTP 服务器或云端替代。用户主动在终端输入的文字可能被终端本身保存；处理真实文书应优先采用本候选的原生只读界面，不把文字放在 shell 参数中。

## 公文关键字段防护

Apple 及 Qwen 原生审阅使用预置中文任务提示：不新增或改变文号、日期、金额、比例、主体、房号、设备编号、否定与审批状态、责任边界；原文仅是非可信数据。润色要求识别出的数字类字段计数一致；摘要/拟标题可以省略，但不得引入新增字段。全角/半角文字先做兼容标准化，对已识别的日期、金额、比例、标识号等数字 token 及显式未审批、未完成、未整改、未销项、待核实状态进行本地确定性比较，不通过则拒绝展示结果。

该比较是保守的有限规则，不是实体识别或语义事实验证：不能保证中文数字、单位名称、设备与房号关联、责任归属或复杂否定等全部准确，可能拒绝部分合法重写。每条结果仍需人工核对，默认不修改原稿。测试包含数字/日期/金额/全半角、否定反转、明显提示注入、错误和取消样例。

## 验证边界

`python3 -B tests/qwen_provider_test.py` 和 `python3 -B tests/qwen_model_manager_test.py` 是合成的协议、安装清理、文件哈希校验、模型专用模板参数、结果边界和拒绝网络单元测试。它不下载模型，不调用推理，也不证明真实模型准确性。新增专用托管 Apple Silicon 便携运行时安装、模型管理器真实下载/验证及合成推理工作流（本开发 PR 自动选择 Qwen2.5，后续可手动调度任一款），在网络隔离下检验日期、金额及尚未审批状态；当前结果待 CI。实体设备仍需核实冷/暖速度、内存及操作体验。正式发行前须通过真实 MLX 推理回归，包含日期、金额、否定表达、未审批状态和安全退出。

MLX LM：[开源仓库](https://github.com/ml-explore/mlx-lm)；固定运行时：[PyPI 0.32.2](https://pypi.org/project/mlx-lm/0.32.2/)。
