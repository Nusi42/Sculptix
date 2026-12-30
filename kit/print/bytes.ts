// Files put together from pieces: a large one is longer than one string may be.

export function joined(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** About as many characters as are made into bytes in one go. */
const CHUNK = 1 << 20;

/** The texts one after the other, as UTF-8. */
export function encoded(texts: Iterable<string>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let open = "";
  for (const text of texts) {
    open += text;
    if (open.length < CHUNK) continue;
    chunks.push(encoder.encode(open));
    open = "";
  }
  chunks.push(encoder.encode(open));
  return joined(chunks);
}
