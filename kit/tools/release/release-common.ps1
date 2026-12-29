<#
    Helpers shared by release-win.ps1 (build) and publish-release.ps1 (publish).
    Dot-source it: `. (Join-Path $PSScriptRoot "release-common.ps1")`.

    A release is marked by an annotated `vX.Y.Z` TAG, and only by the tag.
    release-win.ps1 writes the release commit and tags it locally;
    publish-release.ps1 optionally pushes it and makes the GitHub release. The
    two hand over through a small manifest next to the page in releases/,
    which records the commit the page was built from, so publishing
    works on exactly that commit even when the branch moved on since (and
    tags it, should the tag be missing).

    Windows PowerShell 5.1 runs these (`npm run release:*` calls
    `powershell`), so nothing here may use 7-only syntax.
#>

# kit/tools/release -> the repository's root.
$root = Split-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) -Parent
$Tools = Split-Path $PSScriptRoot -Parent

# The settings of this repository, read and checked by lib/config.mjs.
$KitConfig = & node (Join-Path $Tools "print-config.mjs")
if ($LASTEXITCODE -ne 0) { throw "kit.config.json cannot be used" }
$KitConfig = $KitConfig | ConvertFrom-Json
if (-not $KitConfig.PSObject.Properties["release"]) { throw "kit.config.json has no 'release': say how this program is released (kit/tools/lib/config.mjs)" }
$AppName = $KitConfig.name
$ReleaseConfig = $KitConfig.release

# git is native: a failure is an exit code, never an exception.
function Invoke-GitChecked {
    & git @args
    if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed with exit code $LASTEXITCODE" }
}

# A native command asked only for its exit code, its output dropped. Under
# $ErrorActionPreference = "Stop", Windows PowerShell 5.1 turns a redirected
# stderr line into a terminating NativeCommandError - so `gh release view`
# answering "release not found" (the expected answer before a first publish)
# would end the script instead of setting $LASTEXITCODE.
function Test-NativeSucceeds {
    $ErrorActionPreference = "Continue"
    $exe, $rest = $args
    & $exe @rest *> $null
    return ($LASTEXITCODE -eq 0)
}

# The commit a tag points at, or $null when there is no such tag.
function Get-TagCommit([string]$Dir, [string]$Tag) {
    $sha = & git -C $Dir rev-parse --verify --quiet "refs/tags/$Tag^{commit}"
    if ($LASTEXITCODE -ne 0) { return $null }
    return [string]$sha
}

# Refuse a release whose tag already exists: a re-run after a late failure
# must not move a published tag.
function Assert-TagFree([string]$Dir, [string]$Tag) {
    if (Get-TagCommit -Dir $Dir -Tag $Tag) { throw "$Tag is already tagged - that version was released." }
}

# The one spelling of the manifest's file name.
function Get-ReleaseManifestName([string]$Version) {
    return "${AppName}_${Version}.release.json"
}
function Get-ReleaseManifestPath([string]$ReleasesDir, [string]$Version) {
    return (Join-Path $ReleasesDir (Get-ReleaseManifestName $Version))
}

# The one spelling of the built page's file name in releases/.
function Get-PageName([string]$Version) {
    return "${AppName}_${Version}.html"
}

# The folder of the website of a version in releases/.
function Get-SiteName([string]$Version) {
    return "${AppName}_${Version}.site"
}

# The page's name on GitHub, the same for every release, so that
# releases/latest/download/<name>.html always leads to the newest.
$PublicPageName = "$AppName.html"

# The files in $Dir that carry a released version (x.y.z) in the name $Pattern
# spells for the version '*' (`Get-PageName '*'`): each with its Version
# and Path, the oldest version first.
function Get-ReleasedFiles([string]$Dir, [string]$Pattern) {
    $name = '^' + [regex]::Escape($Pattern).Replace('\*', '(\d+\.\d+\.\d+)') + '$'
    Get-ChildItem $Dir -Filter $Pattern -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match $name } |
        ForEach-Object { [pscustomobject]@{ Version = [version]([regex]::Match($_.Name, $name).Groups[1].Value); Path = $_.FullName } } |
        Sort-Object Version
}

# The `## vX.Y.Z` section of a HISTORY.md text, heading included, up to the
# next version heading; $null when the version has no entry.
function Get-HistoryEntry([string]$HistoryText, [string]$Version) {
    $lines = $HistoryText -split "`r?`n"
    $start = -1
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match ('^## v' + [regex]::Escape($Version) + '(\s|$)')) { $start = $i; break }
    }
    if ($start -lt 0) { return $null }
    $end = $lines.Count
    for ($i = $start + 1; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match '^## v\d') { $end = $i; break }
    }
    return (($lines[$start..($end - 1)]) -join "`n").Trim()
}
