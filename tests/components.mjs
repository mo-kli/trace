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
