/** What went wrong, as text for the page. */
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
