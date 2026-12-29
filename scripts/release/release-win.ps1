<#
.SYNOPSIS
    Cuts a release: version, gates, build, privacy scan, drop, bump.

.DESCRIPTION
    Produces the program, one HTML file with everything in it (the AI and the
    licences too), and the website, a folder with the same page and the AI's
    files beside it, and drops both into `releases/` under their version.

    A RELEASE BUILDS FROM ZERO: `dist/` is removed, then `npm ci`, so what ships
    is built from the commit and never from whatever an incremental tree was
    holding. `-NoClean` gives that up on purpose, for a re-run after a late
    failure.

    THE VERSION CYCLE. Between releases the tree carries `X.Y.Z-dev`. A run
    ships `X.Y.Z`: it strips the suffix, builds, commits `chore(release):
    X.Y.Z`, tags it `vX.Y.Z` (locally), then bumps to the next `-dev`
    (`-Bump patch|minor|major`, default patch) and commits that. A failure
    before the bump puts package.json and package-lock.json back byte for byte.
    Putting the release on GitHub is `npm run release:publish`.

    Docs: docs/releasing.md.

.PARAMETER DevBuild
    Keeps the -dev version, skips clean and tests, writes nothing to the tree.
    `npm run release:win-dev`.

.PARAMETER SkipTests
    Skips the tests without asking. The static guards still run.

.PARAMETER NoClean
    Reuses the tree instead of building from zero.

.PARAMETER Bump
    Which part of the version the NEXT development version steps.
#>
param(
    [switch]$DevBuild,
    [switch]$SkipTests,
    [switch]$NoClean,
    [ValidateSet('patch', 'minor', 'major')][string]$Bump = 'patch'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# scripts/release -> scripts -> repo root.
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
. (Join-Path $PSScriptRoot "version.ps1")
. (Join-Path $PSScriptRoot "release-common.ps1")

$releasesDir = Join-Path $root "releases"

function Write-Step($message) { Write-Host "`n=== $message ===" -ForegroundColor Cyan }

# Runs one step and turns a non-zero exit into a throw.
function Invoke-Gate {
    param([string]$Name, [scriptblock]$Body)
    Write-Step $Name
    Push-Location $root
    try { & $Body } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw "$Name failed (exit code $LASTEXITCODE)" }
}

# Asks whether to run the tests, defaulting to YES after five seconds so an
# unattended run still gets the gate. Any keypress answers at once.
function Read-RunTestsAnswer {
    $run = $true
    try {
        for ($i = 5; $i -gt 0; $i--) {
            Write-Host -NoNewline "`r  Run the tests (npm run check)? [Y/n]  Defaulting to Y in $i second(s)... "
            $sliceStart = [DateTime]::Now
            while (([DateTime]::Now - $sliceStart).TotalMilliseconds -lt 1000) {
                if ([Console]::KeyAvailable) {
                    $key = [Console]::ReadKey($true)
                    Write-Host ''
                    return -not ($key.KeyChar -eq 'n' -or $key.KeyChar -eq 'N')
                }
                Start-Sleep -Milliseconds 100
            }
        }
        Write-Host ''
    }
    catch {
        # No console (piped): take the safe default.
        Write-Host ''
        Write-Warning "could not read console input; running the tests"
    }
    return $run
}

# ---------------------------------------------------------------------------
# Phase 0: preflight. Cheap refusals, before anything is written or built.
# ---------------------------------------------------------------------------

$origVersion = Get-AppVersion -Root $root

if ($DevBuild) {
    $buildVersion = $origVersion
}
else {
    # A release must be reproducible from a commit.
    $dirty = & git -C $root status --porcelain
    if ($LASTEXITCODE -ne 0) { throw "git status failed - is this a checkout?" }
    if ($dirty) { throw "working tree is dirty - commit or stash before cutting a release:`n$($dirty -join "`n")" }

    $buildVersion = Get-ReleaseVersion -Version $origVersion
    Assert-TagFree -Dir $root -Tag "v$buildVersion"
    $already = Join-Path $releasesDir (Get-PageName $buildVersion)
    if (Test-Path $already) {
        throw "v$buildVersion was already built ($already) - publish it (npm run release:publish) or bump the version first"
    }
    # release:publish takes the release text from the tagged commit: an entry
    # written later is not in it.
    $history = [System.IO.File]::ReadAllText((Join-Path $root "HISTORY.md"))
    if (-not (Get-HistoryEntry -HistoryText $history -Version $buildVersion)) {
        throw "HISTORY.md has no '## v$buildVersion' entry - write it (npm run release-notes:catchup) and commit it first"
    }
    $startCommit = [string](& git -C $root rev-parse HEAD)
}

Write-Host "Sculptix $(if ($DevBuild) { 'dev build' } else { 'release' }): $origVersion -> v$buildVersion" -ForegroundColor Green

$runTests = $false
if (-not $DevBuild -and -not $SkipTests) { $runTests = Read-RunTestsAnswer }

# ---------------------------------------------------------------------------
# The version transaction: undone on any failure up to the drop.
# ---------------------------------------------------------------------------

$snapshot = Save-VersionFiles -Root $root

try {
    if ($buildVersion -ne $origVersion) {
        Write-Step "Version: $origVersion -> $buildVersion"
        Set-AppVersion -Root $root -Version $buildVersion
    }

    # Phase 1: from zero. Before the gates, because the gates build.
    if (-not $DevBuild -and -not $NoClean) {
        Write-Step "Clean build: dist/"
        $dist = Join-Path $root "dist"
        if (Test-Path -LiteralPath $dist) { Remove-Item -LiteralPath $dist -Recurse -Force }
        Invoke-Gate "npm ci" { & npm ci }
    }
    # Downloads what is missing, and holds every file to its sum.
    Invoke-Gate "The AI's files" { & npm run models }

    # Phase 2: gates. Static first: a typo fails in seconds.
    Invoke-Gate "Version guard (one version, from package.json)" { & node scripts\check-version.mjs }
    Invoke-Gate "Shared kit (as it was copied)" { & node kit\check.mjs }
    Invoke-Gate "Commit guard (no foreign files, private data or secrets)" { & node scripts\check-clean.mjs --all }
    # The one list of checks is `check` in package.json: a check added there
    # holds a release too.
    if ($runTests) { Invoke-Gate "npm run check" { & npm run check } }

    # Phase 3: the program.
    Invoke-Gate "Building the page" { & npm run build }
    $page = Join-Path $root "dist\index.html"
    if (-not (Test-Path $page)) { throw "the built page is not at $page" }
    $site = Join-Path $root "dist\site"
    if (-not (Test-Path (Join-Path $site "ai"))) { throw "the built website is not at $site" }

    # Phase 4: the privacy scan of what ships. A finding stops the release.
    Invoke-Gate "Privacy scan (nothing of this machine in what ships)" { & node scripts\check-shipped.mjs $page $site }

    # The run takes minutes. What was edited or committed meanwhile may be in
    # the page or not, so no commit could stand for it.
    if (-not $DevBuild) {
        $status = @(& git -C $root status --porcelain)
        if ($LASTEXITCODE -ne 0) { throw "git status failed" }
        $changed = @($status | Where-Object { $_ -notmatch '^ M package(-lock)?\.json$' })
        if ($changed) { throw "the tree changed during the build - nothing was released:`n$($changed -join "`n")" }
        if ([string](& git -C $root rev-parse HEAD) -ne $startCommit) { throw "HEAD moved during the build - nothing was released" }
    }

    # Phase 5: the drop.
    Write-Step "Artifact"
    New-Item -ItemType Directory -Force -Path $releasesDir | Out-Null
    $pageName = Get-PageName $buildVersion
    $drop = Join-Path $releasesDir $pageName
    Copy-Item -LiteralPath $page -Destination $drop -Force
    $siteName = Get-SiteName $buildVersion
    $siteDrop = Join-Path $releasesDir $siteName
    if (Test-Path -LiteralPath $siteDrop) { Remove-Item -LiteralPath $siteDrop -Recurse -Force }
    Copy-Item -LiteralPath $site -Destination $siteDrop -Recurse
    Write-Host "  $siteDrop" -ForegroundColor Green
    Write-Host ("  {0}  ({1:N1} MB)" -f $drop, ((Get-Item $drop).Length / 1MB)) -ForegroundColor Green
}
catch {
    if (-not $DevBuild) {
        Write-Warning "release failed - restoring version $origVersion"
        Restore-VersionFiles -Snapshot $snapshot
    }
    throw
}

# ---------------------------------------------------------------------------
# Phase 6: commit, tag, bump, OUTSIDE the try: undoing a bump after a
# successful build would hand back the version that just shipped.
# ---------------------------------------------------------------------------

if (-not $DevBuild) {
    # Only the version files differ from the start (checked before the drop):
    # the release commit is the tree the page was built from. It is empty
    # where the tree carried the version without `-dev`.
    Write-Step "Release commit and tag v$buildVersion"
    Invoke-GitChecked -C $root add -u
    Invoke-GitChecked -C $root commit -q --allow-empty -m "chore(release): $buildVersion"
    $releaseCommit = [string](& git -C $root rev-parse HEAD)
    Invoke-GitChecked -C $root tag -a "v$buildVersion" $releaseCommit -m "Sculptix $buildVersion"

    # The hand-over to publish-release.ps1. Before the bump: the release is
    # whole here, and a bump that fails must not keep it from being published.
    [ordered]@{ version = $buildVersion; page = $pageName; site = $siteName; commit = $releaseCommit } |
        ConvertTo-Json | Set-Content -Path (Get-ReleaseManifestPath $releasesDir $buildVersion) -Encoding ASCII

    $next = Get-NextDevVersion -ReleaseVersion $buildVersion -Bump $Bump
    Write-Step "Next development version: $next"
    Set-AppVersion -Root $root -Version $next
    & node (Join-Path $root "scripts\check-version.mjs")
    if ($LASTEXITCODE -ne 0) { throw "version guard failed after the bump - fix package.json by hand" }
    Invoke-GitChecked -C $root add -u
    Invoke-GitChecked -C $root commit -q -m "chore(release): start $next"

    Write-Host "`nBuilt v$buildVersion from $($releaseCommit.Substring(0, 8)). Tree is now $next." -ForegroundColor Green
    Write-Host "Tagged v$buildVersion locally. To put it on GitHub: npm run release:publish" -ForegroundColor Yellow
}
