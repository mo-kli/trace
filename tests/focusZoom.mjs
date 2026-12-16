import { test } from "node:test";
import assert from "node:assert/strict";
import { focusStop } from "../src/focusZoom.ts";
test("fit absorbs the first gesture and its momentum", () => {
  const stop = focusStop();
  for (const ms of [0, 20, 90, 250, 390])
    assert.equal(stop.push(ms, 250), false);
  assert.equal(stop.push(800, 30), false);
  assert.equal(stop.push(816, 60), true);
  stop.reset();
  assert.equal(stop.push(1000, 500), false);
  assert.equal(stop.push(5000, 120), true);
});
