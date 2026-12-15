# Mac App Store 资料草案

以下内容适用于简体中文商店版，需由发行者在开通开发者账户后确认。提交前应以实际签名包复核。请勿把个人身份证明、私人地址、证书或真实文书提交到源码仓库。

## 产品信息

| 字段 | 建议内容 |
| --- | --- |
| 平台 | macOS |
| 名称 | 工作联系函助手 |
| 副标题 | 离线起草、排版与归档 |
| 主类别 | 效率 |
| 主语言 | 简体中文 |
| 关键词 | 公文排版,会议纪要,整改日报,通知模板,发文台账,工程表单,离线编辑 |
| 隐私政策 | [查看公开页面](https://github.com/XXTX-TOP/letter-assistant/blob/codex/mac-app-store-1215/docs/mac-store/privacy.md) |
| 技术支持 | [查看公开页面](https://github.com/XXTX-TOP/letter-assistant/blob/codex/mac-app-store-1215/docs/mac-store/support.md) |
| 价格 | 拟免费，无订阅或内购。发行者确认后设置。 |

名称是否可用、SKU、版权年份和法律主体以实际登记为准。公开链接当前指向开发分支，提交前应切换至长期维护的网址或保留本分支，并用未登录浏览器复核。支持页须满足销售地区的联系方式要求。参阅[苹果版本资料说明](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/)。

## 产品描述建议

从工作联系函、公告、会议纪要和工程表单开始，在左侧填写内容，右侧查看 A4 排版。常用文书无需反复设置标题、表格和落款。

- 在模板中填写日期、收文单位、事项和附件说明，检查落款是否跨页。
- 整改日报可按录入的统计数据计算未销项和销项率，空白数据保留待填状态。
- 为通知添加自己有权使用的页眉图片，保存草稿便于继续修改。
- 打开支持的 DOCX 文件并另存副本。导出可编辑的 DOCX 或用于打印的 PDF。
- 通过本机发文台账查找导出记录，核对稿件与附件。实际送达、签收和验收应依据相应凭证登记。

核心编辑和导出可离线使用，无需登录。不同设备上的字体会影响 DOCX 分页，正式发送前请复核成品。按当前许可仅供非商业使用，商业用途需另获授权。

## 给审核人员的操作说明

这是原生 macOS 文稿应用，编辑页面和模板均在包内。没有登录、付费、订阅或必须连接的外部服务，也不需要安装其他办公软件。沙盒客户端权限用于运行 WebKit 本地页面，编辑器不依赖在线内容。

1. 在“工作联系函”填写收发文单位、日期、主题和一段虚构正文，查看右侧预览。
2. 点击“导出 Word”，在系统对话框选择保存位置。从“发文台账”核对本次导出。也可以导出 PDF。
3. 新建“对外通知”。在页眉标识处选择自有图片，检查预览，再另存草稿。
4. 从“帮助”菜单打开“隐私政策”“使用与支持”和“第三方声明”。

用户自己选择文稿、导出位置或加密备份目录。可在本机选择记住加密目录的授权，默认关闭，不保存口令。商店版没有独立更新器、局域网发现、自动安装加载项或控制其他办公软件的功能。

## 发行者需逐项确认

- **名称、图标与内容权利**　核对代码、图标、模板文字和第三方库的分发授权。内置声明与素材筛查不能替代授权凭据。见[内容权利要求](https://developer.apple.com/app-store/review/guidelines/#intellectual-property)。
- **非商业许可**　仓库继续使用[现有许可](../../LICENSE)，允许非商业插件二次开发，同时限制商业办公用途。若希望商店用户受相同限制，需核定发行主体、适用地区、联系方式及[苹果自定许可最低条款](https://www.apple.com/legal/macapps/minterms/)，在 [App Store Connect 配置许可](https://developer.apple.com/help/app-store-connect/manage-app-information/provide-a-custom-license-agreement/)。未配置的地区适用苹果标准许可。
- **隐私**　当前版本不向开发者回传文稿或设备使用记录，无广告、跟踪或第三方分析 SDK。用户主动发邮件和选择第三方同步目录的行为另见[隐私政策](privacy.md)。结合最终代码和支持流程复核[隐私问卷](https://developer.apple.com/app-store/app-privacy-details/)。应用内清单记录了读取容器与用户选中文件时间戳、保存和清除本应用目录授权偏好的用途。
- **加密**　可选归档使用系统 CryptoKit 的 AES-GCM、HKDF、HMAC 及 CommonCrypto 的 PBKDF2。文件完整性还使用 SHA-256。应按实际构建和销售地区完成[加密出口合规判断](https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance/)。工程没有预填豁免结论。
- **分发地区和年龄分级**　确认可用地区、内容分级、审核联系人、支持联系方式和协议。中国大陆等地区可能有额外资料，按[苹果对各地区的提示](https://developer.apple.com/help/app-store-connect/reference/app-information/app-and-compliance-information)核对。
- **商店截图**　使用合成资料截取真实界面。按[苹果 Mac 截图要求](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)检查大小、语言和应用版本，在签名版中复核页面与描述相符。请勿加入真实住户或未获授权的标识。
