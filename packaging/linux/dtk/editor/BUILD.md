# Deepin DTK6 独立编辑器构建

本目录只提供原生编译入口。构建不安装、不启动应用、不生成发行回执。与上级目录的 PDF 对话框工具共用 build-helper.py 的命令探测函数，保留两套独立构建目标。

## 在匹配的目标机编译

从源码根目录执行以下命令。输出参数表示全新目录，其父目录必须已经存在。示例目录已存在时请换一个名称。

```sh
python3 packaging/linux/dtk/editor/build-editor.py /tmp/letter-editor-candidate-01
```

成功只留下 /tmp/letter-editor-candidate-01/letter-dtk-editor。使用 Linux x86_64 或 aarch64 原生环境，两者分别构建。父目录应由构建者控制，须在 /tmp、/var/tmp 或普通 Linux 主目录内，位于源码树外，不接受软链接或安装目录。使用支持硬链接的本地文件系统。遇到冲突保留原文件并退出。

- 同目录须有 main.cpp，正文和草稿功能按其 include 引入 body-editor.h、draft-file.h。C++17 单编译单元，头文件应可直接编译，无单独 moc 或资源生成步骤。
- 使用系统 /usr/bin/g++、pkg-config 和 readelf。六个探测模块为 dtk6widget、dtk6gui、dtk6core、Qt6Widgets、Qt6Gui、Qt6Core。目标 dtk6widget 6.7.52，另两项 DTK 要求 6 系，Qt 三项均须为 6.8.0。未安装、版本不匹配、交叉编译或其他 CPU 均停止，不自动装包或回退到 Qt5。
- 编译时强制检查 DApplication、QtGlobal 头文件与版本。使用系统多架构目录，隔离外部编译和加载器环境。静态读取目标与沿 Qt/DTK 依赖链可达的库，核对 ELF64、机器类型、SONAME、Qt 与窗口库文件版本，不允许内嵌 RPATH/RUNPATH。DTK6 的日志组件单独使用 libdtk6log.so.0。
- 目标为标准 Debian 多架构库布局 /usr/lib/{x86_64,aarch64}-linux-gnu，Qt 库与 DTK Widget 需要保留完整版本文件名。不同发行版的命名及布局须另核。此检查不执行 ldd 或目标二进制，不能证明动态插件、其他依赖或之后变动的运行环境已通过验证。

## 仅检查脚本

```sh
python3 -IB packaging/linux/dtk/editor/test-build-editor.py -v
```

测试使用临时合成 main.cpp 和模拟编译器、SDK、ELF 数据，验证命令、目标约束、失败清理和防覆盖。可在无 SDK 环境运行。不代表两种处理器或 Deepin 桌面会话已实测。

参考 [DTK Widget 6.7.52 模块配置](https://github.com/linuxdeepin/dtkwidget/blob/6.7.52/misc/DtkWidget.pc.in) 和 [DtkLog 的 SONAME 定义](https://github.com/linuxdeepin/dtklog/blob/master/CMakeLists.txt)。
