# Sourced by the two native harnesses. No local stress test or hosted runner emulation.
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  bash "$(dirname "${BASH_SOURCE[0]}")/mac-ci-runtime.sh" || exit 2
elif [[ "${LETTER_APPLE_LOCAL:-}" == 1 && -z "${CI:-}" && "$(uname -sm)" == 'Darwin arm64' &&
        -n "${LETTER_APPLE_TEMP:-}" && "$HOME" == "$LETTER_APPLE_TEMP/home" && "$TMPDIR" == "$LETTER_APPLE_TEMP/tmp" ]]; then
  export RUNNER_TEMP="$LETTER_APPLE_TEMP"
else
  echo '请使用本机隔离的 Apple 芯片虚拟机，或在指定的 Apple 芯片 Mac 上通过 tests/apple-local.py 单独执行。' >&2
  exit 2
fi
