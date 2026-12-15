# Test the built MSI and the native executable on a real Windows on Arm runner.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Use the GitHub-hosted platform workflow' }
if (-not ((Get-CimInstance Win32_Processor).Architecture -contains 12)) { throw 'Native ARM64 runner required' }
$files = @(Get-ChildItem 'dist\*-Win10-11-ARM64.msi')
if ($files.Count -ne 1) { throw 'Expected one ARM64 MSI' }
$file = $files[0]
$version = (Get-Content .codex-plugin/plugin.json -Raw -Encoding UTF8 | ConvertFrom-Json).version
$installer = New-Object -ComObject WindowsInstaller.Installer
$summary = $installer.SummaryInformation($file.FullName,0)
if ($summary.Property(7) -notmatch '^Arm64;' -or $summary.Property(14) -lt 500) { throw 'Incorrect MSI platform' }
# Read the compiled MSI UI tables before exercising /qn below.
function Get-InstallerField([string]$query) {
  $view = $database.OpenView($query)
  try {
    [void]$view.Execute()
    $record = $view.Fetch()
    if (-not $record) { throw "MSI is missing an installation UI record" }
    return ([string]$record.StringData(1)).Trim()
  } finally { [void]$view.Close() }
}
$database = $installer.OpenDatabase($file.FullName, 0)
$notice = Get-InstallerField 'SELECT `Text` FROM `Control` WHERE `Dialog_` = ''FontNoticeDlg'' AND `Control` = ''Optional'''
$condition = Get-InstallerField 'SELECT `Condition` FROM `InstallUISequence` WHERE `Action` = ''FontNoticeDlg'''
[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($database)
# Windows Installer automation can return localized text through the runner's
# ANSI code page. Check the actual row and UI condition, then the entire Chinese
# string in the compiled MSI's CP936 pool without a lossy ANSI round trip.
if ($notice -notlike '*SimSun*_GB2312*') { throw "MSI FontNoticeDlg.Optional = [$notice]" }
if ($condition -cne 'UILevel = 5 AND NOT Installed AND NOT REMOVE') {
  throw "MSI FontNoticeDlg.InstallUISequence = [$condition]"
}
$expected = '如需与原稿一致，可自备有权使用的宋体（SimSun）和仿宋_GB2312。'
$encoded = [Text.Encoding]::GetEncoding(936).GetBytes($expected)
$binary = [Text.Encoding]::Latin1.GetString([IO.File]::ReadAllBytes($file.FullName))
if (-not $binary.Contains([Text.Encoding]::Latin1.GetString($encoded))) {
  throw 'Compiled CP936 MSI is missing the complete Chinese font notice'
}
$binary = $null
Write-Host "Verified complete CP936 font notice and UI condition [$condition]"
if (Test-Path 'dist\SHA256SUMS.txt') {
  $sha = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLower()
  if (-not ((Get-Content 'dist\SHA256SUMS.txt') -contains "$sha  $($file.Name)")) { throw 'MSI checksum failed' }
}
$dir = "$env:LOCALAPPDATA\Programs\XXTXLetterAssistant-ARM64"
$launcher = "$dir\LetterAssistant.exe"
$editor = "$dir\LetterAssistant.html"
$shortcuts = foreach ($folder in @('Desktop', 'Programs')) {
  Join-Path ([Environment]::GetFolderPath($folder)) '工作联系函助手 (ARM64).lnk'
}
function Run-Msi([string]$mode) {
  $log = "$env:RUNNER_TEMP\msi-$mode.log"
  $p = Start-Process msiexec.exe -ArgumentList "/$mode `"$($file.FullName)`" /qn /norestart /l*v `"$log`"" -PassThru -Wait
  if ($p.ExitCode) {
    Get-Content $log -Tail 48
    throw "MSI $mode failed with $($p.ExitCode)"
  }
}
if (Test-Path $dir) { throw 'Expected a clean runner' }
python "$PSScriptRoot/windows-user-files.py" arm64 seed
if ($LASTEXITCODE) { throw 'Unable to seed synthetic documents' }
Run-Msi 'i'
try {
  python "$PSScriptRoot/windows-user-files.py" arm64 installed
  if ($LASTEXITCODE) { throw 'MSI install modified a user document' }
  $bin = [System.IO.File]::ReadAllBytes($launcher)
  $pe = [BitConverter]::ToInt32($bin,0x3c)
  if ([BitConverter]::ToUInt16($bin,$pe + 4) -ne 0xaa64) { throw 'Not a native ARM64 executable' }
  if ((Get-Item $launcher).VersionInfo.ProductVersion -ne $version) { throw 'Incorrect launcher version' }
  if ((Get-FileHash $editor).Hash -ne (Get-FileHash 'dist\LetterAssistant.html').Hash) { throw 'Wrong editor' }
  $shell = New-Object -ComObject WScript.Shell
  $explorer = New-Object -ComObject Shell.Application
  foreach ($link in $shortcuts) {
    if (!(Test-Path -LiteralPath $link)) {
      Get-ChildItem -LiteralPath (Split-Path $link) -Filter '*.lnk' | ForEach-Object { Write-Host "$($_.Name): $($shell.CreateShortcut($_.FullName).TargetPath)" }
      Select-String -Path "$env:RUNNER_TEMP\msi-i.log" -Pattern 'ShortcutCreate|ShortcutRemove|CreateShortcuts|Warning 19' | Select-Object -Last 15
      throw "Shortcut missing $link"
    }
    $folder = $explorer.NameSpace((Split-Path $link))
    $target = $folder.ParseName((Split-Path $link -Leaf)).GetLink.Path
    if (!$target) {
      # The scripting host on non-Chinese runners may not open a Unicode shortcut path.
      $copy = "$env:RUNNER_TEMP\check-link.lnk"
      Copy-Item -LiteralPath $link -Destination $copy -Force
      $target = $shell.CreateShortcut($copy).TargetPath
    }
    if ($target -ne $launcher) {
      Select-String -Path "$env:RUNNER_TEMP\msi-i.log" -Pattern 'ShortcutCreate|CreateShortcuts|Warning 19' | Select-Object -Last 15
      throw "Shortcut $link -> $target, expected $launcher"
    }
    Write-Host "$link points to $target"
  }
  $check = Start-Process $launcher -ArgumentList '/check' -PassThru -Wait
  if ($check.ExitCode) { throw "Native ARM64 launcher failed with $($check.ExitCode)" }
  node tests/windows.cjs $editor
  if ($LASTEXITCODE) { throw 'Windows offline editor failed' }
  python tests/check.py test.docx
  if ($LASTEXITCODE) { throw 'Check Word file failed' }
  foreach ($suite in @('marks-ui','project-ui','import','workspace','resident-ui','fonts-ui')) {
    node "tests/$suite.cjs" $editor msedge
    if ($LASTEXITCODE) { throw "Failed UI suite $suite" }
  }
} finally {
  Run-Msi 'x'
}
python "$PSScriptRoot/windows-user-files.py" arm64 removed
if ($LASTEXITCODE) { throw 'MSI uninstall left files or changed user documents' }
foreach ($path in $shortcuts + @('HKCU:\Software\XXTX\LetterAssistant-ARM64')) {
  if (Test-Path $path) { throw "Uninstall left $path behind" }
}
Write-Host "Native ARM64 MSI and launcher $version verified, offline Word and UI tests passed, uninstalled."
