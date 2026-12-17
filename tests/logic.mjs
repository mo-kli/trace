import test from "node:test";
import assert from "node:assert/strict";
import { logicEdits, rankLogic } from "../src/logic.ts";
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
  const edits = logicEdits(f, 0, 0);
  assert.equal(edits.length, 1);
  assert.equal(edits[0].prior, undefined);
  assert.equal(edits[0].current.text, "new");
});
test("compares changed producers even with identical output expressions", () => {
  const f = file(
    [site("a+b", 5, ["cost", "risk"], "Combine")],
    [site("a+b", 6, ["cost", "speed"], "Combine")],
  );
  const [e] = logicEdits(f, 0, 0);
  assert.equal(e.kind, "Combine");
  assert.equal(e.prior.inputs[1], "risk");
  assert.equal(e.current.line, 6);
});
test("ranks production decisions ahead of tests, preserves removals", () => {
  const f = file([site("old")], []);
  const files = [{ ...f, path: "tests/test_x.py" }, f];
  const { ranked } = rankLogic(files, [0, 1], [[], []]);
  assert.equal(ranked[0].file, 1);
  assert.equal(ranked[0].current, undefined);
});
