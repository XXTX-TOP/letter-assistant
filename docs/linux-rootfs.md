# 在 deepin、openKylin 的用户空间验证信创测试版

已发布版本的复查只下载 [v1.6.12-linux.1](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.12-linux.1) 的公开文件。软件来自 `63b9a5fce7b007fc13d571cedec633d8c0ed59f2`。记录中的另一个提交号指向当次测试程序。换版时须重新核准版本、成品源码和校验表，不能用新编的包替代已发布文件。

## 测试范围

| 环境 | 架构 | 取用方式 |
| --- | --- | --- |
| deepin 23，beige | amd64、arm64 | 核对 [Dockerfiles 的基础镜像](https://github.com/XXTX-TOP/Dockerfiles/blob/cf54e238ea6830af8271ea181431e698dcd3b0ae/deepin/test/Dockerfile)，使用 linuxdeepin/deepin 发布的 beige v1.4.0 两份架构镜像 |
| openKylin 1.0.1，yangtze | amd64 | 核对 [根文件系统配置](https://github.com/XXTX-TOP/openkylin-rootfs/blob/02a533c7d8275afcf1b54197e62cc2d179d41222/yangtze.multistrap)、[镜像配置](https://github.com/XXTX-TOP/openkylin-docker/blob/e6d3f24adf6bf812b31e20cb33aeefe3f28fa5fe/yangtze.multistrap) 和 [Dockerfile](https://github.com/XXTX-TOP/openkylin-docker/blob/e6d3f24adf6bf812b31e20cb33aeefe3f28fa5fe/Dockerfile)，使用 xxtxtop/openkylin 已公开的 amd64 镜像 |
| openKylin 2.0，nile | amd64、arm64 | [openkylin/openkylin:2.0](https://hub.docker.com/r/openkylin/openkylin/tags) 的两份架构镜像 |
| Debian 10，buster | amd64、arm64 | Debian 基础镜像与签名存档仓库，必查 glibc 2.28 |
| Ubuntu 18.04，bionic | amd64、arm64 | Ubuntu 基础镜像与同版签名仓库，必查 glibc 2.27。测试工具 setpriv 在此版本单独提供 |

[输入清单](../tests/linux/rootfs/sources.json)分别固定配方文件和架构镜像的 SHA-256。源码只作只读核查，不执行外部仓库的工作流，不登录镜像仓库，不推送镜像。旧镜像没有可复核的构建证明，不能根据名称推断它由某次提交构建。yangtze 的配置仅指定 amd64，不能把 nile 的 ARM64 结果借给它。

## 准备下一个配套版本

1. 在已获准的 `codex/linux-preview-` 前缀分支整合桌面候选及信创构建文件，保持桌面提交在当前分支历史中，版本一致且工作目录干净。
2. 用 `python3 -IB script/linux_pair.py "$DESKTOP_SHA" --note '本次信创端的实际变更' > ../linux.patch` 生成差异，再用 `git apply --check ../linux.patch` 预检。工具绑定完整提交号，拒绝同版本换源和版本倒退，只生成待审核的差异。旧版复检的输入清单保持固定。
3. 审阅并应用差异，提交后交 GitHub 托管验证。准备信创配套版时，四个安装包（amd64、arm64、loongarch64、loong64）与 linux-parity 必须来自同一提交、同一次运行及尝试，且全部仍可下载。按最早过期的原件安排准备和公开复核。
4. 桌面版须先公开并保持为 Latest。信创版使用单独的预发布标签，公开复核会再次读取原件。勿替换桌面更新清单或沿用上一轮的包。

## 如何复验

验证开发分支时，通过[平台工作流](../.github/workflows/platforms.yml)手动同时选择 `linux_only` 和 `linux_rootfs`，标签留空。社区 rootfs 九项只取该次运行的 amd64 与 arm64 包。两种龙芯包分别走 QEMU 验证。程序检查安装包的源提交、架构、版本和摘要。候选包必须声明 `libx11-xcb1`，自检必须返回 `x11_bridge=ok`。

复查已发布版本时，等[社区系统工作流](../.github/workflows/linux-rootfs.yml)进入默认分支后，可单独手动运行。此入口按清单使用公开原包，保持原有依赖声明。旧版 linux.1 在未预装 `libx11-xcb1` 的 openKylin 2.0 最小环境中可能在出现窗口前退出。补装库的诊断结果单独记录。

无需在个人电脑启动 Docker、应用窗口或注册运行器。不同架构在对应的原生托管机上执行，不启用跨架构模拟。

1. 核对相应校验表和所选安装包，验证宿主 CPU、发行版标识、容器架构、包版本和构建来源。
2. 在临时 Docker 实例内用对应发行版的签名软件源准备依赖。安装、重装、卸载使用无外网容器。保留原包的依赖声明和系统检查。
3. 把实际装完的根文件系统以只读方式挂入独立的离线环境。普通用户运行安装入口和自检，分别验证默认渲染和软件渲染的启动与关闭。虚拟 X11 显示和键盘模拟由托管机提供，桌面库取自目标文件系统。保留 Chromium 沙盒。测试驱动使用与安装件逐字节核对的运行时，载入安装的编辑器。
4. 写入虚构联系函和四张图片，重装后恢复，核对中文输入的实时预览、DOCX 原图、图注、外链、PDF 和未签章 OFD。独立文件检查器在托管机运行。卸载后核对合成草稿是否仍在。
5. 九个任务都完成后，自动比对同一架构包的摘要、编辑器摘要、两份样稿的 PDF 逐页文字及其位置、纸张尺寸、图注所在页和公告的 OFD 页数。沿用现有 `tests/linux-parity.py` 的比对函数。PDF 文件标识和时间可能变化，不能直接以整个 PDF 的散列判断版式。
6. 以对应提交的单项作业结论和最后阶段为准。失败、跳过或缺少回执均不能算通过。公开报告只保留成品标识、环境和合成结果。在开发分支选择 `linux-rootfs` 的汇总须收齐两个原生安装作业、一次双架构对照、九组镜像和一次跨环境对照，共十三项。汇总作业独立核对环境回执，任一项失败、漏跑或回执缺失都不能通过。

## 测试环境与桌面系统的差别

- 本轮使用旧仓库指定的发行版系列。早期 `linuxdeepin/beige` 在本轮托管环境出现升级和启动问题，改用上表注明的 deepin 23 镜像。两个镜像的结果不能互用。
- 旧版 openKylin 桌面镜像留下未配置的系统服务。准备依赖时会将容器内的 `/sys` 隔离到独立的空内存文件系统，避免磁盘服务向托管机真实设备发送事件。安装前后核对包管理器的异常清单。
- openKylin 2.0 优先从签名软件源选择能提供原有依赖的 time64 版本。由发行版自己的包管理器检查公开安装包，保留依赖检查。
- X11、测试账号和可写临时目录仅限本轮任务。应用与虚拟显示器处于同一断网环境。启动失败时的额外诊断不会改变原有的失败结论。

## 如何解读

容器和导出的根文件系统共享 GitHub 托管机内核。结果只覆盖所列的发行版用户空间与架构，不能代表统信 UOS V20、银河麒麟 V10、海光、兆芯、鲲鹏或飞腾实机。真实输入法、显卡驱动、桌面安全策略、系统安装器、WPS 实际分页及签章仍需分别验证。

## 只复用锁定的原始构建环境

平台构建和社区系统作业按架构及 `runtime.py` 的摘要复用 Electron 原始 ZIP。每次均重新核对发行文件 SHA-256、版本和 ELF ABI，重新解压打包；不缓存安装包、签名、字体资料或运行目录。

社区 rootfs 只缓存来源表固定 SHA-256 的原始注册表镜像（skopeo dir transport）。每次还原后逐一重算镜像 manifest、config 和 layer 的 SHA-256 及大小，再将原始压缩层流式送入临时 Docker daemon（OCI/传统 Docker 双 manifest，不再展开额外磁盘副本）并确认 config ID、系统架构；不支持流式输入时保留已验证的临时 Docker archive 导入后备路径。专项工作流必须实测流式路径，不接受后备路径代验。容器准备、签名源检查、依赖安装、离线验证和卸载仍从全新的容器执行；不缓存已修改的 rootfs、Docker 账号、合成测试数据或运行结果。

龙芯两种 ABI 缓存分离。既有系统 DEB 和旧世界 kernel、GRUB、BusyBox、UEFI 原始引导输入均按锁定摘要复查；VM 磁盘与测试状态每次重新建立。缓存损坏不能用于构建；更改受检输入或规则会切换缓存键。

独立的 Linux immutable environment cache 工作流通过 deepin、openKylin 五个原生架构组合的首次准备及另一批托管机的强制缓存恢复验证下载复用，不能替代现有完整发布验收。
