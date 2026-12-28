# macOS App Intents / 快捷指令开发预览

Apple 的 App Intents 允许系统「快捷指令」、Siri 等发现应用支持的操作。此候选同步当前主线，Xcode 预览目标复用生产 Swift 源清单并仅追加 App Intents 实现；不修改其他原生功能。

## 预览动作

- 打开工作联系函、通知、请示、报告、正式函的对应文种（AppIntent 参数限定为这五项）。
- 系统请求只传递文种，不读取原稿、台账、附件、收件方、签名或文件路径。
- 打开应用后，在原生确认窗口点「打开文种」才进入原有模板选择流程；默认按钮为取消。
- 原有文稿切换保护仍然有效。如果文种已有暂存稿，则恢复该稿，不调用新建清空、替换、另存、导出、编号、签发或发送。需要新建空白草稿，请在软件中自行操作并确认已有稿件。
- 暂未启动时仅在当前进程内保存最后一项请求，30 秒后过期；页面不可信、已有弹窗、Word 原稿模式、帮助/调度等情况下拒绝切换。

## 为什么需要 Xcode 构建

[Apple 官方说明](https://developer.apple.com/videos/play/wwdc2022/10032/)指出 Xcode 从 Swift 编译信息生成系统所需的 App Intents metadata。[App Shortcuts 文档](https://developer.apple.com/documentation/appintents/app-shortcuts)同样要求由编译器生成系统发现信息。现有生产包使用独立 `swiftc`，仅增加 Swift 类型并不能证明系统快捷指令可发现。

因此本次增加可独立生成的 Xcode 预览目标，编译与稳定版相同的原生代码，并额外启用 `LETTER_APP_INTENTS_PREVIEW`。预览应用 bundle ID 为 `com.xxtx.letter-assistant.intents-preview`，只用于开发验收，不打正式安装包、更新清单或签名/发布流程。默认 swiftc 生产构建仍不启用此宏，也不会宣称系统快捷指令已经可用。App Intents 最低要求 macOS 13，正常旧系统版本不受影响。

## 验证（开发者）

在安装 Xcode 的 macOS 中，运行命令（使用独立且不存在的新目录）：

```sh
python3 -B prototypes/app-intents/build.py --output /tmp/letter-intents-proof
```

该工具构建 macOS 编辑器资源、生成独立 Xcode project、执行 Xcode build，要求日志真实出现 `ExtractAppIntentsMetadata` 及应用内非空 `Metadata.appintents`，再进行开发用 ad-hoc 签名。任一环节失败即不产生可供发行的安装包。不要将此独立应用作为正式更新使用。仅验证编译器元数据而不对预览应用签名或启动时，可追加 `--metadata-only`；此模式不注册或调用系统快捷指令。

可选地在专门的测试账户安装/运行预览，打开系统快捷指令并寻找五种预设操作。若系统未发现、调用不起或当前机器未提供已登录的系统会话，**仍记为未验证**，不能仅因 Xcode 编译/metadata 通过就称系统功能已可用。托管 GitHub Actions 只用合成测试，在 Mac runner 上验证 Swift 直接 perform/过期和忙碌处理，进行真实 Xcode metadata 提取，并尝试经系统 CLI 观察应用快捷指令。CLI 的用户快捷指令列表并不等于全部 App Intents；实际系统发现及实体设备体验要据实验收。

Linux 上可执行 `python3 -B tests/app-intents-project.py` 与 `node tests/app-intents-bridge.cjs`，只验证生成工程结构及固定编辑器桥接，无 Apple SDK 编译或系统注册。
