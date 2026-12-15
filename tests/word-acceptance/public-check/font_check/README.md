# DOCX 字体核查

为单个合成文件选定匹配的字体策略，从仓库根目录执行。

```sh
F=tests/word-acceptance/public-check/font_check
python3 -B "$F/audit.py" sample.docx --policy "$F/letter.json"
```

按标题、正文与页脚检查直接声明和样式继承，追踪字体表及嵌入关系，读取嵌入字节中的字体名。无法取得或解析的字形信息列为未验。策略明示的备用字体和未声明的替换分别处理。阅读器最终采用的字体及换行需要在指定宿主另验。只提供策略和测试源码，不提供字库。
