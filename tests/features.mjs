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
