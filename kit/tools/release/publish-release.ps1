<#
.SYNOPSIS
    Puts a release that `npm run release:win` built and tagged on GitHub.

.DESCRIPTION
    Reads the manifest release-win.ps1 left beside the page in releases/
    and, after checking everything first:

      1. tags the recorded release commit `vX.Y.Z` (annotated) - normally
         release:win already did, and the existing tag is checked instead,
      2. pushes the branch with its tags to the GitHub remote,
      3. creates the `vX.Y.Z` GitHub release on that tag, with the version's
         HISTORY.md entry (as of the release commit) as its text and
         the page attached as <name>.html,
      4. puts the website's folder on the branch GitHub Pages serves.

    Every step accepts work already done, so a re-run after a failure goes on
    where the last one stopped. A tag that exists on a DIFFERENT commit is
    refused - a published tag never moves.

    Optional: a build handed out by hand is already a release (its tag is
    local). Publishing is for putting it on GitHub.

.PARAMETER Version
    The version to publish (X.Y.Z). Default: the newest manifest in releases/.

.PARAMETER Remote
    The git remote to push to. Default `github`, as PUBLIC_REMOTE in
    kit/tools/lib/push-plan.mjs has it (its test holds the two together).

.PARAMETER Branch
    The branch the release commit must be on, and that is pushed. Default `main`.

.PARAMETER NoGitHubRelease
    Tag and push only; no GitHub release and no website.

.PARAMETER Yes
    Skip the confirmation prompt.

.EXAMPLE
    npm run release:publish

.EXAMPLE
    npm run release:publish -- -Version 0.3.24 -Yes
#>
[CmdletBinding()]
param(
    [string]$Version,
    [string]$Remote = "github",
    [string]$Branch = "main",
    [switch]$NoGitHubRelease,
    [switch]$Yes
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
# git prints HISTORY.md as UTF-8; without this Windows PowerShell decodes it
# with the console's code page and a quote's typographic marks turn to mojibake.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

. (Join-Path $PSScriptRoot "release-common.ps1")
$releasesDir = Join-Path $root "releases"

# The branch GitHub Pages serves. It holds only the website, one commit for
# each release (PAGES_BRANCH in kit/tools/lib/push-plan.mjs; its test holds the
# two together).
$PagesBranch = "gh-pages"

# Commits the website's folder on $PagesBranch and pushes it. It works in an
# index of its own, so the checkout is not touched. Skipped when the website
# is this version already, or a newer one.
function Publish-Website {
    $subject = "chore(website): put {0} online"
    $ref = "refs/heads/$PagesBranch"
    $parent = $null
    if (& git -C $root ls-remote --heads $Remote $ref) {
        Invoke-GitChecked -C $root fetch -q $Remote "+${ref}:${ref}"
        $parent = [string](& git -C $root rev-parse $ref)
        $last = [string](& git -C $root log -1 --format=%s $ref)
        if ($last -match ('^' + ([regex]::Escape($subject) -replace '\\\{0}', '(\d+\.\d+\.\d+)') + '$') -and [version]$Matches[1] -ge [version]$Version) {
            Write-Host "the website is at $($Matches[1]) already"
            return
        }
    }
    if ($LASTEXITCODE -ne 0) { throw "could not read $PagesBranch from $Remote" }

    $work = Join-Path ([System.IO.Path]::GetTempPath()) ("$AppName-website-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $work | Out-Null
    $env:GIT_INDEX_FILE = Join-Path $work "index"
    try {
        Invoke-GitChecked -C $root read-tree --empty
        # Without it GitHub would run the files through Jekyll.
        $plain = Join-Path $work "nojekyll"
        [System.IO.File]::WriteAllText($plain, "")
        $files = @(, @(".nojekyll", $plain))
        foreach ($one in Get-ChildItem -LiteralPath $site -Recurse -File) {
            $files += , @($one.FullName.Substring($site.Length + 1).Replace("\", "/"), $one.FullName)
        }
        foreach ($file in $files) {
            $blob = [string](& git -C $root hash-object -w --no-filters $file[1])
            if ($LASTEXITCODE -ne 0) { throw "git hash-object failed" }
            Invoke-GitChecked -C $root update-index --add --cacheinfo "100644,$blob,$($file[0])"
        }
        $tree = [string](& git -C $root write-tree)
        if ($LASTEXITCODE -ne 0) { throw "git write-tree failed" }
        $parents = @(if ($parent) { "-p"; $parent })
        $made = [string](& git -C $root commit-tree $tree @parents -m ($subject -f $Version))
        if ($LASTEXITCODE -ne 0) { throw "git commit-tree failed" }
    }
    finally {
        Remove-Item Env:GIT_INDEX_FILE
        Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
    }
    Invoke-GitChecked -C $root update-ref $ref $made
    Invoke-GitChecked -C $root push $Remote "${ref}:${ref}"
    Write-Host "the website gets $Version in a minute or two"
}

# ---------------------------------------------------------------------------
# Which release: the named one, else the newest manifest.
# ---------------------------------------------------------------------------

if ($Version) {
    $manifestPath = Get-ReleaseManifestPath $releasesDir $Version
    if (-not (Test-Path $manifestPath)) { throw "no manifest for $Version at $manifestPath - was it built with npm run release:win?" }
}
else {
    $newest = Get-ReleasedFiles $releasesDir (Get-ReleaseManifestName '*') | Select-Object -Last 1
    if (-not $newest) { throw "no release manifest in $releasesDir - build one with npm run release:win" }
    $manifestPath = $newest.Path
    # release:win copies the page BEFORE it commits, tags and writes the
    # manifest. A newer page without a manifest is a run that stopped in
    # between; picking the older manifest would "publish" a release that is
    # already out, find every step done, and report success.
    $built = Get-ReleasedFiles $releasesDir (Get-PageName '*') | Select-Object -Last 1
    if ($built -and $built.Version -gt $newest.Version) {
        throw "$(Split-Path $built.Path -Leaf) has no manifest: npm run release:win stopped before it tagged v$($built.Version). Finish that release first, or pass -Version."
    }
}
$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
$Version = $manifest.version
$tag = "v$Version"
$commit = $manifest.commit
$page = Join-Path $releasesDir $manifest.page
# A release of before the website had a folder of its own has none.
$site = if ($manifest.PSObject.Properties["site"]) { Join-Path $releasesDir $manifest.site } else { $null }

# ---------------------------------------------------------------------------
# Check everything before changing anything.
# ---------------------------------------------------------------------------

if (-not (Test-NativeSucceeds git -C $root cat-file -e "$commit^{commit}")) { throw "release commit $commit is not in this repository" }
& git -C $root merge-base --is-ancestor $commit $Branch
if ($LASTEXITCODE -ne 0) { throw "release commit $commit is not on $Branch" }

$tagged = Get-TagCommit -Dir $root -Tag $tag
if ($tagged -and $tagged -ne $commit) { throw "$tag already exists on $tagged, not on the release commit $commit" }

if (-not (Test-NativeSucceeds git -C $root remote get-url $Remote)) { throw "no git remote '$Remote'" }

$history = [string]((& git -C $root show "${commit}:HISTORY.md") -join "`n")
$notes = Get-HistoryEntry -HistoryText $history -Version $Version
if (-not $notes) { throw "HISTORY.md has no '## $tag' entry in the release commit - write it (npm run release-notes:catchup) before releasing" }

$repo = $null
if (-not $NoGitHubRelease) {
    if (-not (Test-Path $page)) { throw "page not found: $page" }
    if (-not $site) { throw "the build of v$Version has no website folder - build it again" }
    if (-not (Test-Path (Join-Path $site "index.html"))) { throw "website not found: $site" }
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw "gh (GitHub CLI) is not installed - or pass -NoGitHubRelease" }
    if (-not (Test-NativeSucceeds gh auth status)) { throw "gh is not logged in - run: gh auth login" }
    # owner/repo from the remote's URL (https or ssh).
    $url = [string](& git -C $root remote get-url $Remote)
    if ($url -notmatch 'github\.com[:/]([^/]+/[^/]+?)(\.git)?$') { throw "remote '$Remote' is not a GitHub repository: $url" }
    $repo = $Matches[1]
    $releaseExists = Test-NativeSucceeds gh release view $tag -R $repo

    # What is uploaded passes the privacy scan (docs/releasing.md, "The
    # privacy scan"): the page and the release text. release:win scanned the
    # page it built; this refuses a file put in releases/ by any other way, and notes that name this machine.
    $scanDir = Join-Path ([System.IO.Path]::GetTempPath()) ("$AppName-publish-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $scanDir | Out-Null
    try {
        [System.IO.File]::WriteAllText((Join-Path $scanDir "release-notes.md"), $notes, (New-Object System.Text.UTF8Encoding($false)))
        & node (Join-Path $Tools "check-shipped.mjs") $page $site (Join-Path $scanDir "release-notes.md")
        if ($LASTEXITCODE -ne 0) { throw "the privacy scan found this machine's values in what would be published - nothing was published" }
    }
    finally { Remove-Item $scanDir -Recurse -Force -ErrorAction SilentlyContinue }
}

# ---------------------------------------------------------------------------
# Show it, ask.
# ---------------------------------------------------------------------------

Write-Host ""
Write-Host "  Release:        $tag" -ForegroundColor Green
Write-Host "  Commit:         $commit"
Write-Host "  Tag:            $(if ($tagged) { 'exists' } else { 'to create' })"
Write-Host "  Push:           $Remote $Branch + tags"
if ($repo) {
    Write-Host "  GitHub release: $repo $(if ($releaseExists) { '(exists, left as it is)' } else { '(to create)' })"
    Write-Host "  Attached:       $page as $PublicPageName"
    Write-Host "  Website:        $site, on $Remote $PagesBranch"
}
Write-Host ""
Write-Host $notes
Write-Host ""
if (-not $Yes) {
    $answer = Read-Host "Type 'yes' to publish"
    if ($answer -ne "yes") { Write-Host "Nothing published."; exit 1 }
}

# ---------------------------------------------------------------------------
# Publish. Each step skips what is already done.
# ---------------------------------------------------------------------------

if (-not $tagged) {
    Invoke-GitChecked -C $root tag -a $tag $commit -m "$AppName $Version"
    Write-Host "tagged $tag"
}

Invoke-GitChecked -C $root push $Remote $Branch --follow-tags

if ($repo -and -not $releaseExists) {
    $upload = Join-Path ([System.IO.Path]::GetTempPath()) ("$AppName-upload-" + [guid]::NewGuid())
    New-Item -ItemType Directory -Path $upload | Out-Null
    $notesFile = Join-Path $upload "notes.md"
    $asset = Join-Path $upload $PublicPageName
    try {
        Copy-Item -LiteralPath $page -Destination $asset
        [System.IO.File]::WriteAllText($notesFile, $notes, (New-Object System.Text.UTF8Encoding($false)))
        # --verify-tag: the release is made on the pushed tag; gh never makes one of its own.
        & gh release create $tag $asset -R $repo --verify-tag --title "$AppName $Version" --notes-file $notesFile
        if ($LASTEXITCODE -ne 0) { throw "gh release create failed" }
    }
    finally { Remove-Item $upload -Recurse -Force -ErrorAction SilentlyContinue }
}

if ($repo) { Publish-Website }

Write-Host "`nPublished $tag." -ForegroundColor Green
