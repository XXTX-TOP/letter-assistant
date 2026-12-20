# 在 deepin、openKylin 的用户空间验证信创测试版

本检查只下载 [v1.6.12-linux.1](https://github.com/XXTX-TOP/letter-assistant/releases/tag/v1.6.12-linux.1) 的公开文件。软件来自 `63b9a5fce7b007fc13d571cedec633d8c0ed59f2`。记录中的另一个提交号指向当次测试程序。换版时须重新核准版本、成品源码和校验表，不能用新编的包替代已发布文件。

## 测试范围

| 环境 | 架构 | 取用方式 |
| --- | --- | --- |
| deepin 23，beige | amd64、arm64 | 核对 [Dockerfiles 的基础镜像](https://github.com/XXTX-TOP/Dockerfiles/blob/cf54e238ea6830af8271ea181431e698dcd3b0ae/deepin/test/Dockerfile)，使用 linuxdeepin/deepin 发布的 beige v1.4.0 两份架构镜像 |
| openKylin 1.0.1，yangtze | amd64 | 核对 [根文件系统配置](https://github.com/XXTX-TOP/openkylin-rootfs/blob/02a533c7d8275afcf1b54197e62cc2d179d41222/yangtze.multistrap)、[镜像配置](https://github.com/XXTX-TOP/openkylin-docker/blob/e6d3f24adf6bf812b31e20cb33aeefe3f28fa5fe/yangtze.multistrap) 和 [Dockerfile](https://github.com/XXTX-TOP/openkylin-docker/blob/e6d3f24adf6bf812b31e20cb33aeefe3f28fa5fe/Dockerfile)，使用 xxtxtop/openkylin 已公开的 amd64 镜像 |
| openKylin 2.0，nile | amd64、arm64 | [openkylin/openkylin:2.0](https://hub.docker.com/r/openkylin/openkylin/tags) 的两份架构镜像 |

[输入清单](../tests/linux/rootfs/sources.json)分别固定配方文件和架构镜像的 SHA-256。源码只作只读核查，不执行外部仓库的工作流，不登录镜像仓库，不推送镜像。旧镜像没有可复核的构建证明，不能根据名称推断它由某次提交构建。yangtze 的配置仅指定 amd64，不能把 nile 的 ARM64 结果借给它。

## 如何复验

使用 [GitHub 托管任务](../.github/workflows/linux-rootfs.yml)。在 `codex/linux-rootfs-check` 分支变更指定测试文件时自动触发。工作流进入默认分支后也可从 Actions 手动触发。无需在个人电脑启动 Docker、应用窗口或注册运行器。不同架构在对应的原生托管机上执行，不启用跨架构模拟。

1. 核对公开校验表和所选安装包，验证宿主 CPU、发行版标识、容器架构、包版本和构建来源。
2. 在临时 Docker 实例内用对应发行版的签名软件源准备依赖。安装、重装、卸载使用无外网容器。保留原包的依赖声明和系统检查。
3. 把实际装完的根文件系统以只读方式挂入独立的离线环境。普通用户运行安装入口和自检。虚拟 X11 显示和键盘模拟由托管机提供，桌面库取自目标文件系统。保留 Chromium 沙盒。测试驱动使用与安装件逐字节核对的运行时，载入安装的编辑器。
4. 写入虚构联系函和四张图片，重装后恢复，核对中文输入的实时预览、DOCX 原图、图注、外链、PDF 和未签章 OFD。独立文件检查器在托管机运行。卸载后核对合成草稿是否仍在。
5. 以对应提交的单项作业结论和最后阶段为准。失败、跳过或缺少回执均不能算通过。公开报告只保留成品标识、环境和合成结果。

## 如何解读

容器和导出的根文件系统共享 GitHub 托管机内核。结果只覆盖所列的发行版用户空间与架构，不能代表统信 UOS V20、银河麒麟 V10、海光、兆芯、鲲鹏或飞腾实机。真实输入法、显卡驱动、桌面安全策略、系统安装器、WPS 实际分页及签章仍需分别验证。
