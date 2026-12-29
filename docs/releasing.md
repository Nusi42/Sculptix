# Releasing

As [kit/docs/releasing.md](../kit/docs/releasing.md) says: how a version is built,
checked, published and described. What is different here:

One build makes two things:

- `dist/index.html`, the program for the disk: the page with everything in it, the
  AI too (about 54 MB). It is attached to the GitHub release as `Sculptix.html`.
- `dist/site/`, the website <https://nusi42.github.io/Sculptix/>: the same page
  without the AI (about 2 MB), and the AI's files in `ai/`, which the page loads
  when they are first needed. Their names change with their content, so a browser
  loads them again only when they changed.

`npm run models` runs before the build. It downloads only what is missing and checks
the sums of all.

The privacy scan unpacks the AI's files. One that is byte for byte a public file of
`scripts/models.json` passes unread, because a short pattern turns up in millions of
random letters by chance.

`kit.config.json` holds these settings for the scripts.
