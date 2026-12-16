import test from "node:test";
import assert from "node:assert/strict";
import { features, units } from "../src/features.ts";
test("one config file feeds separate checks and a shared rate", () => {
  const config = units(
    0,
    { path: "settings.py", symbols: [], before: [] },
    "",
    "@@ -1,3 +1,3 @@\n-distance = 2\n-gain = 3\n-rate = 4\n+distance = 3\n+gain = 4\n+rate = 5",
  );
  const funcs = ["drive", "steer"].flatMap((name, i) => {
    const text = "return cfg." + ["distance", "gain"][i] + " * cfg.rate";
    return units(
      i + 1,
      {
        path: name + ".py",
        symbols: [{ kind: "Function", name, line: 1, end: 2 }],
        before: [],
      },
      "def " + name + "():\n" + text,
      "@@ -0,0 +1,2 @@\n+def " + name + "():\n+" + text,
    );
  });
  const rows = features([...config, ...funcs]);
  assert.deepEqual(
    rows.map((r) => r.support.map((s) => s.name)),
    [
      ["distance", "rate"],
      ["gain", "rate"],
    ],
  );
  assert.equal(rows[1].support[1].offset, 6);
  assert.equal(rows[0].support[1], rows[1].support[1]);
});
test("typed Python fields use field names rather than the shared type", () => {
  const data = units(
    0,
    { path: "settings.py", symbols: [], before: [] },
    "",
    "@@ -1,2 +1,2 @@\n-distance: float = 1\n-gain: float = 1\n+distance: float = 2\n+gain: float = 2",
  );
  assert.deepEqual(
    data.map((u) => u.name),
    ["distance", "gain"],
  );
});
test("context links remain distinct from patch matches and ambiguous names stay unlinked", () => {
  const [fn] = units(
    0,
    {
      path: "a.py",
      symbols: [{ name: "tick", kind: "Function", line: 1, end: 3 }],
      before: [],
    },
    "def tick():\n    gain = cfg.speed\n    return gain + 1",
    "@@ -2,1 +2,2 @@\n     gain = cfg.speed\n+    return gain + 1",
  );
  const [speed] = units(
    1,
    { path: "robot.msg", symbols: [], before: [] },
    "",
    "@@ -0,0 +1 @@\n+float32 speed",
  );
  assert.equal(fn.edited.has("speed"), false);
  assert.deepEqual(features([fn, speed])[0].support, [speed]);
  assert.equal(
    features([fn, speed, { ...speed, file: 2 }]).some((r) => r.support.length),
    false,
  );
});
function added(file, path, source, symbols = []) {
  const lines = source.split("\n");
  return units(
    file,
    { path, symbols, before: [] },
    source,
    "@@ -0,0 +1," +
      lines.length +
      " @@\n" +
      lines.map((l) => "+" + l).join("\n"),
  );
}
test("two classes can change identical method and field names independently", () => {
  const data = added(
    0,
    "robot.py",
    "class A:\n speed = 1\n def run(self):\n  return self.speed\nclass B:\n speed = 2\n def run(self):\n  return self.speed",
    ["A", "B"].flatMap((name, i) => [
      { kind: "Class", name, line: i * 4 + 1, end: i * 4 + 4 },
      { kind: "Function", name: "run", line: i * 4 + 3, end: i * 4 + 4 },
    ]),
  );
  const methods = features(data).filter((r) => r.anchor.name === "run");
  assert.equal(methods.length, 2);
  for (const r of methods)
    assert.deepEqual(
      r.support.map((u) => u.scope),
      [r.anchor.scope],
    );
});
test("module aliases disambiguate equal function names", () => {
  const defs = ["left", "right"].flatMap((name, i) =>
    added(i, name + ".py", "def move(): pass", [
      { name: "move", kind: "Function", line: 1, end: 1 },
    ]),
  );
  const caller = added(
    2,
    "use.py",
    "import right as r\ndef run(): return r.move()",
    [{ name: "run", kind: "Function", line: 2, end: 2 }],
  );
  const row = features([...defs, ...caller]).find(
    (r) => r.anchor.name === "run",
  );
  assert.deepEqual(
    row.support.map((u) => u.module),
    ["right"],
  );
});
test("C++ typed receivers disambiguate identical field names", () => {
  const data = added(
    0,
    "types.hpp",
    "int gain;\nint gain;",
    ["A", "B"].map((name, i) => ({
      name,
      kind: "Class",
      line: i + 1,
      end: i + 1,
    })),
  );
  const caller = added(
    1,
    "run.cpp",
    "int run(const B& cfg) {return cfg.gain;}",
    [
      {
        name: "run",
        kind: "Function",
        signature: "int run(const B& cfg)",
        line: 1,
        end: 1,
      },
    ],
  );
  assert.deepEqual(
    features([...data, ...caller])[0].support.map((u) => u.scope),
    ["B"],
  );
});
import { questionGraph } from "../src/questionGraph.ts";
test("MCP graph shares exact references, respects hidden tests and retains context lines", () => {
  const files = [
    {
      path: "a.py",
      symbols: [{ name: "tick", kind: "Function", line: 2, end: 6 }],
    },
    { path: "test.py", symbols: [] },
  ];
  const questions = [3, 4].map((line) => ({
    title: "Inspect",
    check: "Why?",
    items: [
      { id: 0, line },
      { id: 0, line: 5 },
      { id: 1, line: 0 },
    ],
  }));
  const [a, b] = questionGraph(questions, [], files, new Set([1]));
  assert.equal(a.support.length, 2);
  assert.equal(a.support[0].name, "tick");
  assert.notEqual(a.support[0], b.support[0]);
  assert.equal(a.support[1], b.support[1]);
  assert.equal(b.anchor.question, 1);
});
import { featureMap } from "../src/featureMap.ts";
test("feature map preserves chains and shared target identity", () => {
  const [a, b, c] = ["a", "b", "c"].map((name, i) => ({
    name,
    file: i,
    add: 1,
    del: 0,
  }));
  const map = featureMap(
    [
      { anchor: a, support: [b, c], edited: new Set([b]) },
      { anchor: b, support: [c], edited: new Set() },
    ],
    [{ path: "a" }, { path: "b" }, { path: "c" }],
  );
  assert.equal(map.units.length, 3);
  assert.deepEqual(
    map.links[1].map((e) => [e.from, e.to]),
    [
      [0, 1],
      [1, 2],
    ],
  );
});
