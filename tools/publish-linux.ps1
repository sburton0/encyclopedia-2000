# Publishes a release to Encyclopedia 2000's apt repository and its Flatpak repository, from Scott's own PowerShell window:
#   npm run publish:linux      both, on release day: apt, then a wait while the GitHub release goes out, then the Flatpak
#                              (which attaches the .flatpakref to that release). The R2 values are asked for once.
#   npm run publish:apt        only apt (before the GitHub release)
#   npm run publish:flatpak    only the Flatpak (after it)
#   (add -- -Check to only check that everything is ready, without asking for anything or publishing)
# The version and the .deb come from package.json and dist/. The R2 values (the buckets' API token, from Scott's password
# manager) are kept only in this script's own process, never in a file, so they're gone when it ends: each npm run is a
# process of its own, and asks again. gpg asks for the signing key's passphrase itself: the apt key (Git Bash gpg) or the
# Flatpak key (WSL gpg).
param([Parameter(Position = 0)][ValidateSet('linux', 'apt', 'flatpak')][string]$Target, [switch]$Check)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not $Target) { Write-Host 'Usage: npm run publish:linux   (or publish:apt, or publish:flatpak)' -ForegroundColor Yellow; exit 2 }

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$deb = "dist/Encyclopedia-2000-$version-linux-amd64.deb"
$tag = "v$version"
$names = @{ apt = 'the apt repository'; flatpak = 'the Flatpak repository' }
$steps = if ($Target -eq 'linux') { @('apt', 'flatpak') } else { @($Target) }
Write-Host ''
Write-Host "Publishing Encyclopedia 2000 $version to $(($steps | ForEach-Object { $names[$_] }) -join ', then ')" -ForegroundColor Cyan

# What's wrong with the GitHub release, if anything: the Flatpak goes out after it.
function Get-ReleaseProblem {
  $draft = (& gh release view $tag --json isDraft -q .isDraft 2>$null)
  if ($LASTEXITCODE -ne 0) { return "There's no GitHub release $tag, or GitHub didn't answer." }
  if ($draft -eq 'true') { return "The GitHub release $tag is still a draft: publish it first (the Flatpak goes out after it)." }
}
function Read-R2Values {
  Write-Host ''
  Write-Host 'The R2 values, from your password manager (kept only until this finishes):'
  $env:R2_ACCOUNT_ID = (Read-Host '  R2 account ID').Trim()
  $env:R2_ACCESS_KEY_ID = (Read-Host '  R2 access key ID').Trim()
  $secure = Read-Host '  R2 secret access key' -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $env:R2_SECRET_ACCESS_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim() } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}
# One repository. If it stops (a mispasted key, say), it can be tried again with the same values or new ones. The result is
# in $script:published, and npm's output isn't piped anywhere: gpg's passphrase prompt needs the real terminal.
function Publish-Step([string]$step) {
  $script:published = $false
  while ($true) {
    Write-Host ''
    $key = if ($step -eq 'apt') { 'apt' } else { 'Flatpak' }
    Write-Host "gpg will ask for the $key key's passphrase." -ForegroundColor Yellow
    & npm run "${step}:publish" -- $deb
    $code = $LASTEXITCODE
    Write-Host ''
    if ($code -eq 0) { Write-Host "Done: $version is in $($names[$step])." -ForegroundColor Green; $script:published = $true; return }
    Write-Host "It stopped (exit $code). The reason is above." -ForegroundColor Red
    $again = (Read-Host 'Enter to try again, N to type the R2 values again, or Q to stop').Trim()
    if ($again -eq 'q') { Write-Host 'Stopped. Paste the output above to Claude.' -ForegroundColor Red; return }
    if ($again -eq 'n') { Read-R2Values }
  }
}

# Ready? (Everything that can be known now, so nothing is found out halfway.)
$problems = @()
if (-not (Test-Path $deb)) { $problems += "There's no $deb (build the release first)." }
if ($steps -contains 'flatpak') {
  $short = $version -replace '-beta$', ''
  $meta = Get-Content 'flatpak/com.encyclopedia2000.Encyclopedia2000.metainfo.xml' -Raw
  if ($meta -notmatch "<release version=`"$([regex]::Escape($short))`"") { $problems += "flatpak/com.encyclopedia2000.Encyclopedia2000.metainfo.xml has no <release version=`"$short`"> yet." }
}
if ($Target -eq 'flatpak') { $p = Get-ReleaseProblem; if ($p) { $problems += $p } }
if ($problems.Count) { $problems | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }; exit 1 }
Write-Host "  $deb is there$(if ($steps -contains 'flatpak') { '; the Flatpak metadata has this version' })$(if ($Target -eq 'flatpak') { "; $tag is published" })." -ForegroundColor Green
if ($Check) { Write-Host '  Ready (-Check: nothing was published).' -ForegroundColor Green; exit 0 }

if (-not ($env:R2_ACCOUNT_ID -and $env:R2_ACCESS_KEY_ID -and $env:R2_SECRET_ACCESS_KEY)) { Read-R2Values }

foreach ($step in $steps) {
  if ($Target -eq 'linux' -and $step -eq 'flatpak') {
    Write-Host ''
    Write-Host 'Next, the GitHub release: tell Claude that apt is done, and leave this window open.' -ForegroundColor Cyan
    while ($true) {
      $go = (Read-Host 'Once the release is published, press Enter for the Flatpak (or Q to stop here)').Trim()
      if ($go -eq 'q') { Write-Host 'Stopped before the Flatpak. Later: npm run publish:flatpak' -ForegroundColor Yellow; exit 0 }
      $p = Get-ReleaseProblem
      if (-not $p) { break }
      Write-Host "  $p" -ForegroundColor Yellow
    }
  }
  Publish-Step $step
  if (-not $script:published) { exit 1 }
}
if ($Target -eq 'apt') { Write-Host 'Next: tell Claude, then the GitHub release; afterwards: npm run publish:flatpak' }
exit 0
