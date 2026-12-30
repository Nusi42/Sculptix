# Releasing

Releases are built on the maintainer's machine, in the master checkout, from a
clean tree. There is no hosted build. What ships is one file, the page with
everything in it, attached to the GitHub release as `<Name>.html`, and the website,
the folder `site` in `kit.config.json`.

```sh
npm run release-notes:catchup   # HISTORY.md: the entry of the coming version
git commit -am "docs(history): add X.Y.Z"   # after reading it
npm run release:win             # gates, build, scan, commit, tag, next version
npm run release:publish         # push, the GitHub release and the website; asks first
```

## The version

It lives in `package.json` (`package-lock.json` records it;
`npm run check:version` holds them together), and the page shows it under
**About**. Between releases it is `X.Y.Z-dev`. `release:win` ships `X.Y.Z` and
then moves the tree on to the next `-dev`: `-- -Bump minor` or
`-- -Bump major` for another step than a patch.

## release:win

`kit/tools/release/release-win.ps1`, in this order:

1. Refuses a dirty tree, a version already tagged or built, and one without
   its `## vX.Y.Z` entry in `HISTORY.md`.
2. Sets the version, removes `dist/`, runs `npm ci`.
3. Version guard, content guard, then `npm run check`. It asks about the last
   one and runs it after five seconds without an answer.
4. Builds the page and scans it (below).
5. Puts it into `releases/<Name>_X.Y.Z.html`, and the
   website into `<Name>_X.Y.Z.site`, commits
   `chore(release): X.Y.Z`, tags it `vX.Y.Z` locally, writes the manifest that
   names the commit, and commits the next development version.

A failure before the commit puts the version files back. `-- -SkipTests` and
`-- -NoClean` are for a second try after a late failure.

`npm run release:win-dev` only builds, scans and drops the page, with the
`-dev` version and nothing written to the tree.

## release:publish

`kit/tools/release/publish-release.ps1` takes the newest manifest in `releases/`
(or `-- -Version X.Y.Z`), checks everything, shows it and waits for `yes`.
Then it pushes `main` with its tags to the remote `github` and makes the GitHub
release, with the entry from `HISTORY.md` as its text, and puts the page on the
website. Done steps are skipped, so it can run again after a failure. A
published tag never moves.

It needs the GitHub CLI, logged in (`gh auth login`). No token is stored in
the repository or read from a file.

## The website

The website is the folder
`<Name>_X.Y.Z.site`, byte for byte: the released page, the files of
`app/public/`, and `sw.js` (`kit/build/`), which keeps a copy: a
visit shows it at once, also without a network, and fetches the newest for the next one. So
who was there before sees a release one visit later. `release:publish` commits it to the branch `gh-pages` and never puts an older version over a newer one.
Nothing is built there, and the branch shares no history with `main`.

Set up once in the repository's settings: **Pages**, "Deploy from a branch",
`gh-pages`, folder `/`.

## The privacy scan

`kit/tools/check-shipped.mjs` searches the page, and the release text, byte for
byte for this machine's folders and user name and for the private patterns
(kit/docs/contributing.md, "Private data and secrets"), inside embedded data too. A
finding stops the release; it names the place and the kind, never the value.
Without a pattern file nothing ships.

## Release notes

`npm run release-notes:catchup` drives Claude over the commits since the last
`vX.Y.Z` tag and writes the entry of the coming version, and of the newest
tagged release if it lacks one (`-- -All`: of every one). The prompts are
`kit/docs/CREATE-RELEASE-NOTES.md` and `kit/docs/RELEASE-NOTES-QUOTE.md`, which ends
the entry with one movie quote (`-- -NoQuote` skips it). Claude never commits.
