import { test } from "node:test";
import assert from "node:assert/strict";
import { related } from "../src/related.ts";
function pairs(...files) {
  return related(files.map((f) => (typeof f === "string" ? { path: f } : f)));
}
test("C++ prefers sibling include to ambiguous suffix and ignores unknown targets", () => {
  assert.deepEqual(
    pairs(
      {
        path: "src/wheel.cpp",
        imports: ['"wheel.hpp"', "<amb.h>", "<pkg/motor.h>"],
      },
      "src/wheel.hpp",
      "other/wheel.hpp",
      "inc/pkg/motor.h",
      "x/amb.h",
      "y/amb.h",
    ),
    [
      { from: 0, to: 1, label: "header" },
      { from: 0, to: 3, label: "includes" },
    ],
  );
});
test("paired source and header fallback requires a matching path", () => {
  assert.deepEqual(
    pairs(
      "nav/src/a.cpp",
      "nav/include/a.h",
      "misc/a.cpp",
      "misc/a.h",
      "misc/a.hpp",
      "nav2/a.cpp",
    ),
    [{ from: 0, to: 1, label: "header name" }],
  );
});
test("Python relative and test imports, companion stubs", () => {
  assert.deepEqual(
    pairs(
      "src/robot/model.py",
      "src/robot/model.pyi",
      { path: "src/robot/main.py", imports: [".model"] },
      { path: "tests/test_robot.py", imports: ["robot.model", "os"] },
    ),
    [
      { from: 1, to: 0, label: "type stub" },
      { from: 2, to: 0, label: "imports" },
      { from: 3, to: 0, label: "test import" },
    ],
  );
});
test("test pairing rejects ambiguous package roots and deleted files", () => {
  assert.deepEqual(
    pairs(
      { path: "tests/test_speed.py", imports: ["pkg.speed"] },
      "x/pkg/speed.py",
      "y/pkg/speed.py",
      { path: "speed.py", status: "Deleted" },
    ),
    [],
  );
  assert.deepEqual(pairs("pkg/tests/test_commands.py", "pkg/commands.py"), [
    { from: 0, to: 1, label: "test name" },
  ]);
});
