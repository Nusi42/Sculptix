# Security

## Reporting a problem

If you find a security problem in Sculptix, please report it privately, not in
a public issue:

1. Open the [Security tab](https://github.com/Nusi42/Sculptix/security) of this
   repository.
2. Choose **Report a vulnerability** and describe what you found.

Only the maintainer sees the report. Please include what is needed to
understand and repeat the problem: the Sculptix version or the commit, the
steps, what you expected and what happened, and how serious you think it is.
If a file causes it, a small one of your own that shows the problem helps most.

Once the problem is fixed, the fix ships in a release with a short note, and
you are named as the finder if you wish.

## What is covered

Fixes go into the newest release and
the `main` branch; older releases are not patched.

The parts most worth a look are the readers of files that come from
elsewhere: the STL models to cut out (`engine/stl.ts`), and the designs that
come from a file or a link (`engine/design.ts`, `app/plan-model.ts`). A damaged or crafted file must give an
error, never a crash or worse.

Sculptix builds everything on your own computer. Designs and models
are never sent anywhere; the page loads nothing from the network. Please test only on your own computer.
