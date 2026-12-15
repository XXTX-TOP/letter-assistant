# 网页字体核对候选

此目录只构建独立网页供复验。未修改正式导出引擎、桌面包、Word 加载项、Pages 发布源或任何工作流。使用说明见 [help.md](help.md)。

## 基线与边界

| 对象 | 值 |
| --- | --- |
| 公开 v1.6.11 | `3b6aeb37dbd5dadf13ebaa0e7dff65bfb929f8f9` |
| 原始单页 SHA-256 | `65f89d2516a87edc756976c37ec7b56032cca025b5b006183b2a318d890ae966` |
| 已部署 Pages 快照 | `6cda46c520455ade16508ed6432772fc3d63e665` |
| 原型版本 | `2f9adb9e6754b966e889bef7996a133c54ec2a2f` |
| 单页构建 SHA-256 | `751a3b0c6889fc68d1ab87ad1fb25e0a5af399f199388e6375409a7670c3701b` |
| 原有 Word 子树 | `90f0c1c7f34f41c36aacced30a4b0fc2411e3675`，共 68 个文件 |

构建器以 SHA-256 锁定原始单页，按唯一位置加入局部修改，匹配次数改变就停止。原始单页、字库与工具文件均原样保留。候选只写到 `dist/PagesFonts.html`。迁移到其他版本前，须基于该版本的项目源码重新评审接入点。

## 实现

- catalog-check.js 区分浏览器清单、已成功载入的实例和已核对的字库。失效只撤销内存中的绑定与授权。系统字库、用户原文件与浏览器保存的坏值均保持原样。由用户主动重新选入才写入新值。仅核验当前要求的少数字名。
- identity.js 供原稿检查和导出复核共用。按字体表关系、混淆密钥、家族名、PostScript 名与权限位核对常规字面。在原稿中分开保存 declaredFaces 与 embeddedFaces。未通过身份核对的声明不会进入后者。每份文件限 8 个不同的字面和密钥组合，单个最多 50 MB，累计最多 64 MB。超限显示待核。只在内存解析上传文档内的字库，不注册到浏览器。字名符合也不能证明原字来源。

- `sfnt.js` 解析 TrueType 的 name、OS/2、Unicode cmap 4 和 12、head、maxp、loca 与 glyf。分别核对家族及 PostScript 名，拒绝不明、受限、仅预览和位图嵌入许可。完整嵌入与子集许可分开。缓存覆盖位图，避免为检测长期保留重复大字库。参见 [Microsoft 字体名称表](https://learn.microsoft.com/en-us/typography/opentype/spec/name)、[字符映射](https://learn.microsoft.com/en-us/typography/opentype/spec/cmap)及[嵌入许可位](https://learn.microsoft.com/en-us/typography/opentype/spec/os2#fstype)。
- `sources.js` 将已声明字体清单、实际加载的 FontFace 对象及文件摘要关联。TTC 先校验原始文件，再对提取的 sfnt 字面复算摘要。只有已有清单匹配的文件可以作为原字来源。网页成功引用本机字名不会产生字库证明。现有授权字库仍使用原应用的浏览器存储，不新增外部地址、字体查询接口、用户数据存储或字体包。
- `roles.js` 按稿件类型映射标题、主题及正文段落，检查当前预览实际绑定的字体对象、选项、可见文字和逐字覆盖。通过原有样式确定备用字款，避免把未加载的下拉选项显示为已生效。浏览器不能直接确认系统逐字替换的字名时明确示警。无单一字面或含未支持的表单结构时从严处理。
- `ooxml.js` 复用原有 ZIP 安全读取、CRC 及 XML 解析，按段落顺序核对文本与四个脚本的 [w:rFonts](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.runfonts)。核对字体表、内容类型、关系、嵌入设置、完整字面和实际字库。解除混淆后再独立解析并比较 SHA-256。单独的字名、备用别名和子集均不能作为原字完整嵌入的证明。
- `panel.*` 统一顶部提示、管理面板、预览状态及实际导出证据。用户主动确认嵌入权后，精确模式要求本次完整同源嵌入。未通过不进入下载、归档或导出成功路径。另有一次性不嵌字替代版，保留原设置。发生输入、切稿、核对请求或字体变化时，旧回执不得覆盖新状态。

## 在隔离环境中复验

以下脚本分项运行。浏览器批量测试仅在获准的 GitHub 托管运行器上执行。公开样例使用虚构单位和地点。

下文使用已有的 Python 3、Node 及 Playwright Core，浏览器必须是隔离的 Chromium 无窗口执行文件。不要启动已安装的用户浏览器。只读核对已交付样本时只需 Python 标准库，无须启动浏览器或联网。

```sh
python3 -B build.py
python3 -B review-tools/font-proof/build.py
# 也可直接传入已校验的原始网页
# python3 -B review-tools/font-proof/build.py --source /path/to/verified/editor/index.html
out="$(mktemp -d)"
python3 -B review-tools/font-proof/tests/fixture.py "$out"
node review-tools/font-proof/tests/sfnt.cjs > "$out/sfnt.json"
node review-tools/font-proof/tests/web.cjs "$out"
# fixture.py 生成两份互相独立的合成草稿。
node review-tools/font-proof/tests/web.cjs "$out" --examples
# 下列两项可选，需另备固定摘要的合成错配包 FONT_NEGATIVE_ZIP 和独立的 Python 对照模块 F。
# node review-tools/font-proof/tests/web.cjs "$out" --counterexample
# python3 -IB review-tools/font-proof/tests/compare_reader.py "$F" "$FONT_NEGATIVE_ZIP" "$out"
python3 -B review-tools/font-proof/tests/verify.py "$out" > "$out/ooxml.json"
python3 -B review-tools/font-proof/tests/site_delta.py /path/to/local-pages-6cda46c dist/PagesFonts.html
```

`HEADLESS_EXECUTABLE` 指向现有的 `chrome-headless-shell`。脚本仅允许该类无窗口程序。浏览器在临时上下文断网运行，拦截测试页导航并直接提供本地候选字节。页面上的 local() 探测被模拟为不可访问。浏览器内部字形统计仅在这个测试上下文读取。每个反例的原始 JSON 都核对固定 SHA-256。两份反例正文不同，分开验收。

正向对照在另一个临时来源内将模板要求和字库清单都改为公开的 Letter Fang、Letter Song，使用真实原始开源文件经「导入本地字库」导入。对照 HTML 仅在测试进程内构造，不写入候选。正式候选会拒绝将这两个开源文件当作宋体或仿宋_GB2312。对照中的授权是虚构场景，没有核验任何用户字体。

## 明确限制

仅核对标准整稿导出入口的标题和正文常规字面。含专用表单、混合字款、未能对齐的段落、字体变体或无法复核的部件会保留待核状态。空白表单、原稿局部修改、页眉页脚、独立粗斜体、打印和实际 Office 分页不在通过范围。当前窗口最多为 64,000,000 字节的文件保留最近一次 SHA-256 供再次打开时确认版本。对独立来源的文档不能据此推定整稿内容完全一致。

这些是单项、合成、无窗口检查。未启动真实 Safari、Microsoft Word、WPS 或用户应用。两款指定字库及收件端实际字形、分页仍由获准的隔离环境复验。大型联测只交 GitHub 托管运行器，不上传个人文件或字体。
