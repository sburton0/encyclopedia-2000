# Publishes a release to Encyclopedia 2000's apt repository or its Flatpak repository, from Scott's own PowerShell window:
#   npm run publish:apt        before the GitHub release
#   npm run publish:flatpak    after it (it attaches the .flatpakref to the release)
#   (add -- -Check to only check that everything is ready, without asking for anything or publishing)
# The version and the .deb come from package.json and dist/. The R2 values (the buckets' API token, from Scott's password
# manager) are asked for once per window and kept only in that window's environment, never in a file. gpg asks for the
# signing key's passphrase itself: the apt key (Git Bash gpg) or the Flatpak key (WSL gpg).
param([Parameter(Position = 0)][ValidateSet('apt', 'flatpak')][string]$Target, [switch]$Check)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not $Target) { Write-Host 'Usage: npm run publish:apt   or   npm run publish:flatpak' -ForegroundColor Yellow; exit 2 }

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$deb = "dist/Encyclopedia-2000-$version-linux-amd64.deb"
$tag = "v$version"
$name = if ($Target -eq 'apt') { 'the apt repository' } else { 'the Flatpak repository' }
Write-Host ''
Write-Host "Publishing Encyclopedia 2000 $version to $name" -ForegroundColor Cyan

# Ready?
$problems = @()
if (-not (Test-Path $deb)) { $problems += "There's no $deb (build the release first)." }
if ($Target -eq 'flatpak') {
  $short = $version -replace '-beta$', ''
  $meta = Get-Content 'flatpak/com.encyclopedia2000.Encyclopedia2000.metainfo.xml' -Raw
  if ($meta -notmatch "<release version=`"$([regex]::Escape($short))`"") { $problems += "flatpak/com.encyclopedia2000.Encyclopedia2000.metainfo.xml has no <release version=`"$short`"> yet." }
  $draft = (& gh release view $tag --json isDraft -q .isDraft 2>$null)
  if ($LASTEXITCODE -ne 0) { $problems += "There's no GitHub release $tag." }
  elseif ($draft -eq 'true') { $problems += "The GitHub release $tag is still a draft: publish it first (the Flatpak goes out after it)." }
}
if ($problems.Count) { $problems | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }; exit 1 }
Write-Host "  $deb is there$(if ($Target -eq 'flatpak') { "; $tag is published; the metadata has $version" })." -ForegroundColor Green
if ($Check) { Write-Host '  Ready (-Check: nothing was published).' -ForegroundColor Green; exit 0 }

# The R2 values, once per window.
if (-not ($env:R2_ACCOUNT_ID -and $env:R2_ACCESS_KEY_ID -and $env:R2_SECRET_ACCESS_KEY)) {
  Write-Host ''
  Write-Host 'The R2 values, from your password manager (kept in this window only):'
  $env:R2_ACCOUNT_ID = Read-Host '  R2 account ID'
  $env:R2_ACCESS_KEY_ID = Read-Host '  R2 access key ID'
  $secure = Read-Host '  R2 secret access key' -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $env:R2_SECRET_ACCESS_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
} else { Write-Host '  Using the R2 values already entered in this window.' }

Write-Host ''
if ($Target -eq 'apt') {
  Write-Host 'gpg will ask for the apt key''s passphrase.' -ForegroundColor Yellow
  & npm run apt:publish -- $deb
} else {
  Write-Host 'gpg will ask for the Flatpak key''s passphrase.' -ForegroundColor Yellow
  & npm run flatpak:publish -- $deb
}
$code = $LASTEXITCODE
Write-Host ''
if ($code -eq 0) {
  Write-Host "Done: $version is in $name." -ForegroundColor Green
  if ($Target -eq 'apt') { Write-Host 'Next: tell Claude, then the GitHub release; afterwards, in this same window: npm run publish:flatpak' }
} else { Write-Host "It stopped (exit $code). Paste the output above to Claude." -ForegroundColor Red }
exit $code
