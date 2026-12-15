# 文字提取核对工具

基线 3b6aeb3。prepare.py 读取 src611 的指定公开源码、两款开源字库及已构建的离线资源，以及 inputs/example-1.json 合成样稿。所有输入均有摘要检查。只在隔离环境编译临时副本。Probe.swift 仅为无窗口测试模板，不能替换应用入口。示例输入可用独立字体检查工具中的 fixture.py 生成。

analyze.py 核对相同样例的文本、PDFKit 搜索、ToUnicode 与 DOCX，verify.py 只检查另行提供的旧版错误复现记录。两者均不更改文件，不代表已经修复。请勿提交原始 PDF、字体、构建产品或测试资料。
