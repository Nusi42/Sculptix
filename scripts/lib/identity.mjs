// The one identity every commit of the maintainer's checkouts carries:
// GitHub's no-reply address, so no personal address or machine account name
// reaches the history.

/** GitHub's no-reply address of the maintainer's account. */
const NO_REPLY = "167581605+Nusi42@users.noreply.github.com";

/** The public commit identity: the GitHub login and its no-reply address. */
export const COMMIT_IDENTITY = Object.freeze({
  name: NO_REPLY.slice(NO_REPLY.indexOf("+") + 1, NO_REPLY.indexOf("@")),
  email: NO_REPLY,
});

/**
 * The name of the creator as the page's about box shows it. The maintainer
 * made this one spelling public; the guards let through no other.
 */
export const CREATOR = "Nusi㊷";

/** The program's website on GitHub Pages: its address holds the login, and is public. */
export const WEBSITE = `https://${COMMIT_IDENTITY.name.toLowerCase()}.github.io/Sculptix/`;

/** The same as git writes it. */
export const PUBLIC = `${COMMIT_IDENTITY.name} <${COMMIT_IDENTITY.email}>`;
