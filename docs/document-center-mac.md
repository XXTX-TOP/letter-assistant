# Mac 文档中心

适用于 Apple 芯片、macOS 26 及以上。SwiftUI 页面由现有应用窗口托管，每个窗口保留自己的查询、选择和导航状态。主程序统一处理菜单、草稿保护、文件权限、原件身份、主题、语言持久化和图像生成。页面不持有文件路径、书签、原稿内容或保存权限。

## 窗口接入

正式包及原生测试宿主的 Swift 编译列表应各包含 `packaging/DocumentCenter.swift`。页面沿用主窗口标题栏，不注册第二套全局快捷键。主程序保持对 `NativeDocumentCenter` 的强引用，回调以弱引用捕获主程序。

```swift
let center = NativeDocumentCenter(
    action: { [weak self] command, value in self?.routeCenter(command, value) },
    thumbnail: { [weak self] id, version in await self?.centerImage(id, version) }
)
window.contentViewController = center.viewController
center.update(snapshot)
center.focus()
```

以上方法名用于说明宿主边界。显示后调用 `focus()` 聚焦搜索框。中心在前台时，宿主可将 ⌘F 接到 `focusSearch()`，⌘N 接到 `showTemplates()`，⌘O 继续走已有文件选择器。成功切回编辑器、切换内容控制器、关闭窗口前调用 `hide()`。取消选择或取消保存时保留当前页面。列表和模板选择共享一个窗口，取消选择模板不创建文稿。

## 数据与权限

`update(_:)` 接收完整快照。UI 和回调在主线程执行。

| 字段 | 约定 |
| --- | --- |
| ui / strings | 已解析的界面语言、与离线页共用的无前缀字符串表。标题、模板名、项目和文种由宿主提供显示值 |
| language / theme | 语言偏好为 auto 或八种地区语言代码。主题为 system、light、dark。设置弹层发出选择，由宿主确认并回传新快照 |
| active / busy / notice | 有可返回的编辑现场、执行中标识、本地化提示。宿主应在打开、另存或替换前及时设置忙碌状态，并自行防止重复操作 |
| rows | id、title、kind、project、format、modified、accessed、favorite、missing、version。时间为毫秒，缺失为 0。version 为缩略图版本字符串。可选 accessOrigin、source、pinned 见下文 |
| templates | id、label、group。以稳定的非空 id 路由，允许重名。空 id 只给空白公函 |

最近文档先取最后 12 个有记录时间的条目，再搜索、筛选和重排。历史包含全部 accessed 大于零的条目。旧草稿按可靠保存时间迁移时应同时带 accessOrigin=saved，界面标明“保存时间”。缺失时间不伪造当前日期。收藏和全部文档保留无访问时间的记录。日期筛选按本地自然日计算，含今天的近 7 天或近 30 天，优先使用访问时间，无访问时间时使用修改时间。同名稿件依据 source 与 pinned 显示“恢复稿”“手动保存”或“历史版本”。

| 动作 | 宿主处理 |
| --- | --- |
| open(id) | 校验来源、当前版本、授权、文件身份及未保存变更后进入已有打开路径 |
| pick("") / pick(id) | 普通选择文件或为缺失项重选。id 只标记原记录。重选后独立核对身份，不能将另一份文件视作同一原稿继续覆盖保存 |
| create("") / create(id) | 空白公函或真实模板，由宿主按原流程检查替换 |
| favorite(id) / clear("") | 切换收藏，或在界面明确确认后仅清除访问记录。原文件、本地草稿和收藏保留。确认后快照已变化时需重新确认 |
| resume("") | 仅在当前有编辑现场时返回 |
| language(code) / theme(mode) | 页面内“设置”弹层直接发送选项。宿主应用选择并回传实际结果，不修改文稿语言或内容 |

`thumbnail(id, version)` 仅为进入可见区域且版本非空、文件可用的条目发起。并发至多三项。宿主应异步提取首张纸面，核对版本，响应任务取消，返回等比小图或 nil，不在主线程解码大图。页面保持整页比例，未收到图时只显示真实格式或未知标识。滚出、切换页面或隐藏时取消订阅和释放视图图像，忽略迟到的结果。未退出的任务继续占用并发名额。

## 单项复核

在获准的 Mac ARM 环境使用临时输出目录。此条仅编译独立页面和合成断言，不创建窗口。

```sh
work=$(mktemp -d)
swiftc -parse-as-library -target arm64-apple-macos26.0 -module-cache-path "$work/cache" \
  packaging/DocumentCenter.swift tests/document-center/NativeCenterCheck.swift \
  -o "$work/NativeCenterCheck" && "$work/NativeCenterCheck"
```

合成断言涵盖记录归属、跨夏令时的日期边界、按语言检索、同名稿件与模板、重选文件、忙碌和过期阻断、主题与语言回调、缩略图取消及并发限制。缩略图使用无图回调，真实绘制仍需单独验收。

在已获准的隔离 Mac 客机还应核对以下事项。

- 从冷启动、已编辑未保存、打开失败及取消替换四种现场进入与返回，核对焦点和菜单，验证清除前后原件、草稿及收藏均保持。
- 用不同宽高比、改版、缺失和无预览的样稿验证整页显示、快速滚动、列表与网格切换和重新授权。重选另一文件时核实保存目标不继承旧原件。
- 窗口缩至原界面最小尺寸，检查长标题和八种语言切换，检查明暗外观、高对比度、减少透明度、键盘及 VoiceOver。切换界面语言时确保文稿内容不变。
