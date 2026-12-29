# Mac 预览版中的本机逐字续写

## 体验

苹果芯片、macOS 26 或更新版本可使用单独的预览程序。其标识为 `com.xxtx.letter-assistant.preview`。不需要卸载标准版。程序不附带模型，沿用用户已准备且通过校验的 Qwen3 1.7B 四位权重及本机运行时。

1. 在工具栏点「逐字续写」，或选择「编辑 → 写作辅助 → 启用 Qwen3 逐字续写…」。旧的实验行内补全若正在使用，先关闭它。
2. 阅读说明，点「本次启用」。等工具栏显示「续写已开」。初次装载及文件核验另计时间。模型缺失或不符合清单时可以继续手动编辑。
3. 在联系函主题、标题或者正文末尾，用系统拼音输入「关于本次检修，我」，逐次输入「们」「将」「继续」「核对」。只有标了 AI 的词来自这条模型通道。手工确认前，续写仅供查看。按 Tab 采纳当前灰字，按 ⌥↓ 选择其他项，按 Esc 收起。采纳后可用 ⌘Z 撤销。
4. 独立正文和分栏也使用这一开关。试着切换到下一段、移动光标、取消组词，再返回输入。另点「续写已开」即可关闭。关闭窗口或闲置五分钟也会结束本次授权。

模型只能看到文种、标题或正文的字段标记、本行光标前至多 120 个 UTF-16 单元，以及无法反推出稿件的会话标识。删除、光标移动、换稿和取消均会让旧提示失效。光标右侧同一行仍有字、选区非空、拼音没有上屏、失焦、含敏感信息等情形会抑制请求。词库的跨段检索独立运作。请核对每一条 AI 续写。敏感内容和事实性断言有多层检查，仍无法保证语义全部正确。

## 实现与回退

- 只有显式设置 `LETTER_PREVIEW=1` 的 Mac 构建包含 `continuation.py`。标准构建不显示该入口，不改原来的候选选择协议。直接退出预览版即可停止试用。没有变更文档或数据库格式。
- 输入确认后先绘制原有的本地提示。模型直接计算下一个词元，也会考虑已输入片段可能是一个较长词元的开头。保留已经显示的 Tab 目标，给不同的模型备选加标记。已有列表展开时不会重新排列。重复候选仍显示初始来源。
- 模型进程复用已提交文本的最长相同词元前缀。最多保留两个边界的紧凑分数，生成的候选从不作为下一次输入。变更文稿、字段、文种或语言时新建作用域。空闲约 15 秒清除文本缓存。只运行一个请求并保留最新的一个待处理请求。旧结果在接收与显示时重新核验。
- 直接预测在本机离线执行，不向模型传入参考续文和候选表。测试用的文本、记录和驱动器不装进应用。

## 首个字的预计算

仅在用户同意后，模型初始化时准备「工作联系函」的主题和正文两个固定标签，不读取任何稿件。两个标签都按实际分词计算。第一次请求只能接走一个完全匹配的标签，其余立即释放。若换文种、分词跨越分隔符、取消或者空闲过期，按冷启动方式计算。预计算的标签不计入同稿输入复用次数。已有稿件的缓存仍随范围改变而清空。

在 Metal 下，每个公共标签只取模型自身排名靠前的四个单字起点。两个标签共享起点集合，各自计算下一步，合计最多 16 次，只保留每个起点的前八个词元编号。预计算不读取标题、正文、剪贴板或正在组词的内容，不会在闲置时循环运行。即使已预计算，仍须等用户确认上屏，核对标签、完整分词和字面值，再经过原有输出筛查。首批返回后仍要用实际已提交的词元推进同稿缓存。撤销或重算不一致时丢掉这次分支，不追加新词。首个输入未匹配或超过缓存期限时须走实际推理，不能把少数命中的用时套用于全部输入。

在下节同一隔离客机、同一离线环境下，把命令里的 `continuation_eval.py` 分别换成 `first_input.py` 和 `first_input.py --check-boundaries`，每条命令写入单独的 JSON 文件。对照时复制完全相同的测试脚本至参考提交的相同相对路径，无须改动参考实现。

- 首条回复对照仅使用四个合成汉字、两个字段。每次清空状态，完成预计算后默认停留 850 毫秒，模拟准备输入的时间。对比停顿后的响应可给两版都追加 `--pause-ms 1310` 或 `--pause-ms 1950`，两版必须相同。记录首批建议返回测试进程的用时、模型初始化和准备耗时、进程 CPU 时间与峰值驻留内存、模型活动内存增量、候选有序摘要。等待时间不计入模型首条回复。对照两版时必须同时核对字段、题号和摘要。小样本不能代替应用窗口计时。
- 边界检查逐次输入、删改、跨过 16 和 32 个词元，对照每次重新计算后的首批建议和最终顺序。两者都必须完全相同。

## 独立复核

在受审的 Apple Silicon PR 虚拟机串行操作，使用前台已登录的空白账号与合成数据。先确认发布机、其他作业及用户桌面未被占用。不要在发布机、宿主机桌面或云端 Mac 尝试。通过现有项目流程核验本机运行时和权重，禁止用其他模型代替。托管的 Ubuntu 回归只运行无模型的合成检查。

在权限为 0700 的 `/private/tmp/letter-Q3-preview.XXXXXXXX` 目录下放入受审的 `code/`，并把已核验的运行时和模型目录放在独立的 `runtime/` 下。以下命令只用于该客机内的合成测试。模型对照在独立目录运行，生成结果只留在本地。标准构建仍沿用原流程。

```sh
set -eu
umask 077
d="$PWD/runtime"
t="code/tests/mac-perf/generation"
node "$t/rules.cjs" --preview > rules.ndjson
env -i HOME="$d" PATH="/usr/bin:/bin" HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 \
  DO_NOT_TRACK=1 HF_HUB_DISABLE_TELEMETRY=1 TOKENIZERS_PARALLELISM=false \
  /usr/bin/sandbox-exec -p '(version 1) (allow default) (deny network*)' \
  "$d/.letter-qwen-runtime-3.12.16-20261215/python/bin/python3.12" -I -B \
  "$t/continuation_eval.py" --model-dir "$d/.letter-qwen3-model" > direct.ndjson
python3 -IB "$t/score_continuation.py" rules.ndjson direct.ndjson
```

以同一组 16 份虚构材料第 5、6、7、8 个字后的位置对照。评分工具检查同一版本、重复或缺失样本、缓存隔离及两路候选顺序。首选、前三、全部候选均按参考的下一个字计算。完整后缀另计。合并排序只作估计，无法代替用户采纳率。首个有效候选时间从 Python 收到处理任务开始。界面显示时间必须用下面的实窗测量。CPU 和峰值常驻内存仅统计这个进程。

窗口复核使用装好项目构建依赖的同一台空闲客机。目录名称中八位后缀由系统随机生成。以下步骤另建测试副本，使用临时网页数据存储和上面的独立运行时。启动时明确设置简体拼音，结束时恢复输入源。仅在该测试窗口内发送合成按键。

```sh
mkdir -p build cache home
work="$PWD"
(cd code && HOME="$work/home" TMPDIR="$work/build/" LETTER_PREVIEW=1 bash packaging/macos.sh) > compile.log 2>&1
python3 -IB "$t/prepare_preview.py" check1
cd check1
for topic in body title sheet split sequence; do
  test ! -e events.txt
  /usr/bin/open -n -W "$PWD/Probe.app" --args "$topic" --guest-test
  grep -Fx "PASS private preview $topic" events.txt
  mv events.txt "$topic.txt"
done
```

在同一客机内用 `opening` 从空白正文输入完整拼音 `guanyu` 并确认「关于」，走不能直接命中单字预计算的路径。分别核对显示、Tab、撤销和草稿，不要只报告命中的样本。

运行 `phrases-body`、`phrases-sheet`、`phrases-split`，可检查原位、独立和分栏正文的短语排序。它们使用原生控件提交合成文字，核对画面、Esc、Tab、撤销、预览和草稿，模型请求数必须为零。这三项单列，不计入拼音或模型测量。

### 用系统拼音检查跨段引用

在同一授权隔离客机上单独运行这三项。沿用上面的专用空目录，每项都要求进程正常退出、输入源恢复、两次确认和两张当前窗口截图。若已做过其他检查，先将上一项的记录归档。

```sh
set -eu
for editor in body sheet split; do
  topic="reference-$editor"
  test ! -e events.txt
  test ! -e "$topic.txt"
  test ! -e "$topic-1.png"
  test ! -e "$topic-2.png"
  /usr/bin/open -n -W "$PWD/Probe.app" --args "$topic" --guest-test
  grep -Fx "PASS previous input source restored" events.txt
  grep -Fx "PASS $editor SCIM 2 commits, 3 current-line requests including seed, reference Esc Tab undo" events.txt
  grep -Fx "PASS private preview $topic" events.txt
  test "$(grep -c "^REFERENCE $editor commit=" events.txt)" -eq 2
  test -s "$topic-1.png"
  test -s "$topic-2.png"
  mv events.txt "$topic.txt"
done
```

上一段「档案中有消防水泵运行记录。」与下一段开头「请先调取」分两次由控件提交。先输入 `xiao` 后按 Esc，再用系统简体拼音输入 `xiaofang` 和 `shuibeng`，分别按空格确认。选字不符时保留失败记录，禁止代填。未上屏的文字不得进入模型、草稿和预览。第一次确认后应出现「水泵运行记录」，按 Esc 保留原文。第二次确认后按 Tab 仅补「运行记录」，⌘Z 一次还原。校验每步光标、正文、预览和本地草稿。

跨段名称来自本地上下文。模型只接收当前行的三次已确认前缀，包含开头的一次。每次拼音确认分别记录按键到观察到上屏的时间和上屏到观察到本地提示绘制的时间，单位为微秒。模型自身计时由 `STAGE` 另记。此处的两次输入不用于估算总体的 P95。

`Probe.app` 专用于测量，不能交付。主应用使用构建日志末行指向的未注入程序。窗口记录分别检查首次确认、连续确认、未上屏的组词、原生选择、草稿、预览及撤销。跨段词库用例和快速连续输入使用原生控件提交，单独统计。还需对分发文件单独解压、复核应用标识及程序签名、启动、正常退出。
