# Mac 本地 OFD 阅读器 · 实验版
菜单“阅读 → 打开 OFD 阅读器（实验版）”打开独立的 WKWebView，选择本机文件。
仅阅读、翻页、75–200% 缩放和本页可提取文字查找。不打印、编辑、转换、签章验真或上传文档。不保存打开历史或中间文件。
界面不复用有办公软件文件访问/保存/网络分享接口的编辑器 WebView。离线 HTML 含预置引擎、开源替代字体、脚本摘要 CSP，不从 CDN 读取任何内容；CSP 与独立导航拦截禁止网络、外部链接和新窗口。
引擎实际来自 @ofdrw/ofdrw-viewer-engine 0.3.2 浏览器包，npm 精确归档 SHA-512：
`oTV/poY+DgA9adrACvG+E2UpXNh93OepvviCJ+4RAsWOp3f7GXk6ji3Xo6Irs4gZ2fyaw6gaX+0khQjvKFk3eQ==`。
独立打包 JS SHA-256 `74e38266eae902d571f603837a088982077fc75cd89e082048c6af4f8308da6d`，构建时检查，Node 不是终端用户依赖。
源包中无 OFD 引擎字体，自带 Letter Fang 作为缺失字体替代. 字体有缺失和版式偏差风险，仅初步预览，用户应使用正规的 OFD 阅读验签工具作签章或交付核验。
安全限制：普通 ZIP（不支持 ZIP64、流式描述符、加密、多个磁盘）；32 MiB 压缩、96 MiB 解压总预算，单项16 MiB、压缩比100、最多1000条目、最多100页，XML严格UTF-8、每部件2 MiB；拒绝重叠/重复/越界路径、恶意DTD及处理指令、外链、活动内容、签章、附件及未支持的资源类型。仅接受普通 XML、TTF/OTF、PNG/JPEG；超出范围明确拒绝，而不是宣称完全版式一致。
测试：`python3 packaging/ofd/build.py` 生成可独立打开的 HTML；`python3 tests/ofd/fixtures.py /tmp/ofd-fixtures` 生成合成测试文档。专用 CI 测试真实浏览器像素、查找、翻页、缩放、敌意文件和实际 Mac WebKit 窗口。正式发行仍需现有全部门禁。
