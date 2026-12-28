# macOS 本机文字复核（实验）

在 Mac 原生应用「编辑 → 写作辅助 → 本机文字复核」中，输入或主动粘贴待核文字，点击「本机分析」。如果只想核对部分文字，在本工具中选中该段即可；没有选区时分析整个输入框。工具不会读取当前文稿、自动采集剪贴板、自动替换正文或保存结果。关闭或清空后移除工具中的文字。

## 实际用途

- **语种和中英混用**：帮助初步检查正式文稿中的英文缩写、设备编号、人名及单位名称，混合本身并不代表错误。短文和混合文本的主要语种推测可能不准确。
- **分句和长句提示**：列出最长的 8 个句段，并标记超过 80 个可见字符的句段数量，供人工评估是否需要拆句。这不是法定公文规则。
- **分词和重复片段**：预览系统前 36 个分词及最多 12 个重复片段，辅助核对术语是否统一，不把重复判成错误。
- **可用系统语言标签**：仅当当前设备对推测主要语种报告词类或词元方案可用时，才调用并展示有限的返回样例；模型不一定返回每个片段的标签。没有标签不等于文本错误。不进行姓名/机构识别、合规判定、语义理解或生成改写。

输入限制为 20,000 个 UTF-16 单元（表情、合成字符可能占多个单元）。报告的字符长度采用 Swift 用户可见字符；汉字与拉丁脚本数量采用 Unicode 脚本匹配。分词是系统的语言切分而非字数标准，模型/系统版本不同，结果可能有所变化。

## 技术及隐私边界

使用 Apple [NLTokenizer](https://developer.apple.com/documentation/naturallanguage/nltokenizer)、[NLLanguageRecognizer](https://developer.apple.com/documentation/naturallanguage/nllanguagerecognizer) 和 [NLTagger](https://developer.apple.com/documentation/naturallanguage/nltagger) 的本机 API。仅查询当前设备 [availableTagSchemes](https://developer.apple.com/documentation/naturallanguage/nltagger/availabletagschemes(for:language:))，不主动请求下载语言资产，不调用网络或云端模型，不传入 WebKit 或归档/诊断模块。Mac 原生部署目标保留 macOS 11。系统自身输入法和剪贴板的同步设置仍由用户管理。

专项 GitHub Actions 使用完全虚构的中英文、标点、Emoji 文本，编译完整 arm64/Intel 原生应用，实际执行系统分词、语言推测、设备支持标签条件、UTF-16 范围检查及 AppKit 输入/选区/结果/清空控制。以实际 CI 运行记录为准。不是 NLP 准确率评测或完整的公文合规校验。
