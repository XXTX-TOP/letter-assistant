工作联系函助手   |   Linux 测试版 · 含龙芯新旧世界   |   v1.6.19-linux.1

适用范围

面向统信 UOS V20 和银河麒麟 V10 的 Debian 系桌面环境。只供非商业测试。
发布前核对 Ubuntu 22.04 双架构及 deepin 23、openKylin 2.0 双架构和 openKylin 1.0.1 amd64 用户空间。
社区系统测试使用 GitHub 托管机的内核和虚拟显示器。
龙芯使用 QEMU 全系统仿真。旧世界采用 Loongnix 20（4.19 内核），新世界采用 Loongnix 25（6.6 内核）。
统信、麒麟具体版本，龙芯、海光、兆芯、鲲鹏、飞腾真机，中文输入法和 WPS 复排均待验。
本包不代表信创认证、涉密适用或正式发文合规。请先用虚构样稿，不导入敏感资料。
这条测试通道与 Mac 和 Windows 的正式版分开。

一、选一个安装包

安装前先在目标机终端运行

    dpkg --print-architecture
    getconf GNU_LIBC_VERSION

以第一条输出选包。新旧世界的 uname -m 都可能是 loongarch64，不能据此选包。
  dpkg 输出       文件名结尾          适配对象及最低条件
  amd64           _amd64.deb          海光、兆芯等 x86_64，glibc 2.25
  arm64           _arm64.deb          鲲鹏、飞腾等 aarch64，glibc 2.25
  loongarch64     _loongarch64.deb    龙芯旧世界，glibc 2.28，/lib64/ld.so.1
  loong64         _loong64.deb        龙芯新世界，glibc 2.38，/lib64/ld-linux-loongarch-lp64d.so.1，LSX

龙芯还需核对上述加载器。新世界可用 grep -iw lsx /proc/cpuinfo 确认指令集。
如系统信息、指令集或依赖不匹配，请停止安装，不改架构、不替换系统库。龙芯 MIPS、RPM 系统不在本版范围。
旧世界包使用 Loongnix 发行的 Electron 31.7.7，已过上游维护期，只在隔离环境处理可信合成稿。
新世界包使用社区移植的 Electron 43.7.7。请勿打开来源不明的文件或使用生产数据。
从本项目 GitHub Releases 的 v1.6.19-linux.1 页面下载对应安装包和 SHA256SUMS.txt。
在独立目录保存该包并核对文件名和 SHA-256。只下载一个包时可用

    sha256sum letter-assistant-preview_*.deb

将输出与 SHA256SUMS.txt 中同一文件名对应的一行逐字核对。若下载四包和本说明，可直接用
    sha256sum -c SHA256SUMS.txt

校验不符就停止安装。本次未提供发行版软件源签名。校验值不能替代签名或单位安装批准。

二、安装与启动

用系统软件包安装器打开对应的 .deb。程序自带编辑运行环境，无需另装浏览器、Node.js 或 Office。
安装包声明了 libx11-xcb1、libudev1 等依赖，允许旧版系统提供 libgcc1 或新版系统提供 libgcc-s1。
系统仍须满足包内 Depends 和普通用户命名空间要求。离线机请提前从本系统的可信介质备齐依赖。
如果安装器提示系统库不满足、需要额外授权或来源不受信任，请按单位流程处理，不要强行安装。
从应用菜单打开“工作联系函助手（测试版）”。用普通桌面账户运行。
管理员也可使用命令行在上述独立目录安装，目录中只放一个目标架构的 .deb。

    sudo apt install ./letter-assistant-preview_*.deb

普通账户可执行以下只读自检，无需上传信息。

    letter-assistant-preview --preflight

查看 arch、package_version、userns、x11_bridge 和 linkage。系统与输入法提示只作线索。
出现 blocked-or-unknown、unresolved 或 invalid-install 时请先停止，交系统管理员复核。
不要以 root 运行程序、关闭沙盒、更改系统安全策略或拷入其他发行版的系统库。
显示异常时可退出后执行 letter-assistant-preview --software-render 。下次普通启动恢复默认。

三、先用一份测试函

本版新增印发通知模板。支持单独发文、联合发文及六角括号文号。请用虚构机关代字试填。

在左侧输入主题和正文，确认右侧显示提交的汉字。附四张示例图并填写各自图注。
另存可编辑草稿，关闭后重开，核对文字、图序和图注。导出 DOCX 留作修改，A4 稿可另存 PDF。
党政公文模式仅为支持的内容提供未签章 OFD 校样，不能代替电子签章或正式归档。
随包提供开放许可的替代字体。原字体和单位标识请使用已获授权的本地文件。
旧稿引用未内置的企业图案时请重新选择并核对位置。正式流转前请在目标办公软件复核分页和落款。

四、备份与卸载

升级和卸载前先另存草稿并备份台账。可用系统软件包管理器移除，或由管理员执行
    sudo dpkg --remove letter-assistant-preview

卸载保留使用人的文稿和配置。说明与许可通常位于
    /usr/share/doc/letter-assistant-preview/
系统如精简文档，仍可在以下位置查看构建信息与组件清单
    /usr/share/letter-assistant-preview/

请勿在公开反馈中提交文稿、台账、照片、用户目录、私有字库、账号或密钥。
项目发布页 https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.19-linux.1

工作联系函导出 Word 时，取消选择文件不会登记文号。另存时按实际文件名记录，保存内容未核对成功时请保留原稿并重试。
本版与 v1.6.19 桌面版配套，独立安装。旧系统兼容性以同架构、同系统补丁和依赖实测为准。
各安装包的 glibc 最低要求见第一节。只核对 libc6 版本不能确认图形组件、输入法和权限。
可用系统自带的安装器打开对应架构的 deb，允许它从已配置、可信的本发行版软件源解析依赖。
若单位使用离线内网，请使用同系统和同架构的本地软件源。不要手工覆盖系统的 libc、libstdc++ 或动态加载器。
