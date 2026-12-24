# 1.6.13 Mac 预览优化的主线衔接

PR #3 原始实现 `f2df0534c57a51da11ccf42ea1dd9abb5c3e37ce`（基础
`7cfccd3c384af8dbdd98afe6ca1187451dc3e3a1`）的关键行为已在更晚的主线演进中实现。合流
保留主线增强实现，不把旧代码覆盖到新调度和新排版内核上：

| 原改动 | 保留的主线实现和回归 |
|---|---|
| 编辑未保存状态避免重复文字节点变更 | `showPendingDraft()`，仍有相同字符串前置判断 |
| 隐藏检查器不重复唤醒 native bridge | `inspectorWatcher` 只在 `inspecting` 时更新 |
| 短函、四图函局部重排 | `plainLetterKey`、`sameBlockLayout`、`editPlainLine`、`shortPlain`；新增真实缩略图身份、样式边界、字体加载状态、UTF-16 偏移更新和计量日志 |
| 结语、附件、图片和图注变动 | 同帧变动检测及整页重排回归保留 |
| 可见段落避免写后 Range 布局 | `needsCaretFollow` 及裁剪/滚动恢复测试保留 |
| 原 WKWebView 短函/四图函测量 | 新的 `PreviewProbe.swift` / `probe.js` 保留五种场景、24 次输入和 20 次组合输入，还可独立执行 AppKit、字段、偏移等核对 |
| 仅调试构建的私密诊断 | 由主线 `letterTrace`、`diagnostics.js`、`log-ui.js` 的显式、限时且不读取文字的日志取代；不重复注入会改变 IME 快速路径的旧包装器 |

`tests/editor.cjs` 保留原短函/图函、尺寸变化、图像替换、结语（含去重）、光标及完整重排等价检查，
并增加 UTF-16 偏移、带样式文稿等更广回归。新加入的
`legacy-preview-proof` 使用更晚的托管 WebKit 探针，在同一 Apple Silicon 运行器上对照 PR #3 最后确认的原实现，
验证页数、真实 DOM 完整重排等价、单段格式化、零图片重排和输入法确认。手工选
`preview=compare13` 则保留对原始 1.6.13 基线的同机比较；原 `compare`、`compare15` 延续新版全面采样。

同时恢复独立的 `apple_scalars` 实验，比较九种 UTF-16 计数内核（JS、C++、NEON、Swift、WMO、Rust、Wasm 等），
逐样本验证 ECMAScript 空白及代理对计数一致。不将任何原生实验内核链接到实际产品。
所有实验均限托管 GitHub Actions，不能产生发布许可。
