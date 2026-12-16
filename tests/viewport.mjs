import { test } from "node:test";
import assert from "node:assert/strict";
import { intersects, windowBounds, sameBounds } from "../src/viewport.ts";

test("pan buffer keeps nearby cards and wires spanning the canvas", () => {
  const bounds = (x) =>
    windowBounds({ transform: [x, 0, 1], width: 800, height: 600 });
  const view = bounds(0);
  assert.ok(sameBounds(view, bounds(10)));
  assert.ok(!sameBounds(view, bounds(700)));
  assert.ok(intersects(view, -5000, 200, 5000, 200));
  assert.ok(intersects(view, 900, 200, 1000, 300));
  assert.ok(!intersects(view, 3000, 200, 5000, 300));
});
test("visible world area stays inside the buffer across zoom and pan", () => {
  for (const z of [0.01, 0.49, 0.5, 1, 2.2]) {
    const view = windowBounds({
      transform: [-3550, 770, z],
      width: 800,
      height: 500,
    });
    assert.ok(view.left < 3550 / z && view.right > 4350 / z);
    assert.ok(view.top < -770 / z && view.bottom > -270 / z);
  }
});
