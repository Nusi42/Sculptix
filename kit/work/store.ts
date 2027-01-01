// What the browser keeps for the next visit. All programs of one website share the place,
// so every name begins with the program's own. It may be switched off, full, or hold
// something else; then a page works on without it.

/** The text kept under a name; null when there is none. */
export function kept(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

/**
 * Whether anything is kept under a name that begins so, for `before` of `ownUnit`: ask before this
 * visit keeps something. What lies in the database of `database.ts` is not seen from here.
 */
export function visited(program: string): boolean {
  try {
    return Object.keys(localStorage).some((name) => name.startsWith(program));
  } catch {
    return false;
  }
}

/** Whether it could be kept. When not, it holds until the page is closed. */
export function keep(name: string, text: string): boolean {
  try {
    localStorage.setItem(name, text);
    return true;
  } catch {
    return false;
  }
}

/** What was kept as JSON; undefined when there is none or it is damaged. */
export function keptJson(name: string): unknown {
  try {
    return JSON.parse(kept(name) ?? "") as unknown;
  } catch {
    return undefined;
  }
}
