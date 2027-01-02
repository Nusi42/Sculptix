// A 3D model that was opened: from which side it becomes a picture.
import { seenFrom, SIDES, type Side } from "../engine/model.ts";
import type { Triangles } from "../kit/print/stl.ts";
import { button, h } from "../kit/ui/dom.ts";
import { does } from "./icons.ts";
import { t } from "./lang.ts";
import { canvasWith } from "./platform.ts";

const names: Readonly<Record<Side, string>> = {
  front: t("Front"),
  back: t("Back"),
  left: t("Left side"),
  right: t("Right side"),
  top: t("Top"),
  below: t("Below"),
};

/** Shows the model from all sides; undefined if none is chosen. */
export function askSide(model: Triangles): Promise<Side | undefined> {
  const title = t("Which side becomes the relief?");
  const dialog = h("dialog", { id: "sides", "aria-label": title });
  return new Promise((done) => {
    let out: Side | undefined;
    const all = SIDES.map((side) => {
      const canvas = canvasWith(seenFrom(model, side, 180).picture);
      canvas.ariaHidden = "true";
      const b = button(canvas, () => {
        out = side;
        dialog.close();
      });
      b.append(h("span", {}, names[side]));
      return b;
    });
    dialog.append(
      h(
        "div",
        { class: "head" },
        h("h2", {}, title),
        does("cross", t("Close"), () => {
          dialog.close();
        }),
      ),
      h("div", { class: "sides" }, ...all),
    );
    dialog.addEventListener("close", () => {
      dialog.remove();
      done(out);
    });
    document.body.append(dialog);
    dialog.showModal();
    all[0].focus();
  });
}
