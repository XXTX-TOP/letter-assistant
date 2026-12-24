# 专业短词联想（第一阶段）

针对工程工作联系函、协调函、整改函、整改通知书、项目请示、工作报告及专题报告，扩展至64个审定单字入口、6个审定双字入口。仅对已提交、位于受限词语边界或中性工程上下文的文字提供候选；人名、证号、金额等不联想，不扩展成输入法通用词典。候选均为人工审定公开通用字词，不读取历史文稿、用户输入法词库，不联网，无模型负担。

例如：工程联系函行首输入“消”，首选“防”，另可点选“除”“耗”“毒”；“渗”首选“漏”，也可选“漏水”“水”“透”。已有专业双字词与短语继续优先，“消防”仍首选“系统”，可选设施、设备、联动、通道。其他不确定单字不猜，开放词库的三字唯一匹配保持。

灰色首选只是建议；Tab 或明确采纳按钮才写入，备选按钮逐项采纳，Esc 或输入变化清除。普通 Tab、光标移动、输入法组合不改动。候选不进入正文、Word、PDF或台账。独立的 letterProfessionalWordCandidates.find(kind,line) 仅返回最多五项有序公开 suffix；以后可以由独立本地模型候选排序接口使用，不传出用户文本或自动写入。本阶段没有以词频冒充概率，也未实现任意单字IME或真实模型排序。

测试: node tests/professional-word-candidates.cjs 与 node tests/professional-word-candidates-ui.cjs dist/LetterAssistant.html chrome。

## 2026-12-25 覆盖扩展

固定69个常用字从#55 11/69提升为64/69，候选完整词共250个（不是250个单字）；理、全、干、层、缆主动弃答，避免强猜。给/供/问等有歧义，提供有限、有序的工程备选，首选是人工排序，不是统计概率。只在已有工程类文种以及行首、标点后或明确中性工程上下文生效；普通“公告”“合同”等、隐私/数字/不合适词边界仍不得响应。与已内置开放词条相同的20个词、既有工程搭配1个、原创短语内含32个均只作为词级入口选择，不替代或重复启动原有索引。所有新增内容为通用人工审定词项，无外部数据复制或用户语料训练。测试逐一打开真实编辑器录入69字，核每个首选及备选顺序，另外检查边界、私隐、候选不进正文与导出、Tab撤销。

新增固定整词碰撞：检查门是已完成的标准词，也可能是‘检查门窗’的未完句。没有进一步输入时不猜；独立的‘门’联想不受影响，后续实际输入继续按原规则处理。

## 同一行明确领域线索排序（本机确定性）

Rime思路参考而非直接复用代码或数据。保留原候选词列表、原人工顺序和已有文种安全边界，仅当已提交的同一行最近80个UTF-16单元包含明确专业主题线索时，才把既有备选提前。例如集水井→水泵，抄表→水表，管网→水管；设备故障→报修，工作总结→报告；节能→保温，保修期→保修；排烟→风机，安全隐患→风险。多个不同专业线索冲突或无足够信号时保持原顺序，而不是随意新增、自动采纳。两字已有专业词和开放词索引优先级不改，不读取标题、其他字段、历史稿、剪贴板、用户输入法数据，不联网、不记录内容、不调用模型。所有主题词/候选映射人工可审，不是统计模型概率。后续可选择启用仅保存公用候选ID的采纳计数，必须先建立确认采纳/撤销事务、关闭清除、版本范围和禁止保存前文/用户名/原稿的隐私边界；本阶段未实现或默认存储。

原理参考：
- [librime TableTranslator](https://github.com/rime/librime/blob/d7292702c7177d080fca037bb372146c5fb4df5b/src/rime/gear/table_translator.cc#L250-L315) / [ScriptTranslator](https://github.com/rime/librime/blob/d7292702c7177d080fca037bb372146c5fb4df5b/src/rime/gear/script_translator.cc#L215-L242)：先词典候选，再可选语境加权；[前文](https://github.com/rime/librime/blob/d7292702c7177d080fca037bb372146c5fb4df5b/src/rime/gear/script_translator.cc#L327-L355)和[用户词频](https://github.com/rime/librime/blob/d7292702c7177d080fca037bb372146c5fb4df5b/src/rime/dict/user_dictionary.cc#L433-L474)依提交事件，另有[撤销学习会话](https://github.com/rime/librime/blob/d7292702c7177d080fca037bb372146c5fb4df5b/src/rime/gear/memory.cc#L128-L162)；BSD许可。
- [librime-predict](https://github.com/rime/librime-predict/blob/920bd41ebf6f9bf6855d14fbe80212e54e749791/src/predict_engine.cc#L29-L70)：已上屏内容查预测数据库，独立于拼音编码；BSD-3-Clause。
- [librime-octagram](https://github.com/lotem/librime-octagram/blob/57d18b9f58e5284bd891d559f6bdd16cf60341e9/src/octagram.cc#L107-L145)：有限尾部搭配评分与不足匹配惩罚；BSD许可。语法模型数据、第三方词库许可未假定随代码许可自动取得；THUOCL的DF不等同语境条件概率。此PR未复制任何上述源码或数据库，不对现有许可及底层输入法作变更。
