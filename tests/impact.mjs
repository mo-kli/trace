import { test } from "node:test";
import assert from "node:assert/strict";
import { impact } from "../src/impact.ts";

const radius = { name: "radius", signature: "float32" };
const id = { name: "id", signature: "uint8" };
const stamp = { name: "stamp", signature: "Time" };
const msg = {
  path: "interfaces/Obstacle.msg",
  status: "Modified",
  before: [radius, id, stamp],
  symbols: [{ ...id, signature: "uint16" }, stamp],
};
const node = {
  path: "monitor.py",
  status: "Unchanged",
  topics: [["subscription", "Obstacle", "/a", 2]],
  accesses: [
    ["radius", 6],
    ["radius", 6],
    ["stamp", 7],
    ["width", 8],
  ],
};

test("flags possible uses in unchanged subscribers and changed publishers once per field and line", () => {
  const pub = {
    path: "detector.cpp",
    status: "Modified",
    topics: [
      ["publisher", "Obstacle", "/a", 10],
      ["publisher", "Obstacle", "/b", 11],
    ],
    accesses: [
      ["id", 12],
      ["id", 13],
    ],
  };
  assert.deepEqual(impact([msg, node, pub], 0), [
    { file: 1, line: 6, field: "radius", reason: "Field removed" },
    { file: 2, line: 12, field: "id", reason: "uint8 → uint16" },
    { file: 2, line: 13, field: "id", reason: "uint8 → uint16" },
  ]);
});
test("excludes unrelated types, ambiguous message names and deleted consumers", () => {
  assert.deepEqual(
    impact(
      [
        msg,
        { ...node, status: "Deleted" },
        { ...node, topics: [["subscription", "Circle", "/a", 2]] },
      ],
      0,
    ),
    [],
  );
  assert.deepEqual(
    impact([msg, node, { ...msg, path: "other/Obstacle.msg" }], 0),
    [],
  );
  assert.deepEqual(impact([msg, node], 1), []);
});
test("deleted message uses base symbols while a new message has no removals", () => {
  assert.equal(
    impact(
      [{ ...msg, status: "Deleted", symbols: [radius], before: [] }, node],
      0,
    ).length,
    1,
  );
  assert.deepEqual(impact([{ ...msg, status: "Added" }, node], 0), []);
});
