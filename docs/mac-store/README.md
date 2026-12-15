# 工作联系函助手 · Mac App Store 构建

这个目录记录单独的 macOS 商店目标。当前阶段为待签名工程，尚未提交 App Store Connect。日常使用请继续使用原有应用。

## 两个版本如何共存

商店目标使用独立标识 `com.xxtx.letter-assistant.store`。此标识是工程默认值，分发前需在自己的开发团队中确认可用。商店版不会自动扫描或迁移独立版的数据。换版前请先导出草稿和发文台账备份，保留原件，导入副本后检查附件、落款和页码。

| 项目 | 商店目标的行为 |
| --- | --- |
| 安装和更新 | 由 Mac App Store 负责。应用不自更新，不向共享位置安装文件、字体或 Word 加载项。 |
| 文件与隐私 | 启用 App Sandbox。允许对用户选中的文件读写。可选的应用专用书签仅用于用户明确指定的加密目录。WebKit 使用出站客户端权限。编辑页面只允许本机资源及应用内部的文件、字体接口。没有网络服务、Apple Events、无障碍控制或后台登录项授权。 |
| 编辑和校验 | 编辑器与排版引擎在包内。帮助菜单离线展示隐私与支持内容，用户主动点击链接后才由系统浏览器打开公开页面。可导出 DOCX 和 PDF。核对成品时由用户选择 PDF 或逐页 JSON 报告，应用不唤起 Office 或 WPS。 |
| 字体与标识 | 不附带字体文件或企业标识。文稿默认记录字体名，不同设备的字体会影响版式。通知可使用自己有权使用的图片。 |
| 存档和同步 | 草稿和台账使用独立容器。加密目录可选“在这台 Mac 记住目录”，默认关闭。启动时不自动连接，重新连接时仍需口令。授权失效或目录被替换时提示重选。目录的跨设备传输由用户选用的存储服务管理。商店版不启用同网协作进程。 |
| 历史表单 | 兼容同类工程和突发事件草稿的旧表号。新建时回到通用编号。涉及员工声明、签名或原版企业标识的旧文书应保留原文件逐项核对。 |

在托管 macOS 26 上，去掉客户端权限的测试副本打开内置静态 HTML 时，WebKit 内容进程退出。启用客户端权限后，同一页面可以载入。为限制外部请求，应用仅允许导航至包内指定页面，构建脚本还会校验编辑页面的内容安全策略。

这些是本项目的权限和功能取舍。依据为 [App Review Guidelines 2.4.5](https://developer.apple.com/app-store/review/guidelines/#hardware-compatibility) 与 [App Sandbox 配置](https://developer.apple.com/documentation/xcode/configuring-the-macos-app-sandbox)。

## 已有工程时怎样签名

1. 在装有完整版 Xcode 的 Mac 上打开 `LetterStore.xcodeproj`。选中项目中的 **LetterStore** 目标，确认方案为 **LetterStore**，配置为 **Release**。用户安装成品无需安装 Xcode 或 Python。
2. 加入 [Apple Developer Program](https://developer.apple.com/help/account/membership/program-enrollment/) 后，在 Xcode 设置的账号页加入自己的开发者账户。在 **Signing & Capabilities** 选择团队，保留自动签名。确认 Bundle Identifier、版本号和构建号。工程会同步更新 Info.plist。勿使用独立版或预览版的标识。
3. 在 App Store Connect 创建匹配的 macOS App 记录。确认名称、主语言、SKU 和 App ID，再按需准备[签名证书](https://developer.apple.com/help/account/certificates/certificates-overview/)和[分发描述文件](https://developer.apple.com/help/account/provisioning-profiles/create-an-app-store-provisioning-profile/)。如走手动包导出流程，应用与安装包分别核对商店分发签名。
4. 选择通用 Mac 目标，执行 **Product → Archive**。在 Organizer 选择本次归档，通过 **Validate App** 检查，或在分发向导选择 App Store Connect 对应流程。确认没有阻塞性错误、团队和应用标识正确后，才考虑上传。
5. 按[商店资料清单](listing.md)核对声明和截图。上传、完成构建处理、TestFlight 验证、提交审核与上线是不同步骤。上传前对照[苹果支持的 Xcode 版本](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/)。

请勿把验证用的 `LetterStore.xcarchive` 直接作为商店归档。内含的应用只做了本地临时签名，应从源工程重新归档。仓库和 Actions 均不需要开发者私钥、密码或证书。

## 从源码重建

命令从仓库根目录执行，输出目录须为新目录。准备阶段使用 Python 3 和项目自带资源。工程生成后，Xcode 单独编译即可，无需构建时下载依赖。

```sh
python3 -B packaging/store/build_store.py prepare --output "$HOME/Documents/LetterStore-project"
```

`local` 仅供命令行工具作本机架构轻量核查。`archive` 使用完整版 Xcode 同时构建 Apple 芯片与 Intel。两者都不会产生正式发行签名。GitHub Actions 的 **macOS and Windows on Arm** 手动选择 `store=only` 只检查商店目标，选择 `store=all` 同时检查独立版平台。无需任何苹果账号。测试只使用合成文稿，截图由测试副本产生，测试代码不编入归档。

已有签名资源的维护者还可以从源码单独执行本机导出。请先将下列环境变量设置为已注册的团队标识、应用标识和本次构建号。脚本不会给账号申请权限，不会上传 App Store Connect。

```sh
python3 -B packaging/store/build_store.py distribution \
  --team "${TEAM_ID:?}" --bundle-id "${BUNDLE_ID:?}" --build "${BUILD_NUMBER:?}" \
  --output "$HOME/Documents/LetterStore-export-$BUILD_NUMBER"
```

脚本经过本机导出设置检查后，核对安装包签名及其展开后的应用、架构和权限。未配置分发身份时会停止。生产签名与 App Store Connect 的实际验证只能在开通相应资格后进行。
