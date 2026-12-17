import test from "node:test";
import assert from "node:assert/strict";
import { evidence, project, declarations } from "../src/components.ts";
const file = (path) => ({ path, stats: ["2", "1"], symbols: [], before: [] });
test("retains unchanged neighbors and counts directed changes once", () => {
  const files = ["app/a.py", "app/b.py", "lib/c.py", "hidden/d.py"].map(file);
  files[2].stats = null;
  const edge = (label, to = 2) => ({ from: 0, to, label });
  const adj = (list) => [list, [], list, []];
  const { ids, rows } = evidence(
    files,
    adj([edge("a"), edge("b")]),
    adj([edge("a"), edge("c"), edge("x", 1), edge("ignored", 3)]),
    new Set([3]),
  );
  assert.deepEqual(ids, [0, 1, 2]);
  const { areas, pairs } = project(files, ids, rows);
  assert.equal(areas[0].plus, 4);
  assert.equal(areas[1].changed.length, 0);
  const p = pairs.get("0-1");
  assert.deepEqual([p.added, p.removed, p.items.length], [1, 1, 3]);
  assert.equal(pairs.get("0-0").added, 1);
});
test("large flat directories drill down without losing or repeating files", () => {
  const files = Array.from({ length: 1001 }, (_, i) =>
    file("pkg/" + i + ".py"),
  );
  function leaves(ids) {
    const { areas } = project(files, ids, []);
    assert.ok(areas.length > 1 && areas.length <= 16);
    return areas.flatMap((a) => (a.ids.length === 1 ? a.ids : leaves(a.ids)));
  }
  const ids = files.map((_, i) => i);
  assert.deepEqual(
    leaves(ids).sort((a, b) => a - b),
    ids,
  );
});
test("declarations compare signatures independently of line shifts", () => {
  const f = file("lib/api.hpp");
  const sym = {
    kind: "Function",
    name: "save",
    signature: "void save()",
    line: 2,
  };
  f.before = [sym];
  f.symbols = [{ ...sym, line: 4 }];
  assert.equal(declarations(f).length, 0);
  f.symbols[0].signature = "bool save()";
  assert.deepEqual(declarations(f), [{ prior: sym, current: f.symbols[0] }]);
  f.status = "Deleted";
  assert.equal(declarations(f)[0].current, undefined);
});
import { tiles } from "../src/components.ts";
test("treemap partitions the canvas and keeps binary and context files visible", () => {
  const areas = Array.from({ length: 16 }, (_, i) => ({
    plus: i * i,
    minus: 0,
  }));
  const boxes = tiles(areas);
  const sizes = boxes.map((b) => parseFloat(b.width) * parseFloat(b.height));
  assert.ok(sizes.every((n) => n > 0));
  assert.ok(Math.abs(sizes.reduce((a, b) => a + b) - 10000) < 1e-6);
  assert.ok(sizes[15] > sizes[0]);
  assert.deepEqual(tiles([]), []);
});
import { membersOf, propagation } from "../src/components.ts";
test("impact handles cycles, hidden transit nodes and direction", () => {
  const g = [[], [], []];
  for (const [from, to] of [
    [0, 1],
    [1, 2],
    [2, 0],
  ]) {
    const edge = { from, to, label: "calls" };
    g[from].push(edge);
    g[to].push(edge);
  }
  assert.deepEqual(
    propagation(g, 0, new Set(), false, 4).map((p) => p.id),
    [2, 1],
  );
  assert.equal(propagation(g, 0, new Set([1]), true, 3).length, 0);
  assert.equal(propagation(g, 0, new Set(), true, 1).length, 1);
});
test("identically named methods stay in their own classes", () => {
  const f = file("lib/a.py");
  f.symbols = ["A", "B"].flatMap((name, i) => [
    {
      kind: "Class",
      name,
      line: i * 3 + 1,
      end: i * 3 + 3,
      signature: "class " + name,
    },
    { kind: "Function", name: "save", line: i * 3 + 2, signature: "save()" },
  ]);
  f.before = f.symbols.slice(0, 2);
  assert.deepEqual(
    membersOf(f)
      .filter((m) => m.changed)
      .map((m) => m.scope),
    ["B", "B"],
  );
});
import { sliceScope } from "../src/components.ts";
test("slices count edited neighbors once across revisions and prefer call evidence", () => {
  const files = ["app", "lib", "api", "other"].map(file);
  const graph = [
    [
      { from: 0, to: 1, label: "imports" },
      { from: 2, to: 0, label: "pay()" },
      { from: 3, to: 0, label: "save()" },
    ],
  ];
  assert.deepEqual(sliceScope(files, graph, graph, new Set([3]), 0), [0, 2, 1]);
});
