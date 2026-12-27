'use strict';
// Fail before importing a browser or opening an editor. This is an accidental-run
// guard. Apple Silicon also requires the workflow VM preflight and a VM hardware check.
if (process.platform === 'darwin') {
  require('node:child_process').execFileSync('/bin/bash', [require('node:path').join(__dirname, 'mac-ci-runtime.sh')]);
} else if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
  console.error('大型测试只在 GitHub 托管运行器上执行。请在 Actions 中选择相应工作流。');
  process.exit(2);
}
