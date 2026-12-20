# 编辑、保存和导出

- 先定位改动入口。版式查 `print-rules.json`、`layout.js` 和 `preview.js`，导出查 `docx.js` 与 `project-docx.js`，双端共用规则优先在共享层修复。含构建占位符的片段要复核构建后脚本。
- 保存与恢复查 `photo-drafts.js`、`finish-writes.js`、`filing.js` 和 `register.js`。旧回执不得清新编辑，跨项目、楼栋、单元及正负楼层不得混配。四张合成图连同图注按身份和原字节对照，再试重开、换稿和失败重试。
- 日报分母分开，空白不当零，加急不重复计，待复查不销项。修改字体或版式要同时核预览、实际导出、字体记录与落款页，无法确认的字体保留待核状态。
- 归档比较要分别核对已知楼栋、单元、正负楼层和房号，缺一项不豁免其他项。日报分列地点和紧凑房号用同一户计数，前导零保留，冲突行在汇总前停止。用 `tests/integration/registration-boundaries.cjs`、`tests/independent/archive-identity.cjs`、`tests/daily-room-identity.cjs` 和 `tests/layout/daily-room-review.cjs` 复核。
