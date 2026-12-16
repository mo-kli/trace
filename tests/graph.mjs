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
