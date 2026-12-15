#!/bin/bash
# Only run on a fresh GitHub-hosted desktop. Never install over a user's app.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == macOS ]]
[[ $# == 2 && -f $1 && "$2" == "$(uname -m)" ]]
app=/Applications/工作联系函助手协作版.app
test ! -e "$app"
test ! -e /Applications/工作联系函助手.app
sudo installer -pkg "$1" -target /
test ! -e /Applications/工作联系函助手.app
test ! -e "$app/Contents/Resources/update-ed25519.pub"
test ! -e "$app/Contents/Resources/LetterAssistant.xml"
test "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" = com.xxtx.letter-assistant.lan
test "$(plutil -extract CFBundleSupportedPlatforms.0 raw "$app/Contents/Info.plist")" = MacOSX
codesign --verify --strict --deep "$app"
codesign --verify --strict "$app/Contents/MacOS/LetterPeer"
for exe in LetterLAN LetterPeer; do
  test "$(lipo -archs "$app/Contents/MacOS/$exe")" = "$2"
done
cmp "$app/Contents/Resources/LetterAssistant.html" dist/macos/LetterAssistant.html
python3 -B packaging/mac-installer.py --check-app "$app"
open -n "$app"
sleep 5
pgrep -x LetterLAN
if pgrep -x LetterPeer; then echo "Peer started before user opt-in"; exit 1; fi
# Exercise the installed child and its local pipe without joining the runner's network.
storage="$RUNNER_TEMP/Peers.noindex"
printf '%s\n' '{"cmd":"status"}' | "$app/Contents/MacOS/LetterPeer" --storage "$storage" |
  python3 -c 'import json, sys; sys.exit(0 if json.load(sys.stdin).get("event") == "error" else 1)'
test ! -e "$storage"
osascript -e 'tell application id "com.xxtx.letter-assistant.lan" to quit'
echo "Verified $2 LAN app launch, isolation and consent before networking"
