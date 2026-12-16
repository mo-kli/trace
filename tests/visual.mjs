import { test } from "node:test";
import assert from "node:assert/strict";
import { weight, summarize, family } from "../src/visual.ts";
test("arrows vary at small counts and remain bounded for large groups", () => {
  assert.ok(weight(1) < weight(2) && weight(2) < weight(10));
  assert.equal(weight(10_000), 7);
});
test("file mix counts each file once and binary edits do not distort the line meter", () => {
  const files = [
    "pose.msg",
    "controller.py",
    "driver.hpp",
    "test_plan.py",
    "image.png",
    "planner.cpp",
    "cost.yaml",
  ].map((path) => ({ path, topics: [], stats: ["2", "1"] }));
  files[1].topics = [["publish", "pose", "Pose", 1]];
  files[4].stats = ["-", "-"];
  assert.deepEqual(files.map(family), [
    "ROS interface",
    "ROS node",
    "Header",
    "Test",
    "Other",
    "C++",
    "Config",
  ]);
  const summary = summarize(
    files,
    files.map((_, i) => i),
  );
  assert.deepEqual([summary.add, summary.del, summary.binary], [12, 6, 1]);
  assert.equal(summary.mix.length, 6);
  assert.ok(summary.volume > summarize(files, [0]).volume);
});
test("test and ROS roles overlap without inflating the file distribution", () => {
  const files = ["test_driver.py", "tests/check.cpp", "driver.py"].map(
    (path, i) => ({ path, topics: i ? [] : [["publish", "pose", "Pose", 1]] }),
  );
  const result = summarize(files, [0, 1, 2]);
  assert.deepEqual(result.mix, [
    ["Python", 2],
    ["C++", 1],
  ]);
  assert.deepEqual(result.roles, [
    ["Test", 2],
    ["ROS node", 1],
  ]);
});
import { testPath } from "../src/visual.ts";
test("test filter matches directory and filename conventions without matching similar names", () => {
  for (const path of [
    "modules/navigation/tests/cases.yaml",
    "test/demo.cpp",
    "test_route.py",
    "driver_test.cc",
    "cost_tests.cpp",
    "conftest.py",
    "src/model.test.ts",
  ])
    assert.ok(testPath.test(path), path);
  for (const path of [
    "contest.py",
    "src/latest.cpp",
    "testing_tools/driver.py",
    "planner.py",
  ])
    assert.ok(!testPath.test(path), path);
});
