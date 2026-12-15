# 导出与分页对照

`long_entry.cjs` 与 `notice_entry.cjs` 针对独立构建的编辑入口生成合成文档，输出需放在新的空目录。生成文档后，从测试包根目录选用对应入口。

```sh
python3 -B tests/word-acceptance/public-check/long_evidence.py long
python3 -B tests/word-acceptance/public-check/notice_evidence.py notice --strict
```

长函逐一比较图片、图注及前后顺序。通知核对标题、正文与页脚设置。版式检查需要同一文档在目标宿主导出的 PDF。缺少来源、摘要或实际页记录时停止对应检查，不能用页码域推断总页数。
