# Working rules of every program with this kit

- **Before you call something done**: `npm run check`. A change comes with its
  test, and with its doc.
- **The page stays one file** that works from disk without a network. Nothing is loaded
  from or sent to anywhere, except what `CLAUDE.md` names.
- **A control changes only what lies below it.** What decides comes before what it
  decides; what it rules out above stays in its place, disabled, with the reason.
- **No setting is silently without effect.** Disable it with the reason, or say which
  value is really used.
- **`kit/` is a copy** of Schichtarbeit: never change it here, change it there and copy
  it again. The pre-commit hook and `npm run check` find changes, and the check what no
  longer fits after a new copy.
- **Look in `kit/` first**, before you build a control, script, check or tool. What a
  second program needs too belongs in Schichtarbeit, not in here: propose it there.
- **A part of `kit/` that almost fits is changed in Schichtarbeit**, and every program
  gets it. Never keep or build your own over a detail such as a tooltip, an id or a
  place on the page: say what is missing, and use the part once it has it.
- **What the kit says is not said again.** `CLAUDE.md`, `CONTRIBUTING.md` and
  `docs/releasing.md` hold only what is special to the program, and name the kit's file
  for the rest.
- **The repository is public, or will be.** Everything tracked, commit messages
  included, describes only what anyone who clones it needs. How or where somebody
  works (folders, machine, accounts, other projects) goes into untracked files:
  `CLAUDE.local.md`, `.claude/local/`.
- **No private data, no secrets**, in files, messages or history
  (kit/docs/contributing.md, "Private data and secrets"). Never copy a value from a
  private-pattern file; report findings by place and kind.
- **Commits**: only when asked. Conventional Commits, at most 72 characters in
  the subject (kit/docs/contributing.md, "Commit messages"); no session link. Never
  `--no-verify`: fix the finding.
- **Only the master publishes**, `main`, release tags and the website. Rebase, never
  merge. Pushing and `npm run release:publish` need the maintainer's explicit yes.
- **`HISTORY.md` is written by `npm run release-notes:catchup`**, never by hand;
  releases are made as `kit/docs/releasing.md` says.
- **The README's animations** come from `npm run readme:media`, where there are any.
  Look at them before committing.
- **A file that a release has written opens in every later one, and gives the same thing.**
  Files hold every setting (or the usual values of a format are frozen in a test), and say
  their program and format (kit/work/saved.ts). Within a format things are only added: a
  new setting gets, where a file lacks it, the value that means "as before"; the limits of a
  number only become wider, and no choice goes. A new name, unit or meaning is a new format
  with a step, which is never changed after a release. `tests/saved/` holds files as
  the versions wrote them (kit/testing/saved.ts): never change those of a release.
