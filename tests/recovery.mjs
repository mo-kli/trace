import test from "node:test";
import assert from "node:assert/strict";
import { recover } from "../src/recovery.ts";
const fn = (name, bodyId = "a") => ({
  name,
  kind: "Function",
  line: 2,
  signature: name + "()",
  bodyId,
});
const file = (name, calls = []) => ({
  path: name + ".py",
  status: "Unchanged",
  symbols: [fn(name)],
  calls,
});
function analyze(files, imports = [], hidden = new Set()) {
  const links = files.map(() => []);
  for (const [from, to] of imports)
    links[from].push({ from, to, label: "imports" });
  return recover({ files, links, before: links, hidden });
}
test("a changed coordinator redirects a nested result and retains context", () => {
  const main = file("run", [
    ["save", 0, 3],
    ["plan", 0, 3, "plan", "save"],
  ]);
  Object.assign(main, {
    status: "Modified",
    before: [fn("run", "old")],
    prior: { calls: [["plan", 0, 3]] },
  });
  const files = [main, file("save"), file("plan"), file("config")];
  const result = analyze(files, [
    [0, 1],
    [0, 2],
    [0, 3],
  ]);
  assert.equal(result.edges.length, 3);
  assert.equal(
    result.edges.find((e) => e.kind === "passes result").delta,
    "Added",
  );
  assert.equal(result.nodes[0].role, "Orchestrator");
  assert.equal(result.nodes[0].members[0].delta, "Body");
  assert.equal(
    analyze(
      files,
      [
        [0, 1],
        [0, 2],
      ],
      new Set([1]),
    ).edges.length,
    1,
  );
});
test("class members aggregate and unresolved receivers do not create links", () => {
  const f = file("robot", [
    ["move", 1, 5, "other.move"],
    ["go", 1, 6],
    ["log", 1, 7, "self.log"],
  ]);
  f.symbols = [
    { name: "Robot", kind: "Class", line: 1, end: 8, signature: "class Robot" },
    fn("start"),
    fn("log"),
    { ...fn("go"), line: 9 },
  ];
  const result = analyze([f, file("move")], [[0, 1]]);
  assert.equal(result.nodes[0].members.length, 3);
  assert.deepEqual(
    result.edges.map((e) => e.target),
    ["go"],
  );
});
test("ambiguous imports are omitted and removed calls preserve base source", () => {
  const f = file("start");
  Object.assign(f, {
    status: "Modified",
    before: f.symbols,
    prior: { calls: [["go", 0, 7]] },
  });
  const files = [f, file("go"), file("go")];
  assert.equal(
    analyze(files, [
      [0, 1],
      [0, 2],
    ]).edges.length,
    0,
  );
  const [edge] = analyze(files, [[0, 1]]).edges;
  assert.equal(edge.delta, "Removed");
  assert.equal(edge.baseLine, 7);
});
test("composition resolves calls through an assigned receiver", () => {
  const cls = (name) => ({
    kind: "Class",
    name,
    line: 1,
    end: 10,
    signature: name,
  });
  const f = file("robot", [["plan", 1, 5, "self.planner.plan"]]);
  f.symbols = [
    { ...cls("Robot"), bindings: [["planner", "Planner"]] },
    fn("run"),
  ];
  const g = file("planner");
  g.symbols = [cls("Planner"), fn("plan")];
  assert.equal(analyze([f, g], [[0, 1]]).edges[0].target, "plan");
});
test("small imported leaf helpers yield to decisions and library boundaries", () => {
  const a = file("first", [["rounding", 0, 3]]),
    b = file("second", [["rounding", 0, 4]]);
  const helper = file("rounding");
  const graph = () =>
    analyze(
      [a, b, helper],
      [
        [0, 2],
        [1, 2],
      ],
    ).nodes[2];
  assert.equal(graph().role, "Shared helper");
  helper.calls = [["dot", 0, 3, "np.dot"]];
  assert.equal(graph().role, "Function");
  helper.aliases = [["np", "numpy"]];
  assert.equal(graph().role, "Library call");
  assert.equal(graph().libraries.get("numpy.dot"), 3);
  helper.symbols[0].decisions = 1;
  assert.equal(graph().role, "Decision");
});
test("a package inside the indexed checkout is not a library even with unresolved calls", () => {
  const a = file("run", [["read", 0, 3, "sdk.read"]]);
  a.aliases = [["sdk", "sdk"]];
  assert.equal(
    analyze([a, file("module/sdk/reader")]).nodes[0].libraries.size,
    0,
  );
});
import { behavioralGraph } from "../src/behaviorGraph.ts";
test("changed leaf with imported aliases reports both library calls", () => {
  const f = file("measure", [["mean", 0, 3, "np.mean"]]);
  f.status = "Modified";
  f.before = [fn("measure", "old")];
  f.aliases = [["np", "numpy"]];
  f.prior = { aliases: f.aliases, calls: [["median", 0, 3, "np.median"]] };
  const [n] = analyze([f]).nodes;
  assert.deepEqual(n.addedLibraries, ["numpy.mean"]);
  assert.deepEqual(n.removedLibraries, ["numpy.median"]);
});
test("one file can expand to several behaviors without multiplying its line count", () => {
  const f = file("run", [["check", 0, 4]]);
  f.status = "Added";
  f.symbols.push(fn("check"));
  const m = behavioralGraph(analyze([f]), [f], false, false);
  assert.deepEqual(m.byFile.get(0), [0, 1]);
  assert.equal(m.evidence.get("0-1")[0].line, 4);
  assert.ok(m.projected.every((n) => n.stats === null));
});
test("only unchanged helpers with stable edges may be folded", () => {
  const a = file("a", [["small", 0, 3]]),
    b = file("b", [["small", 0, 3]]);
  a.status = "Modified";
  a.before = [fn("a", "old")];
  a.prior = { calls: a.calls };
  const files = [a, b, file("small"), file("unrelated")];
  const graph = (all = false, helpers = false) =>
    behavioralGraph(
      analyze(files, [
        [0, 2],
        [1, 2],
      ]),
      files,
      all,
      helpers,
    );
  assert.deepEqual(
    graph().nodes.map((n) => n.name),
    ["a"],
  );
  assert.equal(graph(false, true).nodes.length, 2);
  assert.equal(graph(true, true).nodes.length, 4);
  a.prior.calls = [];
  assert.deepEqual(
    graph().nodes.map((n) => n.name),
    ["a", "b", "small"],
  );
});
