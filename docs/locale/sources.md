# 地区资料与适用范围

核对时间为 2026 年 12 月 29 日（北京时间）。以下依据用于语言识别、字符与版式偏好。两份通用模板用于企业往来，所有填写示例均为原创虚构文字。没有官方信笺、徽号、签章、审批结论或授权标识。

## 技术约定

| 内容 | 原始资料 | 本组件采用的范围 |
| --- | --- | --- |
| 语言标签 | IETF [RFC 5646](https://www.rfc-editor.org/rfc/rfc5646) 与 [RFC 4647](https://www.rfc-editor.org/rfc/rfc4647) | BCP 47 为互操作依据。脚本和地区分开处理。仅支持列表内标签及明确别名，回退顺序是本项目策略。 |
| 日期、数字、排序和分词 | [ECMA-402](https://tc39.es/ecma402/) 与 [Unicode CLDR](https://www.unicode.org/reports/tr35/tr35-general.html) | 优先使用运行环境提供的 Intl 数据。不同系统的分词、排序及空格可能存在差异，原始日期及数值独立保留。 |
| 纸型 | [CLDR 区域数据中的 measurementData](https://github.com/unicode-org/cldr/blob/main/common/supplemental/supplementalData.xml#L4635-L4640) 与 [W3C CSS Paged Media 的 size 描述](https://www.w3.org/TR/css-page-3/#page-size-prop) | 在首批七个地区中，美国默认用 Letter，其他默认用 A4。按 215.9 × 279.4 mm 和 210 × 297 mm 计算版面。允许手动改选。这些是偏好，不能推断收件方强制纸型。 |
| 中文标点 | [W3C 中文排版需求](https://www.w3.org/TR/clreq/) 及[教育部《國語辭典簡編本》的引號词条](https://dict.concised.moe.edu.tw/dictView.jsp?ID=42113&la=0&powerMode=0) | W3C 页面标明为工作组草案。共享规则仅为横排引号、冒号、分隔符和断行提供参考。已输入标点不做全局替换。 |
| 香港增补字符 | [香港中文界面咨询委员会的版本及后续增收记录](https://www.ccli.gov.hk/sc/hkscs/what_is_hkscs.html) 与[常见问题](https://www.ccli.gov.hk/tc/faq/hkscs.html) | 2016 版之后仍有增收。取 𭉝（U+2D25D）、𫬷（U+2BB37）、㗩（U+35E9）作码位样本。测试覆盖这几个字符，不能证明覆盖整个字符集或地区字形正确。 |
| 字库映射 | Microsoft OpenType 的[文件与集合目录](https://learn.microsoft.com/en-us/typography/opentype/spec/otff#font-collections)、[名称表](https://learn.microsoft.com/en-us/typography/opentype/spec/name)和 [cmap](https://learn.microsoft.com/en-us/typography/opentype/spec/cmap) | 只检查主动选择的 TTF、OTF、TTC、OTC。集合支持版本 1 和 2，按文件起点读取共享表，明确选定字型后查 Unicode 格式 4、12、13。无可读名称时使用索引。 |
| Word 语言 | Microsoft [WordprocessingML Languages](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.languages?view=openxml-3.0.1) | 在段落及文字属性中声明 `w:lang` 的西文和东亚语言，配合 `w:rFonts`。声明不会安装字体或强制目标软件使用该字形。 |

## 地区场景

| 范围 | 资料性质 | 使用方式 |
| --- | --- | --- |
| 中国内地 | [GB/T 9704—2012 公开信息](https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=F3CC9BEF482524C895FDA7A08BB4A70E) 标为现行推荐性国家标准，适用范围是党政机关公文格式。 | 通用企业函和业务通知使用本项目默认值。选择简体中文或 A4 不会让它们自动符合党政机关公文格式。 |
| 中国香港 | [香港基本法第一章第九条](https://www.basiclaw.gov.hk/tc/basiclaw/chapter1.html) 提供特区机关中英文使用背景。 | 香港中文单独映射字体与词汇，英文可另选。该背景不能推导普通商业信函必须双语。 |
| 中国澳门 | [澳门基本法第九条](https://bo.dsaj.gov.mo/bo/i/1999/leibasicacn/default.asp?printer=1) 和[第 101/99/M 号法令原文](https://bo.dsaj.gov.mo/bo/i/99/50/declei101_cn.asp?printer=1)提供正式语文使用背景。 | 中文与葡文有独立文本、落款和语言标记。样稿按业务需要选择分页。此处不判定使用者的法定义务，具体公文适用及后续修订由地区适配方另核。 |
| 中国台湾 | [教育部辞典](https://dict.concised.moe.edu.tw/dictView.jsp?ID=42113&la=0&powerMode=0) 提供标点参考。 | 正体字、用词和候选字库独立设置。通用稿使用公历，机关专用纪年、文号、受文者及版式交由当地文种适配器。 |
| 英国 | [GOV.UK 写作与发布指南](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/style-guides/a-to-z-style-guide/) 面向政府网站内容。 | 英语拼写和日期表达仅作风格参考。 |
| 美国 | [美国 GPO 2016 年版样式手册](https://www.govinfo.gov/app/details/GPO-STYLEMANUAL-2016) 为政府出版资料。 | 本组件对美式日期、词汇和纸型作产品选择。引用该版本不代表它是所有机构的现行发文要求。 |
| 新加坡 | [Singapore Government Design System 的内容指南](https://www.designsystem.tech.gov.sg/get-started/content) 给出英式拼写建议。 | 共用英国英语基础翻译，少量物业用语按新加坡语境独立覆盖。 |

## 使用界限

- 范例版心、标题字号、行距、缩进、日期和居中页码是产品默认值。地区专用文种适配器决定必填项、纪年、纸型限制和输出校验。正式文稿仍需按收件方要求审核。
- 字库检查只在当前页面内存中进行，单文件上限 64 MiB。集合上限 256 个字型。没有可用检查文件时为 `unknown`，有缺字为 `missing`，组合符号或变体选择符待核为 `partial`，仅普通码位均映射时为 `mapped`。出现 `missing` 时仍会同时报告无法确认的码位。字形变体、复杂连写、渲染替代和授权嵌入须另核。
- 该示例的 Word 输出关闭字体嵌入。PDF 由使用者选定的打印引擎处理，可能保留子集或转成其他字形。字号、字库、缩放和系统差异均可能影响换行。把“所选字库有映射”“DOCX 指定字族”“PDF 实际绘制”“Word/WPS 打开后复排”分别验收。
- 仅对已支持的横排语言提供输出。含已识别的双向控制符或暂未支持的从右至左文字时，编辑器提示保留草稿。未来新增语言须先补方向、字形连接、地区排序、数字系统、标点、分页和真实排版测试。
