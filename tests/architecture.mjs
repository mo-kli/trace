import test from "node:test";
import assert from "node:assert/strict";
import { atBase, compareEdges } from "../src/architecture.ts";
test("compare a replaced call once even though both endpoints index it", () => {
  const edges = (label) => Array(2).fill([{ from: 0, to: 1, label }]);
  assert.deepEqual(
    compareEdges(edges("a"), edges("b")).map((e) => e.delta),
    ["−", "+"],
  );
  assert.deepEqual(compareEdges(edges("a"), edges("a")), []);
  const base = atBase([
    { status: "Added" },
    { status: "Deleted" },
    { status: "Modified", prior: { calls: ["old"] }, calls: [] },
  ]);
  assert.deepEqual(
    base.map((f) => f.status),
    ["Deleted", "Unchanged", "Modified"],
  );
  assert.deepEqual(base[2].calls, ["old"]);
});
