# Contributing: what every program with this kit has in common

The program's own `CONTRIBUTING.md` says how to begin and what is special to it.
`<id>` stands for the `id` in its `kit.config.json`, `<ID>` for the same in capitals.

## The shared kit

`kit/` holds what several programs share: controls, colours, languages, printers,
file formats, the guards, the release scripts and these documents. It is a copy
with the sums of its files in `kit/kit.json`. The pre-commit hook and the checks
refuse changes made here, as the next copy would undo them. Propose such a change in
an issue; it is made at the source.

## The order of the settings

A control changes only what lies below it. It never moves itself, nor adds, removes or
changes anything above: the next click would hit something else. So what rules
others out comes first, and what follows from the computing (a legend, warnings) comes
last.

## Commit messages

Conventional Commits in plain English: `<type>(<scope>): <summary>`, a type
of feat, fix, perf, refactor, test, docs, build, ci, chore, style or revert,
an optional lower-case scope, an imperative summary, the whole subject at
most 72 characters and without a closing period. A blank line, then a body
that says what changed and why. No session trailer and no claude.ai link.
The commit-msg hook (`kit/tools/check-commit-msg.mjs`, rule in
`kit/tools/lib/commit-message.mjs`) checks it.

## Checkouts and pushes

`main` is a straight line: branches are combined by rebasing onto `main` and
a fast-forward, never with a merge commit. GitHub's ruleset on `main` refuses
a force push, a deletion and a merge commit; only the maintainer can bypass it.

A contributor's clone is **plain**: its pushes run the pre-push hook's
private-data and no-merge checks and `npm run check`. The maintainer keeps more checkouts:

- **The master** is the only checkout that publishes. It is marked by
  `<ID>_CHECKOUT_ROLE=master` in its gitignored `.env.local`
  (`npm run guard-master` writes it and turns the hooks on). It pushes only
  `main`, release tags (`v<semver>`) and the website (`gh-pages`, by
  `npm run release:publish`) to its remote `github`:
  `git push github main`. It builds nothing then: every pushed commit must
  carry the public identity (`kit/tools/lib/identity.mjs`), a message by the
  rule and no private data or secret, no merge commit, and every tracked file passes the content guard.
- **A work folder**'s `origin` is the master's path, with a push URL that
  leads nowhere (`git remote set-url --push origin no-push-pull-from-the-master`),
  so the master fetches its branch instead. It pushes only to a sibling work
  folder, after the same checks of the commits and `npm run check`.

Nothing pushes into the master, not even by its path: a push whose remote is
a local path to a marked master is refused for every checkout.

`node kit/tools/checkout-role.mjs role` prints a checkout's role. The pre-push
hook (`kit/tools/pre-push.mjs`, decided in `kit/tools/lib/push-plan.mjs`) refuses
every other push and names the command to use. Never push with
`--no-verify`: fix the finding.

## What the repository holds

Code and text only. `kit/tools/check-clean.mjs` refuses binary files other than
the README's pictures (`npm run readme:media` records them) and samples of saved
files in `tests/saved/`, whose ZIPs it opens, and files over 512 KiB. Models and pictures by others do not belong here: tests make what they
need.

The repository is public: commit only what anyone who clones it needs to
build, test, use or release the program. Your own setup (folders, machine,
accounts, notes) stays in untracked files: `CLAUDE.local.md`,
`.claude/local/`, `*.local.md`.

## Private data and secrets

The program needs no secret, and none belongs here: no key, token, password
or `.env` file. Publishing a release uses the login of the GitHub CLI, which
keeps it outside the repository.

`kit/tools/check-clean.mjs` holds every file, commit message, identity and
pushed commit to this, in the hooks and in `npm run check`. It looks for:

- **Files that cannot be read**: every text file has to be UTF-8, as nothing would
  be found in another encoding. Windows PowerShell 5.1 writes UTF-16 with `>`.
- **Secrets by their shape**: private keys and access tokens
  (`kit/tools/lib/secrets.mjs`), in every checkout.
- **Private patterns**: the maintainer's private details, as regular
  expressions, one per line, in files outside every repository
  (`~/.config/common/private-patterns.txt` and
  `~/.config/<id>/private-patterns.txt`, or the files
  `<ID>_PRIVATE_PATTERNS` names). The master and its work
  folders fail without any; a plain clone passes. Never copy a value from
  them anywhere. The GitHub account, the website's address and the creator's
  name as the about box shows it (`kit/tools/lib/identity.mjs`) are public and pass.

A finding names the place and the kind, never the value. A push is read commit
by commit, so what a later commit removed is still found. A secret that did
get out is revoked first; removing it from the history does not undo it.
