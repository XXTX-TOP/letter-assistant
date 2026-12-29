# 文档中心界面接线和单页复核

界面只读宿主提供的快照。挂载时不读取用户文稿、本地路径、系统最近记录或浏览器存储。切换界面语言只换显示文字，动作始终使用宿主提供的原始编号。离线页和使用同一编辑器页面的桌面壳共用这套视图，独立原生客户端可单独读取同一份词典。

## 接入

依次加载 `src/document-center/style.css`、`strings.js` 和 `view.js`。宿主在自己的容器里挂载和更新。

```js
const center = globalThis.mountLetterCenter(root, {action, thumbnail});
center.update({ui, rows, templates, active, busy, notice});
root.querySelector('.lc-title').focus({preventScroll: true});
// 离开中心时由宿主收回焦点和可见性。最终卸载时调用
center.destroy();
```

- `ui` 是已解析的界面语言。支持 zh-Hans-CN、zh-Hant-HK、zh-Hant-MO、zh-Hant-TW、en-GB、en-US、en-SG、pt-MO。缺省沿用简体中文。可调用 `globalThis.letterCenterStrings(ui)` 获取冻结的扁平词典。`count` 含 `{count}` 占位符。
- `rows` 中每项固定唯一 `id`，另含 `title, kind, project, format, modified, accessed, favorite, missing, version`。修改、访问时间均为毫秒，0 表示无可靠记录。若旧稿的访问时间源自首次迁移时的保存时间，须提供 `accessOrigin: 'saved'`，界面会标明保存时间。可用 `source, pinned` 区分恢复稿、手动保存和历史版本。同名文稿独立路由。
- `templates` 中每项含非空 `id`、显示名 `label` 和分类 `group`。宿主负责按语言提供本地化显示名。空白公函保留空字符串编号。模板搜索也能匹配原编号。
- `active` 仅在有当前编辑会话时为真。`busy` 防止并行打开或保存。`notice` 是宿主已脱敏的纯文本提示。更新时保持已输入的搜索内容、筛选、浏览方式和排序。
- `action(name,id)` 可同步或返回 Promise。动作有 `open(id)`、`favorite(id)`、`pick()`、失效记录重新选择的 `pick(id)`、`create(id)`、`resume()`、`settings()`、`clear()`。选择新文件后由宿主核对身份，不得静默覆盖同名记录。清除对话框默认聚焦取消，仅点击确认后发出 `clear`。宿主清空最近与历史记录，保留文件、恢复点、本机草稿和收藏。
- `thumbnail(row, signal)` 仅在可见时请求。保留完整图片的纵横比，不裁切。只接收 JPEG、PNG、WebP 的 Base64 数据地址。滚出、移除、版本切换或卸载时中止，宿主应响应信号并及时结束 Promise。空值、格式不支持、失败或没有可见性观察能力时使用文件类型占位，不显示模拟正文。
- 宿主负责在文档中心开启时令后台编辑器失去交互能力，隔离全局快捷键和文件拖放，并在关闭后恢复原输入焦点。新建和清除对话框由中心内部管理。主题使用根元素 `data-theme` 的 light 或 dark。中心不参与打印。

## 预期行为

最近文档按有效时间取前 12 条，历史记录包含全部有有效时间的条目。收藏和全部文档可显示没有时间记录的文稿。先确定栏目范围，再按查询、项目、文种、文件类型和日期过滤，最后按选定规则排序。日期按本机日历计算，近 7 天和近 30 天都含今天。已清除访问时间的文稿仍可在全部文档里按修改日期筛选。

导航支持方向键、Home 和 End。Ctrl 或 Command 配合 F、N、O 分别用于搜索、新建和打开。Esc 取消弹窗。清除或新建均不会由输入框的回车键直接触发。缩略图和装饰图不参与读屏，文稿按钮提供完整标题、来源、类型和时间。

## 稳定选择器

| 场景 | 选择器或属性值 |
| --- | --- |
| 中心与标题 | `.la-center`、`.lc-title` |
| 栏目 | `data-lc-tab` 取 recent、history、favorites、all |
| 常用动作 | `data-lc-action` 取 new、pick、resume、settings、clearHistory、clear、cancel、filters、reset、list、grid |
| 文档行 | `data-lc-row` 保存原编号。行内动作 open、relocate、favorite |
| 查询与筛选 | `data-lc-input` 取 search、sort、project、kind、date、format、searchTemplates、group |
| 排序与日期 | 排序值 accessed、modified、title。日期值为空或 today、week、month |
| 弹窗 | `.lc-dialog[open]`，`data-lc-dialog` 取 templates 或 clear |
| 模板 | 弹窗中 `data-lc-template` 保存原编号，空白公函为空字符串。空首页的快捷模板另用 `data-lc-shortcut` |

## 复核

`node tests/document-center/view-strings.cjs` 检查八种语言、词典完整性和缺省回退。`node tests/document-center/view.cjs` 需要已有的 playwright-core 和无界面 Chromium。可通过 `LA_CHROME` 指定可执行文件，通过 `LA_CENTER_SHOTS` 指定临时截图目录。脚本只创建一份离线合成页面，复用编辑器基础样式，不调用真实编辑器、文件选择器或存储层。全量交付仍需由整合方在对应平台验证文件打开、保存、重启和实际辅助技术行为。
