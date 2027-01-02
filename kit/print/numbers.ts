// Small sums that many parts need.

/** The number nearest to `v` from `low` to `high`; a share of 1 without these. */
export const clamp = (v: number, low = 0, high = 1): number => Math.min(high, Math.max(low, v));

/** A share of the way from 0 to 1 that begins and ends slowly. */
export const eased = (share: number): number => share * share * (3 - 2 * share);

/** From 0 to 1 while `v` goes from `from` to `to`, which may be the smaller one, slow at both ends. */
export const smoothstep = (from: number, to: number, v: number): number =>
  eased(clamp((v - from) / (to - from || 1e-9)));
