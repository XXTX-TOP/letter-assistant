# 本机历史函件语义检索（独立实验版）

这是一个可选的 Python 伴侣程序，还不是内置模型或一键安装功能。编辑器默认仍使用原有关键词筛选，绝不自动扫描资料。当前只支持台账中归档有正文快照的工作联系函。不支持直接索引磁盘目录、Word 原稿、照片、附件或其他业务数据。

## 使用流程

1. 准备 Python 3.11 的独立虚拟环境，明确安装 CPU 版 PyTorch、Transformers 和 Safetensors。发行包不包含这些依赖和模型。以下是 Linux CPU 实验配置；其他系统需要相应的官方 CPU wheel，尚未完成平台验证。

   ```sh
   python3 -m venv ~/letter-semantic-venv
   . ~/letter-semantic-venv/bin/activate
   python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.8.0
   python -m pip install transformers==4.55.4 safetensors==0.6.2
   ```

2. 在联网时单独准备模型（目录必须为空）。仅这一步连接模型提供方，没有读取文书。

   ```sh
   mkdir -p ~/letter-semantic-private
   chmod 700 ~/letter-semantic-private
   python tools/semantic-search/search.py prepare --model ~/letter-semantic-private/model
   ```

3. 打开发文台账，选择本人明确同意纳入检索的某份工作联系函，点击「导出语义检索材料（实验）」并确认，把文件保存至受保护的本机目录，使用不同文件名。当前逐函选择，不存在自动批量导出。材料含正文、标题、记录 ID 及原始快照摘要。它可能包含敏感信息；不要保存到公开目录、Git、共享目录或自动云同步目录。不需要的材料应手动删除。
4. 仅把明确选择的材料路径传入索引程序。成功重建会原子替换以前的索引，未包含的旧记录将被移除。索引文件仅保存记录 ID、归档摘要和嵌入向量；向量也属于敏感资料，不能视作匿名化或加密。

   ```sh
   python tools/semantic-search/search.py build --model ~/letter-semantic-private/model --index ~/letter-semantic-private/index.json ~/letter-semantic-private/函件1.json ~/letter-semantic-private/函件2.json
   ```

5. 运行检索程序，在不回显的终端提示中输入要找的事项（不要把客户机密或查询词写入命令行历史）：

   ```sh
   python tools/semantic-search/search.py search --model ~/letter-semantic-private/model --index ~/letter-semantic-private/index.json --output ~/letter-semantic-private/results.json
   ```

6. 返回发文台账，点击「导入语义检索结果（实验）」，选择结果文件。只有当前台账中记录 ID 和原始摘要均相符的函件可打开。结果按余弦相似度排序，不是准确率或法律意义上的相关性结论。旧版或缺失文书不会凭空重建；可以继续用原关键词查找。
7. 退出实验：运行下方命令仅删除索引。另行删除导出的原始材料、结果文件和模型目录（按单位资料保存要求处置），不影响原台账。文件删除不等于安全擦除，可能存在系统备份或快照。

   ```sh
   python tools/semantic-search/search.py clear --index ~/letter-semantic-private/index.json
   ```

## 模型来源与技术边界

- [BAAI/bge-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5)，官方模型卡列明 MIT、24M 参数、512 维，官方固定 revision `7999e1d3359715c523056ef9478215996d62a620`。
- [官方 Safetensors SHA256](https://huggingface.co/BAAI/bge-small-zh-v1.5/blob/main/model.safetensors) 固定为 `354763b9b1357bc9c44f62c6be2276321081ed2567773608c0d0785b61d5a026`；准备步骤固定 revision，从 HTTPS 下载有限白名单文件、校验权重摘要，并记录其它文件摘要用于后续完整性检查。仅允许标准 BERT 类、safetensors，不使用 pickle 或远程自定义模型代码。不要从不明来源手动构造模型目录。
- 推理仅在本地 CPU，配置离线模式、禁用遥测、不调用云端服务。标题和正文分段（300 字符、重叠 50），CLS 向量 L2 归一化，查询按官方中文检索前缀计算。每份函件取最高切片相似度，线性排序。实验限制 1000 份、4000 切片；不支持增量自动监视、全文附件提取、CoreML/ONNX、全平台安装、加密索引或自动发送。
- 合成向量测试只验证数据流程，不是模型精度测试；独立托管 real-bge job 下载固定权重并验证三个合成中文同义查询，真正推理阶段阻断网络连接。以实际 Actions 结果判断是否完成验证，不宣称模型已经内置或生产可用。

可选伴侣的更改不改变编辑器 CSP、普通搜索、文书生成、发出登记、签名或发布流程。
