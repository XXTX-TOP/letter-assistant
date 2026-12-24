#!/usr/bin/env bash
# Only the isolated hosted test runner; exercise the actual installed tools.
set -euo pipefail
[[ "${RUNNER_ENVIRONMENT:-}" = github-hosted ]]
for pkg in libreoffice-writer fonts-noto-cjk fontconfig python3-venv; do
  dpkg-query -W -f='${Package} ${Version} ${Status}\n' "$pkg" | grep 'install ok installed$'
done
soffice --version
fc-match -f '%{family}\n' 'Noto Sans CJK SC' | grep -F 'Noto Sans CJK'
tmp=$(mktemp -d "$RUNNER_TEMP/apt-render.XXXXXX")
python3 -m venv "$tmp/venv"
"$tmp/venv/bin/python" -c 'import sys; assert sys.prefix != sys.base_prefix; print(sys.version)'
printf '合成文稿，验证实际排版工具。\n' > "$tmp/sample.txt"
soffice -env:UserInstallation="file://$tmp/lo-profile" --headless --convert-to pdf --outdir "$tmp" "$tmp/sample.txt"
test -s "$tmp/sample.pdf"
head -c 5 "$tmp/sample.pdf" | grep -F '%PDF-'
