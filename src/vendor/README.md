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
