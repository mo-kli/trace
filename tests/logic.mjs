import test from "node:test";
import assert from "node:assert/strict";
import { logicEdits, matchesEdit, dependents, edgeTint } from "../src/logic.ts";
const site = (text, line = 5, inputs = [], kind = "Decision") => ({
  line,
  text,
  inputs,
  kind,
});
const file = (prior, current, path = "plan.py") => {
  const sym = {
    name: "run",
    kind: "Function",
    line: 2,
    signature: "def run():",
  };
  return {
    path,
    status: "Modified",
    stats: ["1", "1"],
    before: [{ ...sym, bodyId: "a", logic: prior }],
    symbols: [{ ...sym, bodyId: "b", logic: current }],
  };
};
test("a new guard does not mislabel subsequent unchanged decisions", () => {
  const f = file(
    [site("x"), site("y")],
    [site("new"), site("x", 6), site("y", 7)],
  );
  const edits = logicEdits(f, 0);
  assert.equal(edits.length, 1);
  assert.equal(edits[0].prior, undefined);
  assert.equal(edits[0].current.text, "new");
});
test("compares changed producers even with identical output expressions", () => {
  const f = file(
    [site("a+b", 5, ["cost", "risk"], "Combine")],
    [site("a+b", 6, ["cost", "speed"], "Combine")],
  );
  const [e] = logicEdits(f, 0);
  assert.equal(e.kind, "Combine");
  assert.equal(e.prior.inputs[1], "risk");
  assert.equal(e.current.line, 6);
});

test("removed guards and combined decisions remain discoverable", () => {
  const [e] = logicEdits(file([site("a>b", 5, ["cost", "risk"])], []), 0);
  assert.equal(e.current, undefined);
  assert.ok(matchesEdit(e, "Decision") && matchesEdit(e, "Combine"));
  assert.ok(!matchesEdit(e, "Output"));
});
test("message field changes appear as interfaces", () => {
  const f = file([], []);
  f.symbols[0].kind = f.before[0].kind = "Field";
  f.symbols[0].signature = "float64";
  assert.equal(logicEdits(f, 0)[0].kind, "Signature");
});
test("impact follows callers and result consumers, terminating at cycles", () => {
  const edges = [
    { a: 1, b: 2, label: "compute()" },
    { a: 1, b: 3, label: "+ result" },
    { a: 3, b: 1, label: "− result" },
    { a: 2, b: 4, label: "other()" },
  ];
  assert.deepEqual([...dependents(2, edges)], [1, 3]);
  assert.equal(edgeTint("unchanged, + result, − old()"), "#d4adff");
});
import { diffLinks } from "../src/architecture.ts";
test("comparison keeps removed links and respects hidden endpoints", () => {
  const edge = (label) => ({ from: 0, to: 1, label });
  const list = (label) => [[edge(label)], [edge(label)]];
  const graph = diffLinks(list("old"), list("new"), new Set());
  assert.deepEqual(
    graph[0].map((e) => e.label),
    ["+ new", "− old"],
  );
  assert.deepEqual(diffLinks(list("old"), list("new"), new Set([1])), [[], []]);
});
