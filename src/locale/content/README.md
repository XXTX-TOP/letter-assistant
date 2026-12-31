# 公共界面文案和术语

供开发 8 在构建时合并。资源只适用于界面层，不能按字符串全局替换。业务数据、模板 ID、草稿字段、示例正文和签批内容保持原样。地区专用的法律效力和格式规范另行审核。

## 读取约定

- messages.json 的每行依次存放中国内地简体、香港繁体、台湾繁体、英国英语、澳门葡语。澳门繁体在香港繁体基础上逐条覆盖，美国及新加坡英语在英国英语基础上逐条覆盖。zh-Hans 由公共解析器映射至 zh-Hans-CN。
- template 和 category 的英文键只作为翻译管理标识。生成 catalog 时以中文文种或分类 ID 为键，界面用 letterLocale.templateName(id, ui) 读取。自定义文种沿用原名。
- 其余文案使用 letterLocale.text(ui, key, values)。章节标题采用 handbook 前缀，保留公共层已有的 help.draft。缺失键由调用处保留原始界面文字，不直接渲染未知键。文案写入 textContent 或对应属性。不得将用户文本作为 HTML 解释。
- msg.templateCount 传入 shown、total，msg.textStats 传入 chars、paragraphs，msg.oneLine 传入 field。整句替换，勿在译文后重复拼接原单位或字段名。安装器变量和模板标记由所属工具处理。
- 澳门葡语顶栏用 compact.open、save、back、saveWord、importWord、offline 六个短标签。完整标题和无障碍名称保留 menu 下的对应长文案，离线状态保留 status.offline。仅顶部窄区域使用短文案。
- 地区词汇须核对实际业务含义。复查待办与已销项分开，按户统计与按问题统计分开。文种译名不改变文件性质。

## 离线复核

在仓库根目录执行。最后两步需要开发 8 的公共资源目录，若位于其他路径，请替换 src/locale。

```sh
python3 -B tests/test_locale_content.py -v
python3 -B tools/locale_content.py --inventory
python3 -B tools/locale_content.py --bundle --core src/locale
node tests/locale-content-bridge.cjs src/locale
```

清点输出包含源码片段，仅供内部审核。HTML 统计覆盖可见文本和 title、placeholder、alt、aria-label。其他语言的字面量扫描仅提供线索，可能包含数据、示例及常量，可能漏掉拼接和多行文字。匹配到中文不代表界面已绑定。

合并命令把候选数据写到标准输出。公共层原有条目优先，中文含义冲突会中止，译文差异列入 review。构建只需将 messages、catalog、variants 与原 profiles 配对，review 供内部审阅。合并不会修改公共资源或写入用户草稿。
## 第二版补充及联调

以下命令在已应用公共层和本补丁的独立副本运行。若两者分开存放，使用 --core 指定公共层目录。公共层为现有界面保留原值，差异由审核人员逐项处理。

```sh
python3 -B tools/locale_audit.py
python3 -B tools/locale_audit.py --handbook pt-MO
python3 -B tools/locale_manifest.py --core src/locale > candidate.xml
python3 -B tests/test_locale_supplement.py -v
python3 -B src/locale/bundle.py candidate.js --host --content
```

- supplement.json 补齐独立界面项与手册正文。手册按源文匹配，保留章节顺序和平台标志，输出兼容原 handbook.json。邮箱只从原有产品信息取值。文案键固定，调整章节顺序不重新编号。
- panel.feedback 使用 email，panel.changes 使用 count。前者只传作者公开反馈地址，后者传修改数量。安装页字体说明用 install.macFonts 整段显示，保留字体标识。不得逐片翻译连接词。不要改写模板中的“关于”“的通知”及固定结语。
- tools/locale_audit.py 给出静态文字指纹、按用途选择的资源键和源文件行号。其输出不是自动替换指令。带 compact 选项的键按顶栏宽度选择。
- tools/locale_manifest.py 读取现有打包器生成的 Word 清单，仅扩展显示名、说明及功能区文本。保持 zh-CN 默认值，增加 zh-HK、zh-MO、zh-TW、en-GB、en-US、en-SG、pt-MO。由 XML 中的资源编号决定用途，字型标识保留原值。未识别命令会阻止生成。输出供静态审核，不替换发布清单。共享打包器仍须负责人接入。
- menu.proof 保留给精准校验，menu.proofread 为本机文字复核。两项不得合并。handbook 为章节标题，guide 为正文。文种名不用于用户数据回写。
- 资源检查不涵盖界面事件绑定、动态脚本完整性、地区规范审定或真实宿主选用哪种语言。
