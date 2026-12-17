import test from "node:test";
import assert from "node:assert/strict";
import { align } from "../src/steps.ts";
const before = {
  steps: [
    { kind: "Exit" },
    { kind: "Return", line: 5, text: "return x" },
    { kind: "Step", line: 3, text: "check()" },
  ],
  edges: [
    [2, 1, ""],
    [1, 0, ""],
  ],
};
test("inserting a guard changes its predecessor edge but preserves a moved return", () => {
  const after = {
    steps: [...before.steps, { kind: "Branch", line: 4, text: "ready" }],
    edges: [
      [2, 3, ""],
      [3, 1, "yes"],
      [3, 0, "no"],
      [1, 0, ""],
    ],
  };
  const rows = align(before, after);
  assert.deepEqual(
    rows.map((r) => r.changed),
    [true, true, false],
  );
  assert.equal(rows[1].left, undefined);
  assert.deepEqual(
    align(before, before).map((r) => r.changed),
    [false, false],
  );
});
test("one-sided functions retain every body step", () => {
  assert.ok(align(before, null).every((r) => r.left && !r.right && r.changed));
  assert.equal(align(null, before).length, 2);
});
