# Contributing to Sculptix

Thank you for helping.

## How to contribute

- Open an issue first for anything larger than a small fix, so the approach
  can be agreed on.
- Set up as the README's "How it is built" says. `npm ci` turns on the git hooks.
- Run `npm run check` before you push: types, lint, tests,
  the page tests in Chromium and the content guard. A change comes with its
  test and its doc (`docs/how-it-works.md` for what is computed, the README for what a user sees).
- Pull requests are squash-merged: the pull request title becomes the commit
  message, so write it as a
  [Conventional Commit](https://www.conventionalcommits.org/) of at most 72
  characters, for example `fix(frame): close the corners of arches`.

## The order of the settings

A control changes only what lies below it. It never moves itself, nor adds, removes or
changes anything above: the next click would hit something else. So what rules
others out comes first, and what follows from the computing (the legend, the warnings) comes
last. `tests/order.spec.ts` uses every control and finds what breaks this.

## Texts and languages

The source is written in English, and the English text is the key of its
translation. In `app/` a text goes through `t("…")`, in `engine/` through `note("…")`. A new or
changed one goes into every file in `app/lang/`, too, unless `kit/words/` has it. The tests find the texts in
the code and say which translations are missing.

## The shared kit

`kit/` holds what several programs share: controls, colours, languages, printers,
file formats, the guards and the release scripts. It is a copy with the sums of its files in `kit/kit.json`, and
the check refuses changes made here, as the next copy would undo them. Propose
such a change in an issue; it is made at the source.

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
  `SCULPTIX_CHECKOUT_ROLE=master` in its gitignored `.env.local`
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
the README's pictures (`npm run readme:media` records them), and files over
512 KiB. Pictures and models by others do not belong here: tests make what they
need. The AI's files are not in the repository either: `npm run models` downloads
them into `models/` and checks them against the sums in `scripts/models.json`.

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
  `~/.config/sculptix/private-patterns.txt`, or the files
  `SCULPTIX_PRIVATE_PATTERNS` names). The master and its work
  folders fail without any; a plain clone passes. Never copy a value from
  them anywhere. The GitHub account, the website's address and the creator's
  name as the about box shows it (`kit/tools/lib/identity.mjs`) are public and pass.

A finding names the place and the kind, never the value. A push is read commit
by commit, so what a later commit removed is still found. A secret that did
get out is revoked first; removing it from the history does not undo it.

## License of your contribution

Sculptix is licensed under the MIT License ([`LICENSE`](LICENSE)). By
submitting a contribution (a pull request, a patch or any other material sent
for inclusion), you agree that:

1. It is licensed under the MIT License, the same as Sculptix, so anyone may
   use it on the terms of [`LICENSE`](LICENSE). You keep your copyright.
2. It is your own work, or you have the right to submit it under the MIT
   License (for example, your employer has agreed, or it is code under a
   license that allows it, which you name in the pull request).
3. To your knowledge it does not infringe the rights of others.

There is no separate agreement to sign.
