#!/bin/bash
set -euo pipefail
if [[ "$(uname -s):$(uname -m)" != Darwin:arm64 ]]; then
  echo "需要原生 Apple Silicon 会话。请退出 Rosetta 后重试。" >&2
  exit 2
fi
cd "$(dirname "$0")/.."
mode="${1:-run}"
case "$mode" in
  run|--debug|debug|--logs|logs|--telemetry|telemetry|--verify|verify) ;;
  *) echo "usage: $0 [run|--debug|--logs|--telemetry|--verify]" >&2;exit 2;;
esac
# Do not stop the installed editor. A preview with unsaved changes can veto quit.
quit_preview() {
  if pgrep -x LetterPreview >/dev/null;then
    /usr/bin/osascript -e 'tell application id "com.xxtx.letter-assistant.preview" to quit'
    for attempt in {1..30};do
      if ! pgrep -x LetterPreview >/dev/null;then return;fi
      sleep 0.1
    done
    echo '预览程序仍在运行，请先保存工作。' >&2
    exit 1
  fi
}
quit_preview
app=$(LETTER_PREVIEW=1 bash packaging/macos.sh arm64 | tail -n 1)
binary="$app/Contents/MacOS/LetterPreview"
test -x "$binary"
if [[ "$mode" == debug || "$mode" == --debug ]];then exec lldb -- "$binary";fi
/usr/bin/open -n "$app"
case "$mode" in
  --logs|logs) exec /usr/bin/log stream --info --style compact --predicate 'process == "LetterPreview"';;
  --telemetry|telemetry) exec /usr/bin/log stream --info --style compact --predicate 'subsystem == "com.xxtx.letter-assistant.preview"';;
  --verify|verify)
    sleep 2
    pgrep -x LetterPreview >/dev/null
    quit_preview
    echo '独立预览启动与退出成功'
    ;;
esac
