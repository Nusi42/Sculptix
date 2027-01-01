// The page that `recordAbout` opens: solids in the program's own 3D view.
import { SolidsView, type Shown } from "../view/solids.ts";

const canvas = document.querySelector("canvas");
if (canvas) {
  const viewer = new SolidsView(canvas);
  viewer.plain = true;
  Object.assign(globalThis, {
    showScene: (solids: Shown[], zoom: number) => {
      viewer.show(solids, { square: 10, layer: 0.2, beds: [], measured: "all" }, "about");
      // Only the solids, without lines on the ground, and as large as they fit.
      viewer["floor"] = undefined;
      viewer["zoom"] = zoom;
    },
  });
}
