// What the view draws that the page tells in numbers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SQUARE, squaresIn } from "../app/view.ts";

test("the squares of a print bed are as wide as the page tells, from its middle on", () => {
  assert.deepEqual(squaresIn(25), [-25, -20, -10, 0, 10, 20, 25]);
  // The rim is no second line where it lies on one.
  assert.deepEqual(squaresIn(20), [-20, -10, 0, 10, 20]);
  for (const half of [30, 128, 1500]) {
    const inner = squaresIn(half).slice(1, -1);
    assert.ok(
      inner.slice(1).every((at, i) => at - inner[i] === SQUARE),
      String(half),
    );
  }
});
