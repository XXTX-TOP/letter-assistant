# Qwen2.5 / Qwen3 / DeepSeek 14B / Kimi Linear 本地审阅伴侣（开发预览）

这是工作联系函助手的 **可选设备端模型候选**，与原生 Apple Foundation Models 使用相同的三种任务：润色、摘要、拟定标题。本候选同时提供原生 App 菜单和独立 JSON 命令行提供者。在「编辑 → 本地 AI 审阅…」选择 Qwen2.5、Qwen3、DeepSeek 14B 或 Kimi Linear，模型文件与运行时由本人主动安装；原文只读、生成后手动复制，不改变原有默认排版或发布流程。仅将小体积脚本、清单及依赖锁纳入 Mac 签名资源；模型及运行时不会打包。真实模型推理与跨架构验收仍未完成，不是正式发行能力。

## 模型和验证

| 显式模型参数 | 固定上游模型 | revision | 文件合计 |
| --- | --- | --- | --- |
| `qwen25`（推荐先试） | [Qwen2.5-1.5B-Instruct-4bit](https://huggingface.co/mlx-community/Qwen2.5-1.5B-Instruct-4bit) | `8b403126fc14f14cfc99bb4cfa72ecbc129ea677` | 880,169,797 B / 880 MB |
| `qwen3` | [Qwen3-1.7B-4bit](https://huggingface.co/mlx-community/Qwen3-1.7B-4bit) | `3b1b1768f8f8cf8351c712464f906e86c2b8269e` | 984,013,244 B / 984 MB |
| `deepseek14`（实验） | [DeepSeek-R1-Distill-Qwen-14B-4bit](https://huggingface.co/mlx-community/DeepSeek-R1-Distill-Qwen-14B-4bit) | `b39611728ed604538a2a18212ce33b02f99d8de2` | 8,321,032,464 B / 8.32 GB |
| `kimilinear`（实验） | [Kimi-Linear-48B-A3B-Instruct-4bit](https://huggingface.co/mlx-community/Kimi-Linear-48B-A3B-Instruct-4bit) | `919175d75427f1c10cfc17e7254b53295edddf72` | 27,644,174,048 B / 27.64 GB |

前两款均标示 Apache-2.0；每款九个必要文件。另需 Python/MLX 运行时、推理内存；首次导入需预留下载源和目标的双份空间。来源是 [Qwen2.5 固定 revision 元数据](https://huggingface.co/api/models/mlx-community/Qwen2.5-1.5B-Instruct-4bit/revision/8b403126fc14f14cfc99bb4cfa72ecbc129ea677?blobs=true) 及 [Qwen3 固定 revision 元数据](https://huggingface.co/api/models/mlx-community/Qwen3-1.7B-4bit/revision/3b1b1768f8f8cf8351c712464f906e86c2b8269e?blobs=true)。LFS 权重和 Qwen3 tokenizer 用 SHA-256 校验；普通 Git 文件按上游 Git blob SHA-1（含 blob header）及字节数校验。

DeepSeek 的7个运行文件来自[固定 revision](https://huggingface.co/api/models/mlx-community/DeepSeek-R1-Distill-Qwen-14B-4bit/revision/b39611728ed604538a2a18212ce33b02f99d8de2?blobs=true)；两份权重、tokenizer为LFS SHA-256，其他为Git blob SHA-1。转换仓库卡片没有单列许可，注明其[DeepSeek上游MIT许可](https://huggingface.co/deepseek-ai/DeepSeek-R1-Distill-Qwen-14B/blob/1df8507178afcc1bef68cd8c393f61a886323761/LICENSE)及[Qwen2.5-14B的Apache-2.0许可](https://huggingface.co/Qwen/Qwen2.5-14B/blob/main/LICENSE)。本应用不重新分发模型权重。公开模型元数据和小配置已核，真实14B权重下载与推理仍须实机验证。

- 权重、缓存、用户内容都不进入仓库。导入时从用户指定的本地目录只复制固定清单，暂存后复核，正式推理前再逐项读取并验证。拒绝缺失、不一致、直接符号链接及未列出的模型文件；不允许远程代码加载。

Kimi Linear 的 [Moonshot AI 官方模型](https://huggingface.co/moonshotai/Kimi-Linear-48B-A3B-Instruct) 和 [MLX 社区转换固定元数据](https://huggingface.co/api/models/mlx-community/Kimi-Linear-48B-A3B-Instruct-4bit/revision/919175d75427f1c10cfc17e7254b53295edddf72?blobs=true) 均标示 MIT。使用13个固定数据文件（6片权重、词表及配置），权重与词表 SHA-256 取上游 LFS，普通小文件实际下载并核 Git blob、字节数及 SHA-256；不再分发模型。原转换附带自定义 Python，只下载清单所列数据，不下载或执行其 .py 文件。MLX-LM 0.32.2 已有 [内置 kimi_linear 架构](https://github.com/ml-explore/mlx-lm/blob/v0.32.2/mlx_lm/models/kimi_linear.py)，我们通过独立有界 byte-pair 适配器处理已校验词表与固定文本协议，复用已锁 regex，不添加生产依赖；许可证见 qwen.py 中原版权声明。云端独立 tiktoken 0.14.0 参考与真实2.8 MB词表310条合成样本逐token一致，专项测试另固定代表性golden ID。该证据不是48B实际推理。Kimi Linear 是48B总参/约3B激活的混合模型，不是巨型 Kimi K2/K3 的云端服务，不通过网络回退。

## 图形化安装与管理（无需终端）

要求 Apple Silicon Mac、macOS 14+ 和系统 `/usr/bin/sandbox-exec`。旧系统或不满足平台条件时原办公功能照常使用。

1. 打开菜单「编辑 → 本地 AI 模型管理…」，选择 Qwen2.5、Qwen3、DeepSeek 14B 或 Kimi Linear。
2. 直接从分行列表查看每款型号/体积及本地目录状态，选择后点击「下载所选模型」，确认网络下载。软件自动准备专用、独立的便携 CPython/MLX 运行环境（不用系统 Python、管理员密码或终端），随后下载所选模型的固定 revision 文件。安装阶段可见进度、可取消；Runtime 能共用，各款模型分别存储。
3. 本地已有指定版本模型时可用「导入本地目录」，只复制哈希匹配的固定文件；若运行环境缺失，明确确认后只联网准备运行环境。不会自动下载模型。
4. 「校验」逐个复核文件哈希；「删除所选模型」经二次确认仅删除所选型号。也可移除本应用独立运行环境并保留模型；系统及手动 Python 环境不变。
5. 点击标题或正文（最多800个UTF-16单元），或选中一段文字→「本地 AI 审阅…」→主动选择 Qwen2.5、Qwen3、DeepSeek 14B 或 Kimi Linear→生成建议。MLX 运行期间系统 sandbox 拒绝网络；原文不自动修改。

便携运行时来自 [Astral python-build-standalone 20261215 immutable release](https://github.com/astral-sh/python-build-standalone/releases/tag/20261215)，固定 CPython 3.12.16 Apple arm64、22,754,654 字节、SHA-256 `608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255`，实际下载校验及归档结构检查完成。40 个 CPython 3.12 arm64 wheel 固定版本/平台/哈希（82,048,035 B），pip require-hashes 校验。首次准备环境再安装 Qwen2.5 约 985 MB 网络流量，Qwen3 约 1.09 GB，DeepSeek 14B 约8.43 GB。DeepSeek要求至少32 GiB物理内存，安装前至少模型大小再留2 GiB（约10.5 GB可用空间）；Kimi Linear候选要求至少64 GiB物理内存，安装前模型大小外另留4 GiB（至少约32 GB空闲），运行占用与速度须实机测定，避免同时下载或运行多个大模型。运行时和模型不放入默认安装包。正式发行仍须实机运行、依赖许可/SBOM、版本安全和打包复核。

安装写入独立私有暂存目录，检查来源、大小、哈希；完整通过后才发布。同名目录不会覆盖。Qwen/DeepSeek 普通取消和错误会清理当前事务暂存；Kimi 特殊的大权重路径按下述规则保留可复核的分段暂存。若系统强制杀死应用可能保留未发布目录，不会被识别为可用模型。恢复可重新安装/删除明确选定的模型或独立运行时。旧手工安装 venv 保留兼容，不由管理器自动删除。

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

Qwen2.5 使用原本的非思考聊天模板，Qwen3 显式关闭 thinking；这两款上限仍为2048 tokens总上下文、384 tokens输出。DeepSeek实验模型使用已核实的R1模板前缀与非特殊`</think>` token，4096 tokens总上下文、1536 tokens生成（含思考）、300秒最长处理；只有完整自然停止且明确分隔出的最终文字才可进入原有关键字段检查，缺少分隔、重复标记、截断或控制符全部拒绝，思考内容不显示、不记录。所有模型仍限1600 UTF-16单元结果、单次独立会话。菜单可直接选择润色/摘要/拟标题，记住用户上次主动提交的型号和任务；一般审阅仍需点击生成，直接命令仅复用已明确操作过且仍可用的模型，不会自动切换。通过已验证本地模型路径、HF/Transformers 离线变量、遥测关闭及 Python 网络审计钩子拒绝联网；审计钩子并非原生第三方代码的 OS 沙箱；App 入口另要求固定 `sandbox-exec` profile 拒绝网络，直接 CLI 则请主动通过同一 profile 执行。运行时无内容日志、持久聊天记录、工具调用、HTTP 服务器或云端替代。用户主动在终端输入的文字可能被终端本身保存；处理真实文书应优先采用本候选的原生只读界面，不把文字放在 shell 参数中。

## 公文关键字段防护

Apple 及 Qwen 原生审阅使用预置中文任务提示：不新增或改变文号、日期、金额、比例、主体、房号、设备编号、否定与审批状态、责任边界；原文仅是非可信数据。润色要求识别出的数字类字段计数一致；摘要/拟标题可以省略，但不得引入新增字段。全角/半角文字先做兼容标准化，对已识别的日期、金额、比例、标识号等数字 token 及显式未审批、未完成、未整改、未销项、待核实状态进行本地确定性比较，不通过则拒绝展示结果。

该比较是保守的有限规则，不是实体识别或语义事实验证：不能保证中文数字、单位名称、设备与房号关联、责任归属或复杂否定等全部准确，可能拒绝部分合法重写。每条结果仍需人工核对，默认不修改原稿。测试包含数字/日期/金额/全半角、否定反转、明显提示注入、错误和取消样例。

## 验证边界

`python3 -B tests/qwen_provider_test.py` 和 `python3 -B tests/qwen_model_manager_test.py`、`node tests/local-ai-selection.cjs` 是合成的协议、安装清理、文件哈希校验、模型专用模板参数、结果边界和拒绝网络单元测试。它不下载模型，不调用推理，也不证明真实模型准确性。新增专用托管 Apple Silicon 便携运行时安装、模型管理器真实下载/验证及合成推理工作流（本开发 PR 自动选择 Qwen2.5，后续可手动调度Qwen两款；14B权重不会在共享CI自动下载），在网络隔离下检验日期、金额及尚未审批状态；当前结果待 CI。实体设备仍需核实冷/暖速度、内存及操作体验。正式发行前须通过真实 MLX 推理回归，包含日期、金额、否定表达、未审批状态和安全退出。

MLX LM：[开源仓库](https://github.com/ml-explore/mlx-lm)；固定运行时：[PyPI 0.32.2](https://pypi.org/project/mlx-lm/0.32.2/)。

### 本机语义补全实验
`completion.py` 是独立 opt-in 持久 worker，复用固定 Qwen3 manifest/runtime 和操作系统拒网 sandbox。通过一次核验和加载后 JSON Lines 单飞工作，最多120字当前已提交行尾，模型仅从 `completion_candidates.json` 的中性连接语候选选择索引或0弃答；短生成、1秒协作截止，Swift在1.5秒丢弃旧请求、5秒卡死退出，5分钟空闲释放。原文不会写入磁盘，日志不含输入/结果，不读其他文件、文号、台账；不会自动下载模型。原生菜单用户明确启用，必须与共享行内补全 controller 配合才提供 UI。合成协议测试不代表真实 Qwen3 推理速度或准确率；设备冷暖时间需要真实已安装模型单独测量。

组合验证：共享控制器固定候选集成后，先 `python3 build.py`，再在 GitHub hosted 或明确隔离的 cloud Chromium 运行 `node tests/semantic-completion-integration.cjs dist/LetterAssistant.html chrome`（在隔离 cloud fixture 中可显式用 `cloud-chromium`）。该真实编辑器测试使用合成原生桥，不代表真实模型推理。

2026-12-24 真实固定 Qwen3 合成设备复验：原先的提示让短后缀被当作独立表达，6项均返回合法0。提示改为展示最后28个已提交字符与候选拼接后的完整结果，并给出选择/弃答示例；仍只接受审核目录索引、严格自然终止及原有时间/取消/隐私门禁。用已核验的隔离模型与运行时副本、拒网/拒用户文件沙箱测试实际持久JSONL worker，14项预设合成结果符合（8项清晰表达选中，包括2项多候选；4项模糊或无关弃答，2项敏感前缀无候选）。设备冷启动约1.218秒、首请求0.614秒、暖明确请求0.129–0.183秒、暖宽泛请求0.260–0.285秒。此为小样本设备实测，不是完整自由续写能力或所有设备的性能保证；多义语境仍可能不选或选择通用候选。

### 可选生成式短续写（第二阶段）
用户一次性全局偏好控制，默认关闭；必须另有已显式启用的本机AI会话。原词库和39条审核目录完整保留，只有无已有候选并且已写行最后是明确建议/请求语气、前情唯一主题及注入/数字/私密检查通过时才走 `mode=compose`。同一已核验Qwen3模型实例生成真正的短后缀（最多32生成token、3–24中文字符），而非返回目录索引；Python与原生从同一签名 `completion_grammar.json` 读取9主题的审核中性词组，分别检查可选前导语/副词+主题动词+对象+句号（可选同组第二分句）。开放的是组合表达能力，非任意文稿续写。模糊、多主题、模型弃答、超时、非EOS、未知输出或用户取消不显示；原1秒协作截止/1.5秒前端拒绝/5秒进程保护、网络及资源隔离和原文采纳门禁不变。

真实固定 Qwen3 设备合成测试（已核验隔离模型副本，系统拒网并拒读用户目录）：12 项中 8 项明确主题进入生成，7 项返回通过组合门禁且均非原39条短语后缀（7/8＝87.5%），1 项资料主题弃答/输出门禁拒绝，0 项超时；4 项多主题/无主题/注入/数字请求先验拒绝。冷ready 1.519s，首生成0.708s，暖有效生成0.177–0.237s，正常退出。输出示例为“结合实际情况排查现场情况。”“结合实际情况细化工作安排。”“结合实际情况核对实际需求。”“结合实际情况协调相关事项。”（全为预设合成场景）。模型偏好同一中性前导词，语义表达仍有限；不要视为自由续写或所有设备/文本的准确率保证。

### 有界多句上下文与专业主题排序
独立的 `mode=context` 在旧固定目录无候选且用户启用生成式短续写时使用。编辑器只截当前光标左侧最多240 UTF-16单元，适用的当前已提交行最多120单元；扩展的最近三句话经本机原生投影后，worker仅接收公开词组 `hints` 和已写合法动作 `used`，不接收原前文或光标右侧。四类工程主题（渗漏排水、供配电、电梯、消防）与原九类共用签名词组。按已出现主题信号缩至最多3个适配动作供Qwen选择；原生和Python分别拒绝授权词组之外的候选、非明确主题、已写对象（即便换同义动词）、私密标记、数字、注入、超时和旧回复。旧单句生成及固定词级候选路径不变。不是自由续写或工程事实判断。

2026-12-24 固定真实Qwen3隔离测试（拒网、拒读用户目录，已核验模型副本）：同一当前短语“有关事项，敬请”，不同前文公开线索分别选出“核实排水情况。”“检查配电设施。”“核实设备状态。”“核实联动情况。”“核对有关资料。”；已写对象的三项选取不同对象，8项合成有效/8，4项歧义、未知、注入、含数字先验拒绝，0超时。ready1.286秒、首0.657秒、暖0.129–0.184秒，正常退出。小样本只证明受控上下文模式真实工作，不能外推准确率。初版自由组合提示只3/8通过，模型曾把排水示例错误用于其他主题；候选方案是为避免此缺陷，而不是放宽词组门禁。

与共享控制器合流时，在 `src/inline-completion.js` 的 semantic `schedule` 中，将构造 `{kind,prefix}` 的一行改为 `const context=globalThis.letterSemanticCompletion?.contextFor?.(s.kind,s.prefix,s.value.slice(Math.max(0,s.pos-240),s.pos))??Object.freeze({kind:s.kind,prefix:s.prefix});`。此候选基于#53，未复制独立#51/#52/#54控制器；合流后必须重跑 `tests/semantic-completion-integration.cjs`（包括中间行右侧隔离、实际Tab、私密前文拒绝）。

Kimi Linear 使用一次性本地 MLX `generate_step`，4096 token 总上下文、最多512生成 token，接受[EOS]/im_end才返回、拒绝保留/工具调用 token、截断和无效UTF-8，并复用公文关键字段检查与原生网络隔离。文稿审阅入口只支持润色、摘要和拟标题。单独的只读入口可做功能分类，结果须通过固定选项检查。禁止任意工具调用，不自动写入文档。正式发行还需真实完整27.64GB权重、macOS设备内存和推理质量验收；本候选不会自动下载或改当前用户模型。

### Kimi 大文件断点续传（候选）

六片 LFS 权重共 826 个最多 32 MiB 的顺序分段；同一时间仅一个 Kimi 固定版本工作者持有独占文件锁。小型配置和词表继续使用原 HTTPS 下载、逐文件 SHA-256 校验。每段严格验证受信 HTTPS 重定向、206、Content-Range 的起止及总长、Content-Length、identity 编码；短读、超时、连接重置和特定暂时性 HTTP 错误最多四次有限重试。忽略 Range、身份/范围不正确、哈希不符直接拒绝，不能发布。每个整段写入 fsync 后记录本段 SHA-256、固定 repository/revision/文件名/长度和段大小，原子更新 checkpoint。软件被强制退出时，仅截断未记录的尾部；重启重新读取、校验每个完成段，不信任仅记录的进度数值。最终逐文件官方 SHA-256 和精确13文件目录校验仍是必须门槛；验证完整后独占原子发布、不覆盖现有模型。

暂时网络故障耗尽重试后自动暂停（不是后台下载），用户主动再次确认「继续下载所选模型」才恢复；手动取消亦保留完成分段。原生管理器可明确确认清除 Kimi 未完成下载，不删除已安装模型、其他模型和文稿；清除仅在已存在独立运行时且同一独占锁可获得时执行。异常目录、符号链接或未知文件拒绝清除。安装前需64 GiB物理内存；首次26.0 GiB左右权重空间外保留4 GiB（实际27.644GB+4GiB=31.94GB，不含首次运行时展开）；续传按剩余待写入空间检查。27GB真实下载、实际 Metal 运行和最终模型输出仍未验证；仅合成分段/断网/取消/篡改/清除测试，不能视为已安装或可生产使用。
