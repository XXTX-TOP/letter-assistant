#!/bin/bash
# PR inputs, install tests and native windows stay on disposable VMs.
set -euo pipefail
test "$RUNNER_OS" = macOS
bash "$(dirname "$0")/mac-ci-runtime.sh"
test "$(uname -m)" = "$1"
echo "CI $RUNNER_ENVIRONMENT $(sw_vers -productVersion) $1 / $GITHUB_SHA"
xcode=$(python3 - <<'PY'
import re
from pathlib import Path
choices=[]
for path in Path('/Applications').glob('Xcode*.app'):
    match=re.fullmatch(r'Xcode_(\d+(?:\.\d+)*)\.app',path.name)
    if match:
        version=tuple(map(int,match[1].split('.')))
        if version[0]>=26: choices.append((version,path))
print(max(choices)[1] if choices else '/Applications/Xcode.app')
PY
)
echo "DEVELOPER_DIR=$xcode/Contents/Developer" >> "$GITHUB_ENV"
export DEVELOPER_DIR="$xcode/Contents/Developer"
xcodebuild -version
sdk=$(xcrun --sdk macosx --show-sdk-version)
test "${sdk%%.*}" -ge 26
