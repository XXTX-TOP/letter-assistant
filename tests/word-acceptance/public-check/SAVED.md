# 另存副本的逐项核验

先准备与样例配套的 reference 目录和一个待检查的单独副本。从测试包根目录运行以下示例。

```sh
P=tests/word-acceptance/public-check
python3 -B "$P/saved_copy.py" reference one reference/samples/one-edited.docx
```

用 `four` 指定四图函并换成对应样例路径。核对原稿文号、附件图序、图注、落款与日期，并逐项报告意外改动。结构核对与实际分页分开记录。
