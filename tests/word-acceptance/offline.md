# 离线核对原稿与分页

使用 `offline_verify.py` 核对指定证据目录的文件和清单。目录必须来自相同一轮采集，包含原稿、改稿和对应页记录。检查器固定历史版本，重建时需备齐源码和指定引用。单独下载此分支只包含源代码。

在证据目录中可以按单份样例复查。

```sh
python3 -B tests/word-acceptance/offline_verify.py . one
python3 -B tests/word-acceptance/page_map.py . four
```

普通函与四图函分别检查文号、落款日期、附件次序和图注。独立核对日期变化，比较各页的首尾行及签章区。缺少真实页记录时保留待验。切勿把两个不同正文的文档当成同稿比较。
