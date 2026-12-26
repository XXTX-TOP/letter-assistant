# Deepin DTK6 独立编辑器构建

本目录提供原生编译和独立 deb 预览包两个入口。构建不安装、不启动应用、不生成发行回执。与上级目录的 PDF 对话框工具共用 build-helper.py 的命令探测函数，保留两套独立构建目标。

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

## Deepin 25 原生预览包

在每个架构各自的 GitHub 托管 Deepin 25 编译容器内执行。沿用编译步骤的工具和 SDK，另外准备 dpkg、dpkg-dev、desktop-file-utils。shared-mime-info 用于安装后的文件类型验证。使用完整只读源码树，包含根目录 LICENSE 与 .codex-plugin/plugin.json。按现有检查脚本，可在 window 步骤刚生成二进制后复用它。两个输出路径必须全新，遵守上面的父目录限制。

```sh
editor=packaging/linux/dtk/editor
python3 -IB tests/linux/dtk-launcher.py
python3 -IB "$editor/test-package-deb.py" -v
python3 -IB "$editor/build-editor.py" /tmp/compiled
python3 -IB "$editor/package-deb.py" /tmp/compiled/letter-dtk-editor /tmp/deb-out
dpkg-deb --info /tmp/deb-out/*.deb
dpkg-deb --contents /tmp/deb-out/*.deb
```

只输出 `letter-dtk-editor-preview_<源码版本>~dtk.preview.<修订号>_<amd64 或 arm64>.deb`。用 `python3 -IB packaging/linux/dtk/editor/build-editor.py --version` 查看版本。源码版取自项目清单，预览修订号取自 build-editor.py 的 PREVIEW_REVISION。相同源码版分发不同预览时须递增修订号。托管检查比较程序内版本、包名、包内版本、实际安装版本及旧版排序。原先 c9967db7 和 21a383a1 都用了 preview.1，不能靠文件名区分这两份原件。两种架构须出自同一提交。打包不调用 sudo、安装器、图形会话或编译产物。轻检使用模拟命令和合成归档，真实安装另验。

### 保留完整工作台

本包是独立程序。原生编辑器可编辑普通稿和工作联系函。原 `letter-assistant-preview` 提供完整文种、旧稿、台账等功能。安装原生版须保留完整工作台及其桌面入口与数据目录。勿将原生版当作完整工作台的就地升级。两者的草稿格式不同，不能直接更改扩展名互转。

包内文件仅有可执行文件 /usr/bin/letter-dtk-editor、保留原桌面 ID 的启动项、两份 MIME 声明及版权文件。由系统包管理器处理缓存，包内无维护脚本或用户目录文件。

### 桌面打开与新建

需要同时集成支持 `--letter` 和绝对路径 `.laletter` 的原生主窗口及 letter-form.h。安装后启动器显示“工作联系函助手（DTK 原生预览版）”。保留 io.github.XXTX_TOP.LetterDraft 和原独立包名。

| 操作 | 安装后的命令 | 预期 |
|---|---|---|
| 直接打开应用 | `/usr/bin/letter-dtk-editor` | 保留原草稿窗口 |
| 打开一份草稿 | `/usr/bin/letter-dtk-editor %f` | 由桌面替换成一个本地文件路径，.ladraft 打开原草稿，.laletter 打开联系函 |
| 选择“新建工作联系函” | `/usr/bin/letter-dtk-editor --letter` | 直接打开空白联系函，不带文件参数 |

仅声明两种专用 MIME，不关联通用 JSON、Word 或 URL，不设置默认应用。桌面环境若未展示快捷操作，仍可从原窗口菜单新建联系函。托管复验需分别核对带中文和空格的两类合成文件、无参数启动及 NewLetter 操作。静态检查只验证路由与元数据，实际菜单是否显示及文件管理器传参仍须在目标桌面验证。

[dpkg-shlibdeps](https://manpages.debian.org/bookworm/dpkg-dev/dpkg-shlibdeps.1.en.html) 在目标机从实际 ELF 计算运行库依赖。另列出动态加载的 Qt 平台插件、XCB 光标支持和桌面缓存工具，推荐系统中文字体包。终端用户无须安装编译器、开发头文件或 Electron。缺少运行库时须用可解析依赖的系统安装器和受信软件源，离线安装需已备齐运行依赖。

### 统筹在隔离容器的安装复核

仅在匹配架构的可丢弃 Deepin 25 运行容器中使用，保留已有受信软件源和验证策略。不要在开发机执行。将唯一的 deb 以只读方式挂入 /candidate。先在干净运行环境检查安装计划，拒绝移除现有软件。用非特权用户在隔离、断网、可写临时目录中执行应用检查。卸载前后核对合成草稿和已有客户端文件摘要。

```sh
set -eu
set -- /candidate/*.deb
test "$#" = 1 && test -f "$1" || exit 1
test "$(dpkg-deb -f "$1" Package)" = letter-dtk-editor-preview
test "$(dpkg-deb -f "$1" Architecture)" = "$(dpkg --print-architecture)"
apt-get -s --no-remove --no-install-recommends install "$1"
apt-get -y --no-remove --no-install-recommends install "$1"
dpkg-query -W -f='${Package} ${Version} ${Architecture} ${Depends}\n' letter-dtk-editor-preview
desktop-file-validate /usr/share/applications/io.github.XXTX_TOP.LetterDraft.desktop
```

在上述非特权离线会话运行 `QT_QPA_PLATFORM=offscreen /usr/bin/letter-dtk-editor --self-test`，另核真实 X11、Wayland、关联打开及另存。最后在同一隔离容器运行 `dpkg --purge letter-dtk-editor-preview`，检查清单内二进制、桌面项与两份 MIME 已移除。不得使用自动清理依赖或删除用户配置的命令。
