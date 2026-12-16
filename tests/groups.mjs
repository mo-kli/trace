import test from "node:test";
import assert from "node:assert/strict";
import { groupChanges, plan } from "../src/groups.ts";
test("paired implementations stay together and nested module files export as one gitlink", () => {
  const files = ["a.hpp", "a.cpp", "pkg/a.py", "pkg/b.py", "doc.md"].map(
    (path) => ({ path, stats: ["1", "1"] }),
  );
  const e = { from: 1, to: 0, label: "header" };
  const links = [[e], [e], [], [], []];
  const groups = groupChanges(files, links);
  assert.ok(groups.some((g) => g.includes(1) && g.includes(0)));
  const result = plan(
    { files, modules: { pkg: { base: "a", head: "b" } } },
    groups,
    links,
  );
  assert.deepEqual(result.layers.flatMap((l) => l.paths).sort(), [
    "a.cpp",
    "a.hpp",
    "doc.md",
    "pkg",
  ]);
});
test("many sibling callers of a shared provider form a bounded stack", () => {
  const files = Array.from({ length: 98 }, (_, i) => ({
    path: "pkg/" + i + ".py",
    stats: ["1", "1"],
  }));
  const links = files.map(() => []);
  for (let i = 1; i < files.length; i++) {
    const e = { from: i, to: 0, label: "drive()" };
    links[i].push(e);
    links[0].push(e);
  }
  const groups = groupChanges(files, links);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0], [0]);
  assert.equal(new Set(groups.flat()).size, 98);
});
import { readProposal } from "../src/groups.ts";
test("review questions overlap and leave unassigned work visible", () => {
  const review = {
    base: "b",
    head: "h",
    files: ["one", "two"].map((path) => ({ path, stats: ["1", "1"] })),
  };
  const data = {
    base: "b",
    head: "h",
    groups: [1, 4].map((line) => ({
      title: "check",
      check: "why",
      items: [{ path: "one", line }],
    })),
  };
  const read = () => readProposal(JSON.stringify(data), review);
  assert.deepEqual(
    read().map((g) => g.items[0].line),
    [1, 4, 0],
  );
  data.groups[0].items[0].path = "unknown";
  assert.throws(read);
  data.head = "wrong";
  assert.throws(read);
});
import { compactGroups } from "../src/groups.ts";
test("overview limits groups without dropping or reordering paths", () => {
  const groups = Array.from({ length: 401 }, (_, i) => [i]);
  for (const n of [1, 3, 200]) {
    const compact = compactGroups(groups, n);
    assert.ok(compact.length <= Math.min(8, n));
    assert.deepEqual(compact.flat(), groups.flat());
  }
});
