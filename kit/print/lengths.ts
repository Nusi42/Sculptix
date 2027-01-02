// Lengths: a design always holds millimetres; the page shows and reads millimetres or inches.

export type LengthUnit = "mm" | "in";

export const MM_PER_INCH = 25.4;

const FACTORS: Record<string, number> = {
  mm: 1,
  cm: 10,
  in: MM_PER_INCH,
  inch: MM_PER_INCH,
  inches: MM_PER_INCH,
  '"': MM_PER_INCH,
  "″": MM_PER_INCH,
};

/**
 * Reads a length as someone types it, in millimetres: `12.5`, `12,5 mm`, `3/4"`,
 * `1 1/2 in`, `4 cm`. A bare number is in `unit`. Undefined when it is not a length.
 */
export function parseLength(text: string, unit: LengthUnit): number | undefined {
  const m =
    /^([+-]?)(?:(\d+)[\s-]+)?(\d*[.,]?\d+|\d+[.,])(?:\s*\/\s*(\d+))?\s*(mm|cm|inches|inch|in|"|″)?$/i.exec(
      // As phones and word processors write them.
      text.trim().replace(/[”“]/g, '"').replace(/−/g, "-").replace(/⁄/g, "/"),
    );
  if (!m) return undefined;
  const [, sign, whole, number = "", under, suffix] = m;
  // "1 5" is no length; "1 1/2" is.
  if (whole !== undefined && under === undefined) return undefined;
  const top = Number(number.replace(",", "."));
  const value = Number(whole ?? 0) + top / Number(under ?? 1);
  const mm = value * (FACTORS[(suffix ?? unit).toLowerCase()] ?? 1);
  if (!Number.isFinite(mm)) return undefined;
  return sign === "-" ? -mm : mm;
}

/** A length with its unit, to read beside a drawing. */
export const roughLength = (mm: number, unit: LengthUnit): string =>
  unit === "mm" ? `${Number(mm.toFixed(1))} mm` : `${Number((mm / MM_PER_INCH).toFixed(2))} in`;

/** Lengths that belong together, with the unit once: "150 × 112.5 mm". */
export const roughSize = (all: readonly number[], unit: LengthUnit): string =>
  all
    .map((mm) => roughLength(mm, unit))
    .join(" × ")
    .replaceAll(` ${unit} ×`, " ×");

/** US fluid ounces are 231 / 128 cubic inches. */
const PER_OUNCE = (231 / 128) * MM_PER_INCH ** 3;

/** What something holds, from mm³: "4.2 ml", "231 ml", "1.34 l", or "7.8 fl oz" beside inches. */
export function roughVolume(mm3: number, unit: LengthUnit): string {
  const n = mm3 / (unit === "mm" ? 1000 : PER_OUNCE);
  const small = Number(n.toFixed(n < 20 ? 1 : 0));
  if (unit === "in") return `${small} fl oz`;
  return small < 1000 ? `${small} ml` : `${Number((n / 1000).toFixed(2))} l`;
}

/** A length without its unit, rounded to what a printer can tell apart. */
export const formatLength = (mm: number, unit: LengthUnit): string =>
  unit === "mm" ? String(Number(mm.toFixed(2))) : String(Number((mm / MM_PER_INCH).toFixed(4)));

/** How far an arrow key goes, in mm: `step` of them, or a fraction of an inch that is about as fine. */
export const lengthStep = (step: number, unit: LengthUnit): number =>
  unit === "mm" ? step : inInches(step) * MM_PER_INCH;
const inInches = (step: number): number => {
  if (step >= 1)
    return [1 / 16, 1 / 8, 1 / 4, 1 / 2].reduce((a, b) =>
      Math.abs(b * MM_PER_INCH - step) < Math.abs(a * MM_PER_INCH - step) ? b : a,
    );
  if (step >= 0.5) return 1 / 64;
  // Finer than rulers go: thousandths.
  return Math.max(1, Math.round((step / MM_PER_INCH) * 1000)) / 1000;
};
