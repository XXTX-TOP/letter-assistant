# Word 与 WPS

- 入口查 `package.py`、`engine.py` 和对应宿主子目录。表单、识别、格式和导出优先复用共享实现。先确认模板版本、宿主能力和写入范围，仅读取不得改稿。
- 托管检查复用 `tests/layout/word-editor.cjs`、`word-host.cjs`、`word-font-report.cjs` 与 `office/wps/test.cjs`。将模拟接口、OOXML、PDF 及指定版本真实宿主证据分开。
- 官网发布和加载项资源存在依赖。改路径、功能区或缓存要对照原清单和资源地址。不得通过唤起用户正在使用的 Office 做验证。
