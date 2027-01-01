// What the filament costs, and what a print takes of it, said the same way in every program.
import { readNumber, typed } from "./controls.ts";
import { button, h } from "./dom.ts";
import type { Fact } from "./export.ts";
import { CHANGE, type Estimate } from "../print/estimate.ts";
import { keep, kept } from "../work/store.ts";

/** The page's `t`, which puts the values in their places. */
export type Say = (text: string, ...values: (string | number)[]) => string;

/** The number in "25", "25 €", "CHF 25", "Rs.500" or "25.-"; the point of an abbreviation is none of its. */
const MONEY =
  /^(?:[\p{Sc}\p{L}\p{M}\s]*[\p{L}\p{M}]\.\s*|[\p{Sc}\p{L}\p{M}\s]*)(\d+(?:[.,]\d*)?|[.,]\d+)(?:(?<=[.,])[-–])?[\p{Sc}\p{L}\p{M}\s]*\.?$/u;
const moneyIn = (text: string) => readNumber(MONEY.exec(text.trim())?.[1] ?? "");

/** The price of 1 kg in whatever money, out of what was typed or kept; 0 when nobody said. */
export function priceOf(given: unknown): number {
  const n = typeof given === "string" ? moneyIn(given) : given;
  return typeof n === "number" && n > 0 && n < 1e6 ? n : 0;
}

/**
 * What 1 kg costs this user, for `price` of `printerRows`. Kept in the browser under `storedAs`;
 * `before` is what an earlier version kept elsewhere. `changed` runs after another price.
 */
export function ownPrice(
  storedAs: string,
  o: { before: number | undefined; changed: () => void },
): { get: () => number; put: (price: number) => void } {
  const was = kept(storedAs);
  let now = was === null ? priceOf(o.before) : priceOf(was);
  return {
    get: () => now,
    put: (price) => {
      now = price;
      keep(storedAs, String(price));
      o.changed();
    },
  };
}

/** The field for the price, for the settings in the menu. `show` puts a price into it. */
export function priceField(t: Say, change: (price: number) => void) {
  let now = 0;
  const { element: input, show } = typed({
    t,
    id: "price",
    text: () => (now > 0 ? String(now) : ""),
    read: (text) => {
      const price = priceOf(text);
      // Nothing, or 0, is no price; anything else has to be one.
      return price > 0 || text.trim() === "" || moneyIn(text) === 0 ? price : undefined;
    },
    put: (price) => {
      now = price;
      change(price);
    },
  });
  const name = h("label", { for: "price" }, t("Filament: price per kg"));
  return {
    element: h("div", { class: "price" }, name, input),
    show: (price: number) => {
      now = price;
      show();
    },
  };
}

/** "on 3 print beds", to go behind the number of parts; "" when one is enough. */
export const onBeds = (beds: number, t: Say): string =>
  beds > 1 ? t("on {0} print beds", beds) : "";

/** "62 × 40 × 3 mm · Parts: 3 · on 2 print beds": the first line of `facts`. One part is not told. */
export const sizeText = (sizes: readonly string[], parts: number, beds: number, t: Say): string =>
  [...sizes, parts > 1 ? t("Parts: {0}", parts) : "", onBeds(beds, t)]
    .filter((text) => text !== "")
    .join(" · ");

/** "About 53 g PLA, 1 h 25 min to print, filament for 1.06"; without a price only the first two. */
export function takenText({ material, weight, time }: Estimate, price: number, t: Say): string {
  const minutes = Math.max(5, Math.round(time / 5) * 5);
  const hours = Math.floor(minutes / 60);
  const grams = weight.toFixed(0);
  const cost = (weight / 1000) * price;
  const text = [
    hours > 0
      ? t("About {0} g {1}, {2} h {3} min to print", grams, material, hours, minutes % 60)
      : t("About {0} g {1}, {2} min to print", grams, material, minutes),
    ...(cost > 0 ? [t("filament for {0}", cost.toFixed(2))] : []),
  ].join(", ");
  if (/\{\d\}/.test(text)) throw new Error("this t does not put values in their places");
  return text;
}

/**
 * "Filament changes with one nozzle: about 600, for 240 g and 19 h more", out of what
 * `filamentChanges` counts; "" without any, and only how many while they take little, or where
 * somebody has to do each: `several` is that of `UserBed`.
 */
export function changesText(times: number, several: boolean, t: Say): string {
  if (times < 1) return "";
  const about = Number(times.toPrecision(2));
  if (!several) return t("Filament changes by hand: about {0}", about);
  const hours = changing(about);
  return hours < 1
    ? t("Filament changes with one nozzle: about {0}", about)
    : t(
        "Filament changes with one nozzle: about {0}, for {1} g and {2} h more",
        about,
        Number((about * CHANGE.grams).toPrecision(2)),
        hours,
      );
}
const changing = (times: number) => Math.round((times * CHANGE.minutes) / 60);

/**
 * The same as a line of `facts`, with the way out where the text says at least an hour more or the
 * changes are done by hand: `toOne` puts the whole object into one filament, as one step, and says so.
 */
export function changesFact(
  times: number,
  { several, t, toOne }: { several: boolean; t: Say; toOne: () => void },
): Fact {
  const text = changesText(times, several, t);
  const much = text !== "" && (!several || changing(Number(times.toPrecision(2))) >= 1);
  return much ? { text, lead: button(t("One filament"), toOne, { class: "lead" }) } : text;
}
