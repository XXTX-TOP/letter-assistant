# 在隔离的苹果芯片测试机上对照本地逐字预测

下面介绍独立对照条。进入预览应用的模型通道及其分开计时的方法见[原生窗口逐字续写](PREVIEW.md)。

这里只运行合成输入。正式应用不会载入这里的文件、模型或测试条。对照用的建议不参与 Tab、写入、自动保存和导出。对照条与编辑器自己的候选分开显示。

## 准备与边界

- 仅在已授权、空闲、前台已登录的 PR 测试虚拟机上串行操作，macOS 26 或更新版本。使用专用空白账号、简体拼音、独立私有工作目录。停派其他作业，先确认没有正在执行的作业。不要使用宿主桌面、发布机、性能专机或云端 Mac。
- 使用已有的离线 Python 3.12 运行时和本项目清单中已核验的 Qwen3 1.7B 四位权重。目录中的脚本不提供下载入口，也不要用其他权重替代。仅使用合成样本，关闭遥测与网络模型访问。保留模型和运行时校验。
- 在客机创建权限为 0700、符合 `/private/tmp/letter-Q3-local.XXXXXXXX` 的临时目录，以下以该目录为工作目录。用 `code/` 放经审查的同一提交，`env/python/` 放已有运行时，`models/` 直接放通过校验的模型文件，`run/` 放临时缓存。生成静态页面前需具备项目的常规离线构建依赖。
- 在 `code/` 中运行 `python3 -B build.py --macos`。两项轻量检查可独立在 Linux 回归中运行，不需要模型或显示器。

```sh
cd code
python3 -IB tests/mac-perf/generation/test_probe.py
node tests/mac-perf/generation/rules.cjs > ../rules.ndjson
cd ..
```

## 对照测量

下面的命令在同一客机、同一资源配置下依次执行。页面实验与离线对照共用测试代码和运行时，输入样本分别固定。

```sh
export HOME="$PWD/run" TMPDIR="$PWD/run/"
export HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 DO_NOT_TRACK=1
export TOKENIZERS_PARALLELISM=false OMP_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=2
probe=code/tests/mac-perf/generation
env/python/bin/python3.12 -IB "$probe/probe.py" paired > pair.ndjson 2> pair.log
env/python/bin/python3.12 -IB "$probe/probe.py" framed > framed.ndjson 2> framed.log
env/python/bin/python3.12 -IB "$probe/compare.py" rules.ndjson pair.ndjson framed.ndjson
```

固定的 12 句在第 5、6、7、8 字后各取一个位置，共 48 个。规则侧逐字触发真实的表单逻辑，使用模拟的窗口和消息接收端。模型侧只接收当前位置以前的文字。原文全算和相同前缀复用按句交替顺序。逐项比较前三个词元编号和解码首字。复用仅限同一用例的相同词元前缀，至少回放最后一个词元。切换用例清空缓存。第三组仅在文首加入“工作联系函”及“正文”标识。

分位数按最接近的向上名次计算。总耗时从处理前缀到解码结束，模型初始化与预热单列。CPU 浮点运算使用单精度，仍保留打包的四位量化权重。首个词元若是残缺字符，最多补算两步并撤回对应缓存。标点、非汉字和无法完整解码的首字按空值计，不跳过它们挑选后续字。真实命中以固定原句下一字为准，其他合理表述也可能未命中。合并前三只在统计时去重填空。命中和覆盖均不能等同于用户采纳。

## 系统输入法与回收

在单独的客机登录会话中，根据该账号“men”的实际候选位置选择 `bash code/tests/mac-perf/generation/window.sh --men-first` 或 `--men-third`。两者只选择已经显示的系统候选。若当前排序不匹配，保留失败记录，不可把替换原文当成输入法确认。

- 测试窗只向自己的应用队列发送按键。检查拼音未确认和 Esc 取消无请求，确认“人员”只发一次。再用六次 AppKit 直接输入制造积压，验证最多一个在算和一个最新待算。旧结果即便算完也不能显示。它不保证中止已提交的模型计算。
- 连续拼音确认“我、们、将、继续、核对”，核对每次实际表单提交、显示耗时、正文、草稿和预览。时钟起于测试窗拿到的已确认输入消息，绘制结束不等同于屏幕实际发光。保留输入源已恢复的回执。
- 留存本轮合成记录、工作版本、运行环境和四张本窗口截图。工作目录不可重用。退出后复查测试进程和输入源，再删除这次专用的临时副本，保留原有运行时和权重。移除这组测试及其轻检入口即可回退，不涉及用户文稿或安装升级。
