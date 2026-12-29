<#
.SYNOPSIS
  The app version, read and written where it lives.

.DESCRIPTION
  The version lives in package.json; the page shows it under About.
  package-lock.json records it twice, so Set-AppVersion writes all three
  places. `kit/tools/check-version.mjs` fails when they differ.

  Dot-source it:  . (Join-Path $PSScriptRoot 'version.ps1')
#>

Set-StrictMode -Version Latest

# Only the version line under this package's own name: package-lock.json is
# full of other packages' versions.
function Get-VersionPattern([string]$Root) {
    $name = ([System.IO.File]::ReadAllText((Join-Path $Root 'package.json')) | ConvertFrom-Json).name
    return '("name":\s*"' + [regex]::Escape($name) + '",\s*"version":\s*")([^"]+)(")'
}

function Get-VersionPaths([string]$Root) {
    return @((Join-Path $Root 'package.json'), (Join-Path $Root 'package-lock.json'))
}

function Get-AppVersion {
    param([Parameter(Mandatory)][string]$Root)
    $path = Join-Path $Root 'package.json'
    $m = [regex]::Match([System.IO.File]::ReadAllText($path), (Get-VersionPattern $Root))
    if (-not $m.Success) { throw "no version in $path" }
    return $m.Groups[2].Value
}

<# Writes a version into package.json and package-lock.json. #>
function Set-AppVersion {
    param(
        [Parameter(Mandatory)][string]$Root,
        [Parameter(Mandatory)][string]$Version
    )
    $pattern = Get-VersionPattern $Root
    foreach ($path in Get-VersionPaths $Root) {
        $raw = [System.IO.File]::ReadAllText($path)
        # A MatchEvaluator, never a '$1...$3' replacement STRING: "$1" followed
        # by a version starting with a digit reads as group $10.
        $new = [regex]::Replace($raw, $pattern, { param($m) $m.Groups[1].Value + $Version + $m.Groups[3].Value })
        if ($new -eq $raw) { throw "version rewrite changed nothing in $path" }
        [System.IO.File]::WriteAllText($path, $new, (New-Object System.Text.UTF8Encoding($false)))
    }
}

<# Both files' text, so a failed release can put them back exactly. #>
function Save-VersionFiles {
    param([Parameter(Mandatory)][string]$Root)
    $snapshot = @{}
    foreach ($path in Get-VersionPaths $Root) { $snapshot[$path] = [System.IO.File]::ReadAllBytes($path) }
    return $snapshot
}

function Restore-VersionFiles {
    param([Parameter(Mandatory)][hashtable]$Snapshot)
    foreach ($path in $Snapshot.Keys) { [System.IO.File]::WriteAllBytes($path, $Snapshot[$path]) }
}

<# "0.9.0-dev" -> "0.9.0": the version a release ships. #>
function Get-ReleaseVersion {
    param([Parameter(Mandatory)][string]$Version)
    $release = ($Version -split '-', 2)[0]
    if ($release -notmatch '^\d+\.\d+\.\d+$') { throw "version '$Version' does not strip to x.y.z (got '$release')" }
    return $release
}

<# "0.9.0" -> "0.9.1-dev" (patch), "0.10.0-dev" (minor), "1.0.0-dev" (major). #>
function Get-NextDevVersion {
    param(
        [Parameter(Mandatory)][string]$ReleaseVersion,
        [ValidateSet('patch', 'minor', 'major')][string]$Bump = 'patch'
    )
    if ($ReleaseVersion -notmatch '^(\d+)\.(\d+)\.(\d+)$') { throw "cannot bump '$ReleaseVersion' - expected x.y.z" }
    $major, $minor, $patch = [int]$Matches[1], [int]$Matches[2], [int]$Matches[3]
    switch ($Bump) {
        'major' { $major++; $minor = 0; $patch = 0 }
        'minor' { $minor++; $patch = 0 }
        'patch' { $patch++ }
    }
    return "{0}.{1}.{2}-dev" -f $major, $minor, $patch
}
