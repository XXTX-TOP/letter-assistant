# 编辑器的离线 Rust 模块

普通构建无需安装 Rust。build.py 核对 document.wasm 的 SHA-256，将相同字节嵌入编辑页和导出线程。两者各按需编译一个无外部导入的模块，不请求网络，不改 CSP。编译完成前和缺少 SIMD128、摘要接口或兼容字节序时，编辑器继续用 JavaScript。单项调用失败从原始输入重算。

## 计算与数据边界

- document.rs 和 count.rs 处理 ZIP 校验和字数统计。达到 64 KiB 的字节视图每次最多传 36 KiB。至少 2048 个 UTF-16 单元且开头 128 个单元里至少 4 个空白或高代理时，按每批至多 18,431 个单元统计，不拆有效代理对。短文本与普通稀疏中文走原路径。
- phrases.rs 与 collocations.rs 按原序匹配通用词、专业短语、办公词、分文种语句、Mac 词根和两类主题线索。已验证的公开词库在空闲时建表。等候期间继续即时出词。就绪后释放可重建的 JavaScript 数组和前缀表。准备期间按前两个码元索引，每个词只存一次。Rust 用首字分段缩小检索范围，两种主题表另用末尾字对位图快速排除不可能的线索，命中位图后仍核对完整原词。多个候选按原先进入词库的顺序还原后再交给现有打分逻辑。超出容量则保留原索引，禁止截断词库。私密字段检查、输入法、模型、采纳和撤销沿用原入口。
- layout.rs 计算纯中文标题折行、普通中文段落的局部重排范围和长段落的代理对位置。每 16 个字符记录起始位置和代理对位图。含组合字符、旗帜和连接符的内容保留原字素分割。段落能否复用仍由实际字体、字形坐标与行高决定。
- 每个实例的线性内存固定为 256 KiB。七块只读公开索引和临时输入区分开。临时区在正常及异常路径清除，禁止长期保留正文、选区、查询上下文和文件字节。导出线程不共享编辑器的输入或索引。

## 复现

托管 Ubuntu 使用 Rust 1.90.0 和 wasm32-unknown-unknown。改动源码后取受控编译产物更新离线文件与 build.py 摘要，再在同一提交逐字节重编译对照。托管工作流准备浏览器依赖。以下命令只在托管环境执行。

```sh
bash src/rust/build.sh "$RUNNER_TEMP/document.wasm"
cmp "$RUNNER_TEMP/document.wasm" src/rust/document.wasm
node tests/engine/document-core.cjs --hosted
node tests/engine/document-parity.cjs
node --expose-gc tests/engine/document-mac.cjs
node tests/mac-reference-entry.cjs --hosted-core
python3 -B build.py
node tests/engine/document-browser.cjs
```

本地轻量检查用 node tests/engine/document-core.cjs。托管环境可另行执行 node tests/engine/residency.cjs 对照版的HTML路径，交错五轮检查两版离线编辑器的 JS 堆、外部存储、线性内存容量及相同输入的耗时。另可用 node tests/engine/mac-residency.cjs 对照版源码目录 在独立 Node 进程中测量 Mac 词库脚本的首次与稳定占用。内存读数可能相互包含，不能相加推断进程占用。浏览器单项诊断与原整套 15% 回归门槛分别保留。
