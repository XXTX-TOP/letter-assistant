#!/bin/sh
# CLI only. Do not open a web page, a file picker or an installer.
set -eu
umask 077
case "$#" in
  0) ;;
  *) printf '%s\n' '用法：直接运行 script/LA05-Check.command，无需目录或账号。' >&2; exit 2 ;;
esac
unset NODE_OPTIONS NODE_PATH
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
export PATH
cd "$(dirname "$0")/.."
if ! command -v node >/dev/null 2>&1 || ! node -e '
 const [major,minor]=process.versions.node.split(".").map(Number)
 process.exit(major>22 || (major===22 && minor>=15) ? 0 : 1)
' >/dev/null 2>&1; then
  printf '%s\n' '本机演练未运行。需要开发环境已有 Node.js 22.15 或更高版本。未下载或安装软件。' >&2
  exit 2
fi
exec node ./tests/personal-sync/run-acceptance.cjs
