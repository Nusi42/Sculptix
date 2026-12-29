# Sculptix: working rules

Turns pictures into reliefs to 3D print, in one HTML file. `engine/` turns a
picture and a design into heights, colours, solids and files and knows nothing
of the page; `app/` is the page. `kit/` is a copy of Schichtarbeit, the parts
shared with sister programs: never change it here, change it there and copy it
again (`node kit/check.mjs` finds changes).

- **Before you call something done**: `npm run check`. A change comes with its
  test, and with its doc: `docs/how-it-works.md` for
  what is computed and how, `README.md` for
  what a user sees.
- **The page stays one file** that works from disk without a network. Nothing
  is loaded from or sent to anywhere; only the website loads its AI files, from
  beside the page. `npm run models` fetches them once for the build.
- **The repository is public.** Everything tracked, commit messages included,
  describes only what anyone who clones it needs. How or where somebody works
  (folders, machine, accounts, other projects) goes into untracked files:
  `CLAUDE.local.md`, `.claude/local/`.
- **No private data, no secrets**, in files, messages or history
  (CONTRIBUTING.md, "Private data and secrets"). Never copy a value from a
  private-pattern file; report findings by place and kind.
- **Commits**: only when asked. Conventional Commits, at most 72 characters in
  the subject (CONTRIBUTING.md, "Commit messages"); no session link. Never
  `--no-verify`: fix the finding.
- **Only the master publishes**, `main`, release tags and the website. Rebase, never merge.
  Pushing and `npm run release:publish` need the maintainer's explicit yes.
- **`HISTORY.md` is written by `npm run release-notes:catchup`**, never by
  hand; releases are made as `docs/releasing.md` says.
- **The README's animations** come from `npm run readme:media`
  (`tests/readme/`). Look at them before committing.
