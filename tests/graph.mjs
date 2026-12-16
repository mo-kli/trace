import { test } from "node:test";
import assert from "node:assert/strict";
import { neighborhood, connections } from "../src/graph.ts";

function graph(size, pairs, changed) {
  const files = Array.from({ length: size }, (_, i) => ({
    stats: changed.includes(i) ? ["1", "1"] : null,
  }));
  const edges = Array.from(files, () => []);
  for (const [from, to, label] of pairs) {
    const edge = { from, to, label };
    edges[from].push(edge);
    edges[to].push(edge);
  }
  return [files, edges];
}
test("keeps a shortest bridge, drops unchanged branches and redundant cycle paths", () => {
  const g = graph(
    7,
    [
      [0, 1],
      [1, 2],
      [2, 3],
      [2, 4],
      [4, 5],
      [5, 0],
      [1, 6],
    ],
    [0, 3],
  );
  assert.deepEqual([...neighborhood(...g, 0, 4, false)], [0, 1, 2, 3]);
  assert.deepEqual([...neighborhood(...g, 0, 2, false)], [0]);
  assert.equal(neighborhood(...g, 0, 4, true).size, 7);
  assert.deepEqual([...neighborhood(...g, 6, 1, false)], [6]);
});
test("keeps complete paths within the budget even on high fan-out", () => {
  const g = graph(
    102,
    [
      ...Array.from({ length: 99 }, (_, i) => [0, i + 1]),
      [99, 100],
      [100, 101],
    ],
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 101],
  );
  const visible = neighborhood(...g, 0, 4, false);
  assert.equal(visible.size, 11);
  assert(!visible.has(99));
  assert.equal(neighborhood(...g, 0, 4, true).size, 12);
});
test("bundles parallel connections and preserves reverse direction", () => {
  const [, links] = graph(
    3,
    [
      [0, 1, "pose"],
      [0, 1, "scan"],
      [1, 0, "status"],
      [1, 2, "other"],
    ],
    [],
  );
  assert.deepEqual(connections(new Set([0, 1]), links), [
    { from: 0, to: 1, labels: ["pose", "scan"] },
    { from: 1, to: 0, labels: ["status"] },
  ]);
});
import { clusters, changedLines } from "../src/graph.ts";
test("overview includes disconnected clusters and unlinked changes without joining through unchanged code", () => {
  const [, links] = graph(
    6,
    [
      [1, 0],
      [1, 2],
      [2, 3],
      [3, 4],
    ],
    [0, 1, 3, 4, 5],
  );
  assert.deepEqual(clusters([0, 1, 3, 4, 5], links), {
    groups: [
      [0, 1],
      [3, 4],
    ],
    isolated: [5],
  });
});
test("inline edits preserve diff offsets across hunks", () => {
  const rows = changedLines(
    "--- a\n+++ b\n@@ -1 +1 @@\n-foo\n+bar\n@@ -20 +20 @@\n-baz\n+qux",
  );
  assert.deepEqual(
    rows.map((r) => [r.line, r.offset]),
    [
      [1, 1],
      [1, 2],
      [20, 4],
      [20, 5],
    ],
  );
});

import { clusterLayout } from "../src/graph.ts";
test("400 files, adjacent hubs and repeated labels retain one membership per file", () => {
  const ids = Array.from({ length: 400 }, (_, i) => i);
  const edges = ids.map((i) => [i, i % 50 ? i - (i % 50) : (i + 50) % 400]);
  const [, links] = graph(400, [...edges, [1, 0, "extra"]], ids);
  const map = clusterLayout(ids, links);
  assert.equal(map.points.size, 400);
  assert.equal(map.blocks.length, 8);
  assert.equal(map.blocks.flatMap((b) => b.files).length, 400);
  assert.equal(new Set(map.blocks.flatMap((b) => b.files)).size, 400);
  assert.equal(map.bridges.length, 8);
  for (const b of map.blocks) {
    assert.equal(b.files.length, 50);
    assert.equal(b.hub % 50, 0);
    assert.equal(b.degree, 51);
  }
});
test("cluster map covers long paths without imposing the focus budget", () => {
  const ids = Array.from({ length: 400 }, (_, i) => i);
  const [, links] = graph(
    400,
    ids.slice(1).map((i) => [i - 1, i]),
    ids,
  );
  const layout = clusterLayout(ids, links);
  assert.equal(layout.owner.size, 400);
  assert(layout.blocks.some((b) => b.hub > 300));
  assert.equal(
    new Set([...layout.points.values()].map((p) => p.x + "," + p.y)).size,
    400,
  );
});
test("a star has one hub and includes every leaf, irrespective of edge direction", () => {
  const ids = Array.from({ length: 400 }, (_, i) => i);
  const [, links] = graph(
    400,
    ids.slice(1).map((i) => (i % 2 ? [0, i] : [i, 0])),
    ids,
  );
  const map = clusterLayout(ids, links);
  assert.equal(map.blocks.length, 1);
  assert.equal(map.blocks[0].degree, 399);
  assert.equal(map.blocks[0].files.length, 400);
});
test("an imported enum remains reachable without eclipsing a changed decision", () => {
  const ids = Array.from({ length: 80 }, (_, i) => i);
  const [files, links] = graph(
    80,
    [
      ...ids.slice(1).map((i) => [i, 0, "imports"]),
      [1, 2, "plan()"],
      [1, 3, "check()"],
    ],
    ids,
  );
  files.forEach((f, i) =>
    Object.assign(f, {
      path: i ? "component" + i + ".py" : "enums.py",
      symbols: i
        ? [{ kind: "Function" }]
        : [{ kind: "Class", signature: "class Mode(IntEnum):" }],
      topics: [],
      calls: [],
      signals:
        i === 1
          ? ["Decision logic"]
          : i === 0
            ? ["State, calls or outputs"]
            : [],
    }),
  );
  const layout = clusterLayout(ids, links, files);
  assert.equal(layout.ordered[0], 1);
  assert.equal(
    layout.blocks.some((b) => b.hub === 0),
    false,
  );
  assert.equal(layout.owner.size, 80);
});

import { flowChanges } from "../src/graph.ts";
test("flow pairs replacements and anchors deletion gaps without duplicating lines", () => {
  const steps = [1, 2, 3, 3].map((line) => ({ line, end: line }));
  const counts = flowChanges(
    "@@ -1,3 +1,3 @@\n fn\n-old\n+new\n keep",
    false,
    steps,
    new Set([0, 1, 2, 3]),
    3,
  );
  assert.deepEqual(counts[1], { added: 1, removed: 1, gap: 0 });
  const gaps = flowChanges(
    "@@ -1,4 +1,3 @@\n fn\n keep\n-removed\n return",
    false,
    steps,
    new Set([0, 1, 2, 3]),
    3,
  );
  assert.equal(gaps[2].gap, 1);
  assert.equal(gaps[3].gap, 0);
  const deleted = flowChanges(
    "@@ -1,3 +0,0 @@\n-fn\n-keep\n-return",
    true,
    steps,
    new Set([0, 1, 2, 3]),
    3,
  );
  assert.deepEqual(
    deleted.map((c) => c.removed),
    [1, 1, 1, 0],
  );
});

import { projection } from "../src/graph.ts";
test("zoom partitions preserve every file and directed cross-group links", () => {
  const ids = Array.from({ length: 160 }, (_, i) => i);
  const [, links] = graph(
    160,
    ids.slice(1).flatMap((i) => [
      [i, Math.floor((i - 1) / 3)],
      [0, i],
    ]),
    ids,
  );
  const layout = clusterLayout(ids, links);
  const routes = connections(new Set(ids), links);
  let nodes = layout.blocks;
  for (;;) {
    const { owners, edges } = projection(nodes, routes);
    assert.equal(owners.size, ids.length);
    assert.equal(
      nodes.reduce((n, b) => n + b.files.length, 0),
      ids.length,
    );
    assert.equal(
      edges.reduce((n, e) => n + e.count, 0),
      routes.filter((e) => owners.get(e.from) !== owners.get(e.to)).length,
    );
    for (const a of nodes)
      for (const b of nodes)
        if (a !== b)
          assert(
            Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
              Math.abs(a.y - b.y) >= (a.height + b.height) / 2,
          );
    if (nodes.every((n) => n.files.length === 1)) break;
    nodes = nodes.flatMap((n) => (n.children.length ? n.children : [n]));
  }
});

import { functionEdits } from "../src/graph.ts";
test("flow overview attributes nested and deleted lines once on their own side", () => {
  const fn = (name, line, end) => ({
    name,
    line,
    end,
    signature: name + "()",
    kind: "Function",
  });
  const file = {
    status: "Modified",
    before: [fn("outer", 1, 5), fn("inner", 2, 3), fn("gone", 6, 7)],
    symbols: [fn("outer", 1, 4), fn("inner", 2, 3)],
  };
  const entries = functionEdits(
    file,
    "@@ -1,7 +1,4 @@\n outer\n inner\n-old\n+new\n-log\n return\n-gone\n-return",
  );
  assert.deepEqual(
    entries.map((e) => [e.symbol.name, e.added, e.removed, e.k]),
    [
      ["inner", 1, 1, 1],
      ["gone", 0, 2, -1],
      ["outer", 0, 1, 0],
    ],
  );
  assert.equal(entries[0].sample, "+ new");
});
test("flow overview matches C++ overloads by signature before name", () => {
  const fn = (arg, line) => ({
    name: "run",
    line,
    end: line,
    signature: "void run(" + arg + ")",
    kind: "Function",
  });
  const entries = functionEdits(
    {
      status: "Modified",
      before: [fn("int", 1), fn("float", 2)],
      symbols: [fn("float", 1)],
    },
    "@@ -1,2 +1 @@\n-void run(int){}\n void run(float){}",
  );
  assert.equal(entries[0].k, -1);
  assert.equal(entries[1].volume, 0);
});
import { sourceMarks } from "../src/graph.ts";
test("source maps replacements, additions and removal gaps to actual diff rows", () => {
  const marks = sourceMarks(
    "@@ -1,4 +1,4 @@\n-a\n+b\n+c\n same\n-old\n end\n@@ -12,2 +12 @@\n last\n-gone",
    false,
    12,
  );
  assert.deepEqual(
    [...marks].map(([n, m]) => [n, m.sign, m.offset]),
    [
      [1, "~", 1],
      [2, "+", 3],
      [4, "−1", 5],
      [12, "−1", 9],
    ],
  );
  assert.equal(sourceMarks("@@ -1 +0,0 @@\n-x", true, 1).get(1).sign, "−");
});
test("separate deletion markers before and after the last surviving line", () => {
  const marks = sourceMarks("@@ -1,3 +1 @@\n-before\n kept\n-after", false, 2);
  assert.deepEqual(
    [...marks.values()].map((m) => m.offset),
    [1, 3],
  );
});
import { flowSource } from "../src/graph.ts";
test("Flow source keeps context, base deletions and head line anchors across hunks", () => {
  const rows = flowSource(
    "first\nnew\nmore\nkeep\nlast",
    "@@ -2 +2,2 @@\n-old\n+new\n+more\n@@ -4 +4,0 @@\n-drop",
  );
  assert.deepEqual(
    rows.map((r) => [r.text, r.n, r.old, r.offset]),
    [
      ["first", 1, 0, undefined],
      ["old", 0, 2, 1],
      ["new", 2, 0, 2],
      ["more", 3, 0, 3],
      ["keep", 4, 0, undefined],
      ["drop", 0, 4, 5],
      ["last", 5, 0, undefined],
    ],
  );
});

test("isolated edits and disconnected pairs survive feature layout", () => {
  const ids = Array.from({ length: 1000 }, (_, i) => i);
  for (const pairs of [
    [],
    [
      [0, 1, "call"],
      [1, 2, "call"],
      [3, 4, "call"],
    ],
    Array.from({ length: 500 }, (_, i) => [2 * i, 2 * i + 1, "call"]),
  ]) {
    const [, links] = graph(ids.length, pairs, []);
    const layout = clusterLayout(ids, links);
    assert.ok(Number.isFinite(layout.width + layout.height));
    assert.equal(layout.points.size, ids.length);
    assert.equal(layout.owner.size, ids.length);
    assert.equal(
      new Set([...layout.points.values()].map((p) => p.x + "," + p.y)).size,
      ids.length,
    );
    assert.equal(connections(new Set(ids), links).length, pairs.length);
  }
});
