# 编辑器的离线 Rust 模块

源文件为 document.rs 和 count.rs。build.py 核对 document.wasm 的 SHA-256，再将同一份字节分别嵌入编辑器和 Word 导出线程。普通构建无需安装 Rust。浏览器按需异步验证和编译模块，不请求网址，不改 CSP。模块尚未就绪时，同步查询沿用 JavaScript。缺少 WebAssembly SIMD128、缺少摘要接口、字节序不兼容、校验失败或实例异常时也沿用 JavaScript。

## 使用范围

- Word 和 Excel 的 ZIP 校验共用 documentCRC。达到 64 KiB 的字节视图按 128 KiB 分块传入，累积中间状态。失败时从本次调用的起始状态和完整视图重新计算。小文件和尾块仍可用 JavaScript。
- 字数统计按原编辑器规则去掉空白符并将有效代理对计为一个字符。达到 2048 个 UTF-16 单元后，前 128 个单元中有至少 4 个空白或高代理单元才交给 Rust。每次合写两个原始码元，奇数尾单独写入。每块至多 65,535 个码元，不拆有效代理对。SIMD128 每组读八个码元，高代理出现时向后多看一个，末尾不足部分逐个核对。每块只汇总一次各通道的计数。原文切片、换行定位、段落结构和光标位置继续使用原有逻辑。
- 常用办公词库通过已有校验和隐私判断后才异步准备独立的只读词表实例。首次合法查询只安排一次建表，浏览器空闲时复制公开词条，缺少空闲回调时安排独立任务。等待期间查询照常由 JavaScript 返回，建表结束不重放输入或重绘候选。此后每次查询仅传末尾最多 8 个符合条件的汉字。候选展示、采纳与撤销继续由原编辑器处理。
- 每个实例固定 256 KiB 线性内存。文本与文件操作使用同一个可清除的暂存区，结束或异常后清零用过的区域。导出线程、编辑页和词表各自独立。

## 再构建与验证

从项目根目录在托管 Ubuntu 环境执行下列操作。build.sh 固定 Rust 1.90.0 和 wasm32-unknown-unknown，启用 simd128，首次需取得工具链。更换源码后，先用托管编译产物更新离线文件和 build.py 的摘要，再提交完整对照。常规打包和运行不会执行 build.sh。

```sh
bash src/rust/build.sh "$RUNNER_TEMP/document.wasm"
cmp "$RUNNER_TEMP/document.wasm" src/rust/document.wasm
node tests/engine/document-core.cjs --hosted
python3 -B build.py
node tests/engine/document-browser.cjs
```

托管工作流准备浏览器依赖。轻量单项检查只需执行 node tests/engine/document-core.cjs。浏览器对照在相同构建中关闭或启用 WebAssembly，计入数据复制与清理，交替七轮取中位数。另记录首次加载开销。首轮实测发现光标偏移计算和稀疏中文统计转交 Rust 后耗时增加，换行定位在两轮对照中趋势不一致。这三项在最终对照中均为 JavaScript 控制项。结果仅用于对应合成场景，原有整套回归与 15% 判定继续独立执行。
