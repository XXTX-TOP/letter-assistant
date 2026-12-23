param(
    [Parameter(Mandatory=$true)][string]$ArchivePath,
    [string]$Destination,
    [switch]$VerifyOnly
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or -not $IsWindows) {
    throw 'Portable NSIS acquisition is limited to disposable GitHub-hosted Windows runners'
}
# Official project SHA256 (SourceForge file page), independently confirmed
# by Chocolatey nsis.portable 3.11.0 legal/VERIFICATION.txt.
# https://sourceforge.net/projects/nsis/files/NSIS%203/3.11/nsis-3.11.zip/download
# https://community.chocolatey.org/packages/nsis.portable/3.11.0
$expected = 'c7d27f780ddb6cffb4730138cd1591e841f4b7edb155856901cdf5f214394fa1'
function Assert-NsisZip([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { throw 'Missing NSIS archive' }
    $item = Get-Item -LiteralPath $Path
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected NSIS archive reparse point' }
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) {
        throw 'NSIS archive SHA256 mismatch'
    }
}
if ($VerifyOnly) {
    Assert-NsisZip $ArchivePath
    Write-Host 'Verified official portable NSIS package SHA256'
    return
}
if ([string]::IsNullOrWhiteSpace($Destination) -or (Test-Path -LiteralPath $Destination)) {
    throw 'Portable NSIS requires a new temporary extraction directory'
}
if (-not (Test-Path -LiteralPath $ArchivePath)) {
    $temporary = Join-Path $env:RUNNER_TEMP ('nsis-3.11-' + [Guid]::NewGuid().ToString('N') + '.zip')
    $urls = @(
        'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.11/nsis-3.11.zip',
        'https://master.dl.sourceforge.net/project/nsis/NSIS%203/3.11/nsis-3.11.zip'
    )
    try {
        $verified = $false
        foreach ($url in $urls) {
            & curl.exe --fail --location --retry 1 --connect-timeout 15 --max-time 90 --output $temporary $url
            if ($LASTEXITCODE -eq 0) {
                try { Assert-NsisZip $temporary; $verified = $true; break }
                catch { Write-Host 'Official mirror did not return the expected archive' }
            }
            Remove-Item -LiteralPath $temporary -ErrorAction SilentlyContinue
        }
        if (-not $verified) { throw 'Unable to fetch independently pinned NSIS ZIP' }
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ArchivePath) | Out-Null
        Move-Item -LiteralPath $temporary -Destination $ArchivePath
    } finally { Remove-Item -LiteralPath $temporary -ErrorAction SilentlyContinue }
}
# Validate every restore (also on a freshly downloaded package) before extraction.
Assert-NsisZip $ArchivePath
Write-Host "Verified NSIS portable ZIP SHA256: $expected"
Expand-Archive -LiteralPath $ArchivePath -DestinationPath $Destination
$compiler = Join-Path $Destination 'nsis-3.11/makensis.exe'
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'Unexpected NSIS ZIP layout' }
$compiler
