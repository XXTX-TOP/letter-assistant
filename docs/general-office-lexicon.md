# 开放通用办公与工程术语底词库 v1

词库层级：原创专业短语与严格双字白名单优先；本层仅在其未命中时，从当行末尾已输入的至少三字前缀做二分查询，完整词或多个匹配不提示，随后才可选择独立本地语义模型。只产生词语后缀候选。没有自动提交、日期/金额/单位推断，也不改变原有IME、撤销或导出规则。

## 数据来源、授权与范围

* THUOCL: 清华大学开放中文词库，Copyright (c) 2018 THUNLP，[公开固定 revision](https://github.com/thunlp/THUOCL/tree/a30ce79d895d01ab5132a5c74c29703ff7efb4cc)，MIT 许可；作者README明确允许研究与商业。实际审核选取 IT 324、财经65、法律86个来源映射，合计475映射/470去重词。不导入地名、人名、诗词、饮食、医疗等原表；未选词不进入产品。词频为原作者文档频率DF，不是公文准确率、概率，也不跨来源比较。
* Chinese Standards Bilingual Term Bank by Bancheng Fengyu (banchengfengyu-maker), [固定 GitHub revision](https://github.com/banchengfengyu-maker/chinese-standards-termbank/tree/4c264df48ed5f2164f0acdbb57ba68e1895669e7) / [Hugging Face](https://huggingface.co/datasets/banchengfengyu/chinese-standards-termbank)。作者许可明确涵盖数据集与商业软件，要求保留署名和原仓链接。原始9,665条、9,107原始中文去重、94领域、32来源；仅取物业及建筑工程相关、存在明确标准编号和数字条款、短纯中文术语，过滤无关领域、异常文字、无标准编号的草案、疑似OCR长句及敏感名称；保留3,812词/3,953来源映射、17标准/22领域。仅存中文词项及作者来源字段；不引入英文/释义/标准全文/作者文件路径。标准编号只是原作者提取的来源标签，不表示现行有效、适用于本项目或专业审查通过，OCR仍可能有误，不能用于自动法规判断。
* 去重合流 **4,275词**。没有将普通公开词频伪装成专业上下文，也不声称工程库覆盖渗漏水、排水管道、消防系统等全部专业需求（原创专业层负责优先候选）。
* 不打包 rime-aca/dictionaries（混合来源无逐文件许可）、chinese-xinhua（源字典网站抓取、再分发权未澄清）、jieba 自带词库（来源独立授权未核实）、GPL/LGPL或非商业语料。

逐词标准号、领域、条款、各来源DF 在本仓 [data/general-office-lexicon/catalog.json](../data/general-office-lexicon/catalog.json)；两份完整许可
[THUOCL](../data/general-office-lexicon/LICENSE-THUOCL.txt)、[工程术语](../data/general-office-lexicon/LICENSE-Standards.txt) 均随离线编辑器构建嵌入，部署产品的手册同时保留署名。运行时仅保留紧凑排序词串和许可/标准来源摘要；不重复解析逐词来源对象，不在启动构建大索引。首次需要通用候选时才拆成数组，二分查找唯一后缀。

## 固定版本再生成

从上面两个确切版本下载 manifest.json 记录的三个THUOCL文件和一个标准JSONL至同一显式临时目录，**不要下整部标准、不要传入真实函件**。构建器不联网：

```sh
python3 -B general_lexicon_catalog.py --source-dir /tmp/public-pinned-source --check
```

需更新时先逐文件核对再分发授权、字节数、SHA256与Git blob；人工审核 THUOCL approved.tsv；工程词必须通过当前严格规则。生成器无 --check 时只输出JSON至stdout，不自动覆盖仓库。独立Node二分测试：

```sh
node tests/general-office-lexicon.cjs
```

构建阶段核对衍生目录固定SHA、许可Git blob、源版本、所有词项/来源边界；不依赖外网及系统软件。不能用标准词条替代原有专业校验。

**2026-12-25 实测上下文修复**：此前逐字复现，`现场：消防联动控制`、`现场，渗漏检测` 因最长尾部夹标点导致漏提示，而 `姓名绩效考核制` 等敏感标识前缀竟仍提示。现只截取实际连续汉字词尾，且对带个人信息标识、账户/金额/编号、数字或混合编码的整行直接弃答（不启动索引）。安全语境仍必须唯一命中；不增加两字通用候选、不放宽歧义、不读取原始文稿。真实浏览器测试新增两项应命中及八项应弃答，线性参考对照增加标点与隐私组。
另固定验证14个误提示（七个8字现有完整词的独立/标点语境）：先核完整8字精确匹配，再裁剪待补前缀至最多7字，排除把完整词误当较短词尾的追加。保留合法短词候选的原优先级。
