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

Commit messages, checkouts and pushes, private data, the shared kit and the order of the
settings are the same in every program with this kit: see
[kit/docs/contributing.md](kit/docs/contributing.md). `tests/order.spec.ts` uses every
control and finds what changes something above it.

## Texts and languages

The source is written in English, and the English text is the key of its
translation. In `app/` a text goes through `t("…")`, in `engine/` through `note("…")`. A new or
changed one goes into every file in `app/lang/`, too, unless `kit/words/` has it. The tests find the texts in
the code and say which translations are missing.

## Pictures and models

None by others belong here: tests make what they need. The AI's files are not in the
repository either: `npm run models` downloads them into `models/` and checks them
against the sums in `scripts/models.json`.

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
