# 朙月拼音和工作联系函正文的分层采集

同一行只共用目标词与样例编号。六条公开合成样例依次为编号、全拼、简体词、繁体词、已上屏文本、期待追加的字。独立控制项不计入这六条。

## 托管接入

使用仓库中的 [拼音对照工作流](../../../.github/workflows/pinyin-reference.yml)。GitHub 托管的 Ubuntu 24.04 作业负责两项互相独立的测量。

- Node 22 在作业中运行合成表单。脚本只使用仓库中的公开样例与打包词表。
- 容器构建使用固定摘要的官方 Ubuntu 24.04 基础镜像。安装编译器、Python、librime 和发行版词库时不提供仓库构建上下文。运行阶段关闭网络，使用普通账户，容器根目录及探针源码只读。仅在容器临时目录编译与部署，传入作业环境标志，不挂载用户目录、个人输入法或密钥。
- 检查每个关键输入及其父目录的属主、权限与真实路径。若路径重定向、非系统所有、可由组或其他人写入、无法确定发行包来源或简体对照失败，则不报告名次。不调整运行器的系统目录权限。

只在整步成功时收取两个 JSON，关联检出 SHA。包版本、文件摘要或架构变化时分组复核。缺少包、空文件、编译或首轮部署失败、选错方案、简体对照失败、完整拼音无候选、助手全部无数据均返回非零。单条助手无建议保留空列表，目标未出现保留 null。禁止以旧结果填补。

## 核验边界

- [Ubuntu 24.04 朙月拼音](https://packages.ubuntu.com/noble/all/rime-data-luna-pinyin/filelist) 提供共享目录 `/usr/share/rime-data` 和 build 下的简体 schema、简体 prism、共用的 luna_pinyin.table.bin。[预设](https://packages.ubuntu.com/en/noble/all/rime-prelude/filelist)提供 default.yaml。[反查依赖](https://packages.ubuntu.com/en/noble/all/rime-data-stroke/filelist)单独检查。
- [部署器](https://github.com/rime/librime/blob/1.10.0/tools/rime_deployer.cc)先在临时目录生成仅选简体方案的 default.yaml。每条独立进程、空用户目录，复用部署结果。按[该版方案](https://github.com/rime/rime-luna-pinyin/blob/79aeae2/luna_pinyin_simp.schema.yaml)开启 zh_simp，使用 zhongguo 验证简体“中国”实际出现。
- 解码侧逐键记录首屏数量、前五项简体精确名次与简繁任一名次，均从 1 开始。keyNs 和 contextNs 仅分别计单次处理和读取，排除部署、会话启动、选词、渲染及上屏。不能据此推算真实输入法端到端性能。
- 编辑器侧复用仓库表单宿主、打包词表与本地控制器，语义模型关闭。记录已上屏后首轮建议、精确名次和前缀名次，检查未采纳不改稿。atMs 是虚拟时钟调度点，不代表实测耗时。两层不可相减、换算胜率或据此评价陌生长句泛化。仅对同层、同条件、同样例的改动前后做比较。
