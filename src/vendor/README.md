# 离线解压组件

`inflate.js` 仅打包 [fflate](https://github.com/101arrowz/fflate) 0.8.4 的 DEFLATE 解压函数。原作者 Arjun Barrett，随附 [MIT 许可](fflate-LICENSE.txt)。构建单文件页面时写入同一份许可。应用运行与日常打包均不需要 npm 或联网。

重建组件时在独立临时目录执行以下命令，然后核对输出并复制 `inflate.js` 和 `node_modules/fflate/LICENSE`。

```sh
npm install --no-audit --no-fund --ignore-scripts --save-exact fflate@0.8.4 esbuild@0.28.2
echo "export { inflateSync } from 'fflate';" > inflate.mjs
node_modules/.bin/esbuild inflate.mjs --bundle --platform=browser --target=es2019 --minify --global-name=LetterInflate --outfile=inflate.js
shasum -a 256 inflate.js
```

本次产物的 SHA-256 为 `7b01278e7df0c7d92d226c40713435d45bfd245b547b7e6a472f8b8a14ae45c8`。

## 大文件摘要

在隔离工作线程里按需加载 [js-sha256 1.1.0](https://github.com/emn178/js-sha256)，作者 Chen, Yi-Cyuan，随附 [MIT 许可](sha256-LICENSE.txt)。直接取 npm 发行包中的 `package/build/sha256.min.js` 和 `package/LICENSE.txt`，没有执行任何安装脚本。编辑器运行时无需联网。重新获取时先核对包的完整性，再核对构建脚本中的文件摘要。

- `js-sha256-1.1.0.tgz` 的 SRI 为 `sha512-1RbCPZbbTi4BuTGrbREOz/AvAuLFcKowsALy9LhBrRMmlTMiNSwA1MwcqYbCFfVg6rvbFwJ/qqJlw8aBz3S9oA==`。
- 对应上游提交为 `0f3bc529d45a5b9580462506f4bdd5d3eb84942e`。
- 组件只用于流式文件校验。设备身份、传输加密及更新验签各自使用系统或平台标准库。

## 可选的 Word 精简嵌字

仅在选择精简嵌字时使用 [harfbuzzjs 1.6.4](https://github.com/harfbuzz/harfbuzzjs/tree/3f162fa2c6ba68b40839fe2c11502a26632e20df) 的原版 `package/dist/harfbuzz-subset.wasm`。上游固定的 [HarfBuzz 源码](https://github.com/harfbuzz/harfbuzz/tree/35f656a1a2bab548ea7f54a6dd3fba2b09680d14) 及两份许可分别见 [harfbuzzjs-LICENSE.txt](harfbuzzjs-LICENSE.txt) 和 [harfbuzz-LICENSE.txt](harfbuzz-LICENSE.txt)。核对 npm 公共发行包的 SHA-512 后只取上述文件和许可证，不执行安装脚本。

- 发行包完整性为 `sha512-T/PyfhVt1gGR2Tkf5KJUj1DQFkVBXHw552lS1iLEEDhV1Lukb3eq1pk2ov85kgbT2YUiZtJBTak9w+M7YgzUEQ==`。
- 构建时核对 WebAssembly 的 SHA-256 为 `62415fe6bad92ef16f3e5d2dbed6c66a4adec7f5a59c6d27084811c92cce1ba5`。模块无需任何宿主导入，按文稿分配实例，调用后释放。离线版只允许编译 WebAssembly，不开启字符串脚本求值。
