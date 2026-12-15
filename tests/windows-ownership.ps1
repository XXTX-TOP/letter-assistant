# Negative NSIS checks only for freshly built candidates on disposable runners.
[CmdletBinding(DefaultParameterSetName='Install')]
param(
  [Parameter(Mandatory,ParameterSetName='Install')][string]$Setup,
  [Parameter(Mandatory,ParameterSetName='Remove')][string]$Uninstall
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Only the GitHub-hosted Windows job may run this check'
}
$installing = $PSCmdlet.ParameterSetName -eq 'Install'
$tool = if ($installing) { Get-Item -LiteralPath $Setup } else { Get-Item -LiteralPath $Uninstall }
$flag = if ($installing) { '/D' } else { '_?' }
# The NSIS override must be last, including the unquoted path with spaces.
$folder = Join-Path $env:RUNNER_TEMP ('LA02 other ' + [guid]::NewGuid().ToString('N'))
[void](New-Item -ItemType Directory -Path $folder)
$collision = Join-Path $folder 'Uninstall.exe'
[IO.File]::WriteAllText($collision, 'Synthetic marker only. This file is never executed.')
$before = (Get-FileHash -LiteralPath $collision -Algorithm SHA256).Hash
$probe = Start-Process -FilePath $tool.FullName -ArgumentList "/S $flag=$folder" -Wait -PassThru
if ($probe.ExitCode -ne 4) { throw "Expected protected path refusal, got $($probe.ExitCode)" }
if ((Get-FileHash -LiteralPath $collision -Algorithm SHA256).Hash -ne $before -or
    @(Get-ChildItem -LiteralPath $folder -Force).Count -ne 1) {
  throw 'A different product or document was changed'
}
Write-Host 'Verified refusal for an unrelated directory.'
