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
import { consumers } from "../src/architecture.ts";
test("an unchanged caller remains discoverable after a function disappears", () => {
  const e = { from: 1, to: 0, label: "drive()" };
  const files = [
    {
      status: "Modified",
      stats: ["0", "2"],
      path: "robot.py",
      before: [{ name: "drive", signature: "drive()" }],
      symbols: [],
    },
    { status: "Unchanged" },
  ];
  assert.deepEqual(consumers(files, [[e], [e]], [[], []], 0), [[1, "drive()"]]);
});
