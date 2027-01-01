// What a user owns, in the menu: millimetres or inches, the printer with its bed, whether it
// changes the filament by itself, and what that costs. The same rows in every program.
import { PRINTERS } from "../print/printers.ts";
import { BED_LIMITS, type BedOfDesign, type UserBed } from "../work/bed.ts";
import type { ownUnit } from "../work/unit.ts";
import { h } from "./dom.ts";
import { priceField, type Say } from "./filament.ts";
import { Rows } from "./rows.ts";
import { lengthChoice } from "./tools.ts";

export interface PrinterRows {
  t: Say;
  unit: ReturnType<typeof ownUnit>;
  bed: UserBed;
  /** What the open design was laid out for; undefined for programs that do not save it. */
  ofDesign: () => BedOfDesign | undefined;
  /** What 1 kg of filament costs, 0 for unknown; the program keeps it. */
  price: { get: () => number; put: (price: number) => void };
}

/** The rows for `settings` of `headTools`; `sync` when one of them was changed elsewhere. */
export function printerRows(o: PrinterRows): { element: HTMLElement; sync: () => void } {
  const { t, bed, ofDesign } = o;
  const rows = new Rows({ t });
  const unit = lengthChoice(t, {
    get: o.unit.get,
    put: (to) => {
      o.unit.put(to);
      sync();
    },
  });
  const price = priceField(t, o.price.put);
  const now = () => bed.now(ofDesign());
  /** One row changes what others show. */
  const then = (change: () => void) => {
    change();
    sync();
  };
  const printers = h(
    "select",
    { id: "printer" },
    h("option", { value: "" }, t("Not in the list")),
    ...Object.entries(PRINTERS).map(([maker, all]) =>
      h(
        "optgroup",
        { label: maker },
        ...all.map((p) => h("option", { value: `${maker} ${p.name}` }, p.name)),
      ),
    ),
  );
  printers.addEventListener("change", () => {
    then(() => {
      bed.choose(printers.value, ofDesign());
    });
  });
  const side = (key: "bedWidth" | "bedDepth", label: string) =>
    rows.number(
      label,
      () => now()[key],
      (to) => {
        then(() => {
          bed.change({ [key]: to }, ofDesign());
        });
      },
      { min: BED_LIMITS[0], max: BED_LIMITS[1], far: 500, step: 1, length: o.unit.get },
    );
  const element = h(
    "div",
    { id: "printing", class: "rows" },
    unit.element,
    rows.row(
      t("Printer"),
      rows.follows(printers, () => {
        printers.value = now().printer;
      }),
    ),
    side("bedWidth", t("Print bed width")),
    side("bedDepth", t("Print bed depth")),
    rows.onOff(
      t("Changes filaments by itself"),
      () => bed.several,
      (to) => {
        then(() => {
          bed.changesFilament(to);
        });
      },
      {
        help: t(
          "For several nozzles or a colour changer. New things then begin in filaments of their own. What is there stays as it is.",
        ),
      },
    ),
    rows.onOff(
      t("A print bed for each filament"),
      () => now().oneFilament,
      (oneFilament) => {
        then(() => {
          bed.change({ oneFilament }, ofDesign());
        });
      },
      {
        help: t(
          "For printers that do not change the filament by themselves. A piece of several filaments still needs the change.",
        ),
      },
    ),
    price.element,
  );
  const sync = () => {
    unit.sync();
    rows.sync(element);
    price.show(o.price.get());
  };
  sync();
  return { element, sync };
}
