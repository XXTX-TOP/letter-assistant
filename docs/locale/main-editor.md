# 主编辑器的语言与地区

离线页面内含全部界面译文。普通编辑时按用途和当前语言读取，不联网。首次点开“地区文书”才创建对应编辑区。返回主稿后，当前窗口继续保留尚未保存的地区内容。切换语言时保留原稿、纸张和模板编号。诊断中心记录首次初始化和后续读写各自的结果。关闭日志面板后，已转到正文的焦点和选区仍由编辑器控制。

在普通版和 Mac 版的主编辑区顶部打开“语言与地区”。界面可选简体中文、香港繁体中文、澳门繁体中文、台湾繁体中文、英国英语、美国英语、新加坡英语和澳门葡语，也可以跟随系统。初次使用延续简体中文。文稿语言和地区默认分别为简体中文和中国内地。纸张跟随地区时美国使用 Letter，其他六地使用 A4，也可手动指定。

界面切换作用于常用菜单、主页操作、文种目录、编辑标签和部分提示。未覆盖的提示继续显示原文。地区文稿的选择和具体版式由地区编辑器处理。改变设置不会重写打开的文稿、套用其他模板或转换编号。默认区域偏好只影响新建地区稿件，原有模板继续使用原版式。浏览器拒绝本地存储时，本窗口仍可切换，面板会提示未保存。

## 接入顺序

1. 主程序生成完整 HTML 后调 `src/app-locale/bundle.py` 的 `embed(html,root,native)`，再加载地区模块。模块仅依赖同一份源码中的资源，复用 `src/locale/bundle.py` 及 `tools/locale_content.py`。构建时应保留 `officeNews`、`ledgerDigestSource` 两处静态标记。
2. `window.letterAppLocale.get()` 返回当前生效的 `{ui,document,region,paper}`。四个偏好只保存到 `letter.assistant.languages.v1`。界面切换使用 `.setUI('en-SG')` 或 `.setUI('auto')`，菜单调用 `.open()`。地区按钮挂在 `#laRegionalSlot`，在 document 监听 `la-locale-change`，事件的 detail 与 get() 相同。地区弹窗管理自身的焦点和 `la-region-visibility`。
3. 导航层以 `button.dataset.laOriginal` 保留翻译前的快捷名，以 `button.dataset.templateKind` 保留已有完整文种 ID。宿主应以原名或固定 ID 路由，通过 `.templateName(id,ui)` 获取译名。项目搜索沿用原文匹配，再加 `.keywords(id,group)` 的可读名。交互显示调用 `.text(key,原文,参数)`，未知键回退原文。
4. 静态标签在加载编辑器数据之前绑定。动态更新只观察目录和少数界面控件，不扫描新用户内容。原始输入值、落款按钮、草稿字段、打印区域和预览内容不参与翻译。设置对话框保留原输入控件及撤销栈。

## 单稿检查

使用已有的 playwright-core 及无界面 Chromium。浏览器路径可由 `LA_CHROME` 指定。检查使用临时独立配置、单份虚构稿和离线页面。

- `node tests/app-locale/smoke.cjs` 从主编辑页和文种列表函数生成轻量检查页。验证语言切换、文号、选区、撤销、原始模板 ID、可访问短按钮、纸张覆盖、重载、存储拒绝和 360 像素宽设置窗口。
- `node tests/app-locale/smoke.cjs dist/LetterAssistant.html` 对集成版页面执行单稿复核，含译名搜索。须先接入应用与搜索适配。Mac 原生菜单、真实输入法、地区编辑器的导出和跨平台字体仍由对应平台单独复核。
