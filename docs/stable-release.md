# 正式版发布校验

由 GitHub 托管运行器执行。入口为 [Portable letter package](https://github.com/XXTX-TOP/letter-assistant/actions/workflows/cloud.yml)，主校验任务只有 contents:read、actions:read。GitHub 未公开草稿要求推送权限，单独的 draft-reader 任务使用短时 contents:write 令牌，只向固定仓库发 GET 请求，不检出代码、不调用其他 Action、不保存程序包。它只回传必要元数据、更新描述和校验表。工作流没有合并、建标签、编辑发行页或签名操作。发布负责人保管私钥，按用户批准的具体版本执行发布。发布事件原有的平台检查与 Word 部署独立保留。

## 一次发行只用一份输入

1. 锁定正式候选提交、源码树和分支。原始包来自同一提交的托管结果。先在独立目录收齐未签发清单。当前为 15 件，具体文件名由 `packaging/release_assets.py` 定义。旧 Windows 安装包、Linux 测试包、个人资料不得混入。
2. 单独留存旧正式版、Word 站点和可恢复草稿。确认有对应授权和独立复核。发布负责人在受控设备上生成 Mac 应用内更新签名与校验表，创建目标为完整提交号的唯一未公开 GitHub 草稿，上传清单中的全部文件。只上传公开交付件。Apple 公证、开发者签名、Windows 签名与应用内更新签名分别记录。
3. 选择含校验代码的受审分支。三个阶段必须使用同一校验程序提交。候选与校验程序可来自不同提交，版本号、许可、验签器、公钥、清单程序及长测规则必须相符。不要为了引入校验代码重写正在验收的候选。
4. 仅向工作流提交公开版本号、完整提交号、树、发布文件名、字节数、SHA-256、运行编号和尝试次数。不得附整个本机目录、聊天记录、审阅材料、文稿或私钥。工作流的输入可能随运行元数据保留。

## 三阶段

下面各命令只分派到 GitHub。也可在 Actions 手动选择对应参数。示例环境变量从本次交接单取，不能沿用旧版值。

### 1. 签发件核验 intake

`INVENTORY_PATH` 指向开发与独验双方认可的原始 inventory.json。顶层仅有 sha、tree 和 artifacts。每个文件的值仅有 size 和 sha256。不得从草稿上传结果倒推原始清单。另填签发人提供的 SHA256SUMS.txt 摘要。运行编号按 regression、platforms、windows、win-native、peer、soak 排列，逐个附上斜线和 run_attempt。前五项已成功才开始，允许 120 分钟 projects 长测仍在运行。

```sh
gh workflow run cloud.yml -R XXTX-TOP/letter-assistant --ref "$VERIFIER_REF" \
  -f phase=intake -f release_id="$DRAFT_ID" -F inventory="@$INVENTORY_PATH" \
  -f seal="$SUMS_SHA256" -f runs="$PINNED_RUNS"
```

如果大文件尚在上传，可先把上面的 phase=intake 改为 phase=origins，提前校验原始构建来源和目标草稿。收到所有文件后以 phase=intake、release_id=同一个草稿编号和 previous=来源运行编号接续，不要再传其他参数。origins 阶段没有校验草稿附件，不能用于发布。

本阶段检查托管任务身份、来源档案、草稿附件、更新签名和旧渠道。成功只代表签发件已核。保存操作返回的运行编号。任何提交或草稿内容、附件编号、说明、签名、重跑次数变动都需要重新核验。

### 2. 发布前核验 ready

长测完成后使用上一步运行编号。不要复填草稿清单。

```sh
gh workflow run cloud.yml -R XXTX-TOP/letter-assistant --ref "$VERIFIER_REF" \
  -f phase=ready -f release_id="$DRAFT_ID" -f previous="$INTAKE_RUN_ID"
```

程序读取 GitHub 封存的上一阶段回执，核实 120 分钟实测记录、实际测过的离线编辑器、基线、旧正式版、Linux 预发布、站点与草稿。失败、跳过、取消、未运行、改版和证据过期均暂停。技术通过后仍由开发 4 复核，用户批准的具体范围内仅发布 1 可执行。不得用通过的 CI 替代用户授权。候选与发布说明发生变化，停止后从第一阶段重来。

### 3. 发布后核验 public

正式版切换后等待实际发布事件触发的 cloud、platforms、windows 完成，然后使用 ready 的运行编号。自动回读官方公开下载，不使用开发者本机缓存。

```sh
gh workflow run cloud.yml -R XXTX-TOP/letter-assistant --ref "$VERIFIER_REF" \
  -f phase=public -f previous="$READY_RUN_ID"
```

核验匿名下载、版本标签、主线、正式下载入口、旧版文件和 Word 站点。发布事件按现有工作流跳过 Apple 芯片安装，单列记录。正式发布后异常需由发布负责人按回退记录处置，不自动删版、改标签、重签或回写用户数据。

## 故障处理与复用

- 工作流摘要给出失败步骤。失败时保留原任务链接，从首个错误查起。缺少读取草稿的权限时停止，不能通过先公开把问题绕过去。
- 回执以 stable-阶段-尝试次数 命名。下阶段校验托管任务身份和回执压缩包摘要。保存期为 30 天，上游安装包、长测附件各有更短有效期，应在发版窗口内完成。已核验过的 7 份原始档案无需重新打包。
- 只有 selftest 用于无凭据合成测试。archive 延用正式离线版的旧检查入口。两个入口均不能生成正式放行回执。
- 若需调整任务矩阵、支持版本或发布模式，同步修改测试契约、负例和文档。请勿把 Linux 预发布或运行中的长测计入正式版通过项。
