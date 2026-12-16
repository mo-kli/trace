import { test } from "node:test";
import assert from "node:assert/strict";
import { priority, hint } from "../src/priority.ts";
test("message changes count unchanged subscribers and publishers once", () => {
  const files = [
    { path: "Pose.msg" },
    { path: "consumer.py", stats: null },
    { path: "producer.cpp", stats: [1, 1] },
  ];
  const links = [
    [
      { from: 0, to: 1 },
      { from: 0, to: 1 },
      { from: 2, to: 0 },
    ],
  ];
  assert.deepEqual(priority(files, links, 0).reasons, [
    "ROS message",
    "2 linked, 1 unchanged",
  ]);
});
test("unclassified edits stay above matching syntax trees", () => {
  const files = [
    { path: "a.py", signals: ["Same syntax tree"] },
    { path: "b.py", status: "Modified" },
    { path: "c.cpp", signals: ["Decision logic"] },
  ];
  assert.deepEqual(
    files.map((_, i) => priority(files, [[], [], []], i).rank),
    [0, 1, 3],
  );
  assert.equal(hint("check.cpp", ["if (x >= 0) {"]), "Logic?");
});
