# 逐页文字与字体检查的复测脚本

这里仅有测试源码和虚构输入。生产修改单独提交。先取相同构建方式的 HTML，将所有输出保存在仓库之外。不要上传原始函件、PDF、字体或生成的安装文件。

## 当前单份样函

`current/check-entry.cjs` 通过实际界面导入样函并核对逐页报告。它使用预装的 playwright-core 及 LA_HEADLESS_SHELL 指定的独立无窗口程序。两次导出的记录保存在不同文件中。对照用的基线为 856bcd6，修改后为 c217d06。原始输出摘要只适用于对应构建。

```sh
D=tests/word-acceptance/layout
node "$D/current/check-entry.cjs" "$BEFORE_HTML" > "$OUT/before.json"
node "$D/current/check-entry.cjs" "$AFTER_HTML" > "$OUT/after.json"
git diff --full-index --binary 856bcd6 c217d06 > "$OUT/layout.patch"
node "$D/current/verify.cjs" "$OUT" "$OUT/layout.patch"
```

复核文字是否一致、第二页是否提示混用、缺名单时是否保留待验，以及修改日期、页脚异常和空报告后的恢复。清单仅到行级时不能断定哪一个字发生了字体替换。

## 其他入口

- `line-cases.cjs OLD.cjs` 以公开基线 3b6aeb3 的 src/layout-check.js 为旧版输入，先核摘要后对比同一行的五种字族记录。
- `single/trigger.cjs FILE before|after` 核对旧版和首次修正。`detail/replay.cjs FILE original|first|detail` 记录三阶段提示。`detail/verify.cjs DIR` 读取相应命名的 JSON 文件，需使用相同的历史构建和本目录的合成输入。
- `check.py` 比较 HTML 内嵌脚本、同目录清单和两个提交的原始代码字节。仅静态核对，不运行嵌入内容。
- `font-negative-proof.py DIR` 检查外部合成的负例。需要 original/original.docx、negative/negative.zip、negative/font-negative.json 和两份 SHA256SUMS.txt。字体表以外的成员必须相同。先核验输入来源，只接受受控的合成文件。
- `seal_review.py DIR` 仅对已经人工核对的纯文本资料生成本地校验清单和 ZIP，拒绝覆盖已有压缩包。不得将归档检查当作公开资料审查。

以上入口不会确认 Word 或 WPS 实际复排。跨系统、批量或长时间验证在托管测试环境另行进行。
