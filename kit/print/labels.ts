// Maps that say for each point of a picture, row by row, what it belongs to: a colour, a part.

type Labels = Uint8Array | Int16Array;

/** Room to count every label, below 0 too. */
const MOST = 1 << 16;
const ZERO = MOST / 2;

/** Joins every patch smaller than `least` points to the neighbour it touches most. */
export function withoutSpecks<T extends Labels>(labels: T, width: number, least: number): T {
  const seen = new Uint8Array(labels.length);
  const out = labels.slice() as T;
  const patch = new Int32Array(labels.length);
  const touches = new Uint32Array(MOST);
  for (let start = 0; start < labels.length; start++) {
    if (seen[start]) continue;
    const own = labels[start] ?? 0;
    let count = 1;
    patch[0] = start;
    seen[start] = 1;
    // In the order they were met: the first wins a tie.
    const met: number[] = [];
    for (let n = 0; n < count; n++) {
      const i = patch[n] ?? 0;
      const x = i % width;
      for (let side = 0; side < 4; side++) {
        if ((side === 0 && x === 0) || (side === 1 && x === width - 1)) continue;
        const j = side === 0 ? i - 1 : side === 1 ? i + 1 : side === 2 ? i - width : i + width;
        if (j < 0 || j >= labels.length) continue;
        const label = labels[j] ?? 0;
        if (label !== own) {
          const times = touches[label + ZERO] ?? 0;
          if (times === 0) met.push(label);
          touches[label + ZERO] = times + 1;
        } else if (!seen[j]) {
          seen[j] = 1;
          patch[count++] = j;
        }
      }
    }
    if (count < least && met.length > 0) {
      const often = (label: number) => touches[label + ZERO] ?? 0;
      const to = met.reduce((a, b) => (often(b) > often(a) ? b : a));
      for (let n = 0; n < count; n++) out[patch[n] ?? 0] = to;
    }
    for (const label of met) touches[label + ZERO] = 0;
  }
  return out;
}

/** Each point gets the label most points up to `reach` around it have; its own wins a tie. */
export function evened<T extends Labels>(labels: T, width: number, reach: number): T {
  const out = labels.slice() as T;
  if (reach < 1) return out;
  const height = labels.length / width;
  const count = new Uint32Array(MOST);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const own = labels[y * width + x] ?? 0;
      const [x0, x1] = [Math.max(0, x - reach), Math.min(width - 1, x + reach)];
      const [y0, y1] = [Math.max(0, y - reach), Math.min(height - 1, y + reach)];
      let same = true;
      for (let v = y0; v <= y1 && same; v++)
        for (let u = x0; u <= x1 && same; u++) same = labels[v * width + u] === own;
      if (same) continue;
      const often = (label: number) => count[label + ZERO] ?? 0;
      for (let v = y0; v <= y1; v++)
        for (let u = x0; u <= x1; u++) {
          const label = labels[v * width + u] ?? 0;
          count[label + ZERO] = often(label) + 1;
        }
      let best = own;
      for (let v = y0; v <= y1; v++)
        for (let u = x0; u <= x1; u++) {
          const label = labels[v * width + u] ?? 0;
          if (often(label) > often(best)) best = label;
        }
      for (let v = y0; v <= y1; v++)
        for (let u = x0; u <= x1; u++) count[(labels[v * width + u] ?? 0) + ZERO] = 0;
      out[y * width + x] = best;
    }
  return out;
}
