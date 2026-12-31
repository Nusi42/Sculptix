// What the filament costs, and what a print takes of it, said the same way in every program.
import { h } from "./dom.ts";
import { CHANGE, type Estimate } from "../print/estimate.ts";

/** The page's `t`, which puts the values in their places. */
export type Say = (text: string, ...values: (string | number)[]) => string;

/** The price of 1 kg in whatever money, out of what was typed or kept; 0 when nobody said. */
export function priceOf(given: unknown): number {
  const n = typeof given === "string" ? Number(given.trim().replace(",", ".")) : given;
  return typeof n === "number" && n > 0 && n < 1e6 ? n : 0;
}

/** The field for the price, for the settings in the menu. `show` puts a price into it. */
export function priceField(t: (text: string) => string, change: (price: number) => void) {
  const input = h("input", {
    id: "price",
    type: "text",
    inputmode: "decimal",
    autocomplete: "off",
  });
  const show = (price: number) => {
    input.value = price > 0 ? String(price) : "";
  };
  input.addEventListener("change", () => {
    const price = priceOf(input.value);
    show(price);
    change(price);
  });
  const element = h("label", { class: "price" }, h("span", {}, t("Filament: price per kg")), input);
  return { element, show };
}

/** "on 3 print beds", to go behind the number of parts; "" when one is enough. */
export const onBeds = (beds: number, t: Say): string =>
  beds > 1 ? t("on {0} print beds", beds) : "";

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
 * `filamentChanges` counts; "" without any, and only how many while they take little.
 */
export function changesText(times: number, t: Say): string {
  if (times < 1) return "";
  const about = Number(times.toPrecision(2));
  const hours = Math.round((about * CHANGE.minutes) / 60);
  return hours < 1
    ? t("Filament changes with one nozzle: about {0}", about)
    : t(
        "Filament changes with one nozzle: about {0}, for {1} g and {2} h more",
        about,
        Number((about * CHANGE.grams).toPrecision(2)),
        hours,
      );
}
