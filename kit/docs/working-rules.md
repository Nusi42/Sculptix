# Working rules of every program with this kit

- **Before you call something done**: `npm run check`. A change comes with its
  test, and with its doc.
- **The page stays one file** that works from disk without a network.
- **A control changes only what lies below it.** What decides comes before what it
  decides; what it rules out above stays in its place, disabled, with the reason.
- **No setting is silently without effect.** Disable it with the reason, or say which
  value is really used.
- **`kit/` is a copy** of Schichtarbeit: never change it here, change it there and copy
  it again. `npm run check` finds changes, and what no longer fits after a new copy.
- **The repository is public, or will be.** Everything tracked, commit messages
  included, describes only what anyone who clones it needs. How or where somebody
  works (folders, machine, accounts, other projects) goes into untracked files:
  `CLAUDE.local.md`, `.claude/local/`.
- **No private data, no secrets**, in files, messages or history
  (CONTRIBUTING.md, "Private data and secrets"). Never copy a value from a
  private-pattern file; report findings by place and kind.
- **Commits**: only when asked. Conventional Commits, at most 72 characters in
  the subject (CONTRIBUTING.md, "Commit messages"); no session link. Never
  `--no-verify`: fix the finding.
- **Only the master publishes**, `main`, release tags and the website. Rebase, never
  merge. Pushing and `npm run release:publish` need the maintainer's explicit yes.
- **`HISTORY.md` is written by `npm run release-notes:catchup`**, never by hand;
  releases are made as `kit/docs/releasing.md` says.
- **The README's animations** come from `npm run readme:media`, where there are any.
  Look at them before committing.
