# 本地公开候选调频与上下文线索：独立开发验证

本目录是**未接入产品的独立草稿**，不改变编辑器、构建入口、默认设置、正式发布门禁或系统输入法。没有真实用户正文、历史或终端命令，未联网推理，也不引入第三方实现。

## 工作机制与适配边界
- 本方案只在原有合规门禁已允许的、同一明确语境等级的公开候选之间调整顺序。不能补出候选库没有的文字，不能覆盖明确领域排序、完整词停止、敏感字段退出、IME组合状态，更不能自动上屏。
- 显式开启后，Tab/按钮成功采纳、稳定2秒且编辑器仍确认该插入完整存在，才记一次；2秒内删除/撤销/切模板/离开字段/组合输入/无法验证，取消。已确认采纳若有明确的同一撤销凭据，允许单次撤计。令牌与撤销账本仅内存、有界，过期或无法确认时不猜。正式编辑器事件接入和Undo凭据仍需专项真机验证；此PoC不伪称已经接上。
- 保存格式只有 `{v:1,counts:[["w0001",1],...]}`：公共ID和次数，最多1024条、单项31次。只接受版本化公共词ID白名单；未知ID、模型生成的后缀、未显式采纳、不完整候选列表不学习。不要保存输入文本、文稿ID、路径、日期、字段值、前一命令或历史正文。真实ID版本迁移规则仍待设计，不能随意按目录顺序重编号。
- 关闭立即恢复原候选顺序并结束未确认采纳；清空删除调频计数。计数虽不是原文，仍可反映用户偏好，因此正式产品须明确知情、默认关闭、本机隔离、不参与台账/导出/日志/云同步，提供清空入口。当前代码只输出/接收JSON，**没有实际存储接口**。
- 通过有界的最长公共词匹配得到公共线索ID，不保留原文；混合数字、敏感字段明确拒绝；跨领域信号不强行选唯一。领域排序的生产改进另由独立PR实现，此处只证明公共线索匹配的可行性。

## 开源参考审查（只学习机制，未复制代码）
| 项目 | 机制 | 采用建议与许可证边界 |
|---|---|---|
| [Rime predict](https://github.com/rime/librime-predict/blob/master/src/predictor.cc) · [LICENSE](https://github.com/rime/librime-predict/blob/master/LICENSE) | 读取最近已提交词，跳过标点/raw/thru，删除和Escape停止预测，限制连续预测次数 | 借已提交状态与取消模型；BSD-3-Clause。不要接管系统输入法或读取真实输入法历史。 |
| [Rime Poet](https://github.com/rime/librime/blob/master/src/rime/gear/poet.cc) · [ScriptTranslator](https://github.com/rime/librime/blob/master/src/rime/gear/script_translator.cc) · [LICENSE](https://github.com/rime/librime/blob/master/LICENSE) | 词网、候选词权重、Grammar上下文打分；无语法模型时DP，有模型时有界beam；contextual_suggestions开启时才重排 | 借有限公共线索及同级重排，不引入完整拼音解码；BSD-3-Clause。 |
| [Rime UserDictionary](https://github.com/rime/librime/blob/master/src/rime/dict/user_dictionary.cc) · [Memory](https://github.com/rime/librime/blob/master/src/rime/gear/memory.cc) | 提交次数、时间衰减、事务回退、禁学习输入域 | 借确认后学习、撤销与关闭，不读或存真实词序列；只计公共ID。 |
| [Octagram](https://github.com/lotem/librime-octagram/blob/master/src/octagram.cc) · [数据](https://github.com/lotem/rime-octagram-data/blob/master/LICENSE) | 滑动有限字符上下文的搭配查询、退避及弱搭配惩罚 | 实现代码BSD-3-Clause，模型数据另有LGPL-3.0许可；非同一许可，不直接打包。 |
| [libpinyin](https://github.com/libpinyin/libpinyin/blob/main/src/pinyin.cpp) | 采纳预测候选训练unigram/bigram，排序对bigram权重做折扣 | 代码GPLv3+，本方案只借“有界调频”思路，不导入。 |
| [Fcitx/LibIME](https://github.com/fcitx/libime/blob/master/src/libime/core/historybigram.cpp) · [PinyinPrediction](https://github.com/fcitx/libime/blob/master/src/libime/pinyin/pinyinprediction.cpp) | 带权Trie和历史二元词频；预测与输入法上下文分离 | LGPL-2.1-or-later源；只参考思想，拒绝私人历史语料。 |
| [KenLM](https://github.com/kpu/kenlm/blob/master/lm/model.hh) · [README](https://github.com/kpu/kenlm/blob/master/README.md) · [LICENSE](https://github.com/kpu/kenlm/blob/master/LICENSE) | 已评分状态复用、n-gram退避、紧凑Trie | 主要LGPL-2.1+，词表/统计模型许可另核；目前公共词查表足够快，暂不增加二进制依赖。 |
| [fish](https://fishshell.com/docs/current/interactive.html#autosuggestions) · [COPYING](https://github.com/fish-shell/fish-shell/blob/master/COPYING) | 历史/结构化补全/合法路径、灰字建议与显式确认 | 主要GPLv2及若干其他许可；借可见建议/部分接受，不读取真实命令历史、文件系统、账号或路径。 |
| [zsh completion](https://zsh.sourceforge.io/Doc/Release/Completion-System.html) · [zsh-autosuggestions](https://github.com/zsh-users/zsh-autosuggestions) | 命令语法上下文、分策略查找、历史最近匹配及前一命令匹配；插件MIT | 公文类比为当前文种/已提交公开线索优先，频率只用于安全的同级候选；不读取历史命令或启用shell。 |

## 复现与实测范围

使用 Node.js（无额外包），并指定实际公共专业词候选目录：`node prototypes/adaptive-completion/test.cjs /absolute/path/to/topic59-repo`。参考候选SHA `9fda9d0e3f1c4c7066b050e012a4a2f8d3996e50`。不要求在当前main安装该候选，也不把测试接入正式发布门禁。

独立试验使用12个明确指定的、非原首选的人造偏好，共36次显式采纳，329条不同文种与语境的复查中合成指定偏好首位0→329；这是刻意设计的重复偏好验证，并非真实用户或总体准确率。329条强语境首位不受调频覆盖，84条隐私负例和7条已知完整词冲突保持安全弃答。12条公开线索检测与多领域冲突、即时撤销/删除、无效状态、计数上限、停用和清空通过；序列化162字节。未实际改动编辑器、真实输入法、模型、正文、Word/PDF或个人设备。

正式接入前仍需：公共ID稳定版本规则、编辑器实际Undo与插入范围跟踪（仅内存）、设置/清空真实存储、跨平台IME与隐私验收、固定27386条既有矩阵及真实用例、默认关闭及产品安全审阅。
