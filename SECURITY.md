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
elsewhere: the projects (`kit/print/zip.ts`, `engine/project.ts`,
`engine/design.ts`) and the pictures, which the browser decodes
(`app/platform.ts`). A damaged or crafted file must give an
error, never a crash or worse.

Sculptix computes everything on your own computer, the AI too. Pictures and
projects are never sent anywhere. The program for the disk and the website load
map data from the services the README names, but only after **Map…** is pressed. These see which part
is looked at and what is searched for; `app/map.ts` asks them and `engine/map.ts` reads their tiles. The
website also loads its own AI files, from beside the page. Nothing else is loaded.

Please test only on your own computer, and not on the map's services.
