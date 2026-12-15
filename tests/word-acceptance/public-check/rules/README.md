# 公司函与公文预检

通过 `require('./index').inspect(input, options)` 检查一个结构化文书对象。函数返回问题清单，保留定位、现值、建议值及依据。公司函与公文分别匹配规则，报告中的审批意图和请示中的多个事项需人工确认。检查不修改正文。

在仓库根目录用合成的联合行文样例试读。

```sh
R=tests/word-acceptance/public-check/rules
node "$R/review.cjs" joint --input | node "$R/check.cjs" --fields-only
```

`check.cjs` 从标准输入读取不超过 2 MB 的 JSON。`--fields-only` 略过分页校验，`--strict` 在发现问题时返回状态码 2，输入错误返回 1。旧采集样本仅描述合成文档，在有独立页记录时才核对分页。复用历史输入时应保留对应清单。
