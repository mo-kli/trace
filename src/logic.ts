import type { Sym, FileInfo } from "./model";
type Fact = NonNullable<Sym["logic"]>[number];
export type Edit = {
  file: number;
  name: string;
  kind: Fact["kind"] | "Signature" | "Body";
  prior?: Fact;
  current?: Fact;
  oldStart?: number;
  start?: number;
};
function methods(symbols: Sym[]) {
  const table = new Map<string, { name: string; s: Sym }>(),
    counts = new Map<string, number>(),
    stack: Sym[] = [];
  for (const s of symbols) {
    while (stack.length && (stack.at(-1)!.end ?? 0) < s.line) stack.pop();

    const name = [...stack.map((c) => c.name), s.name].join(".");
    const ordinal = counts.get(name) ?? 0;
    counts.set(name, ordinal + 1);
    table.set(s.kind + ":" + name + "#" + ordinal, { s, name });
    if (s.kind === "Class") stack.push(s);
  }
  return table;
}
export function logicEdits(f: FileInfo, file: number) {
  if (!f.stats) return [];
  const old = methods(f.status === "Deleted" ? f.symbols : f.before);
  const next = methods(f.status === "Deleted" ? [] : f.symbols);
  const edits: Edit[] = [];
  for (const key of new Set([...old.keys(), ...next.keys()])) {
    const a = old.get(key)?.s,
      b = next.get(key)?.s;
    if (a && b && a.bodyId === b.bodyId && a.signature === b.signature)
      continue;
    const name = (next.get(key) ?? old.get(key))!.name;
    function add(kind: Edit["kind"], prior?: Fact, current?: Fact) {
      edits.push({
        name,
        file,
        prior,
        current,
        kind,
        oldStart: a?.line,
        start: b?.line,
      });
    }
    const start = edits.length;
    const signature = (s?: Sym): Fact | undefined =>
      s && {
        line: s.line,
        text: s.kind === "Field" ? s.signature + " " + s.name : s.signature,
        inputs: [],
        kind: "Output",
      };
    if (a?.signature !== b?.signature)
      add("Signature", signature(a), signature(b));
    // Cancel equal sites first so a new guard doesn't shift subsequent comparisons.
    const prior = [...(a?.logic ?? [])],
      current = [...(b?.logic ?? [])];
    const used = new Set<number>(),
      added: Fact[] = [];
    for (const c of current) {
      const i = prior.findIndex(
        (p, i) =>
          !used.has(i) &&
          p.kind === c.kind &&
          p.text === c.text &&
          p.inputs.join("\0") === c.inputs.join("\0"),
      );
      if (i < 0) added.push(c);
      else used.add(i);
    }
    for (const c of added) {
      const i = prior.findIndex((p, i) => !used.has(i) && p.kind === c.kind);
      if (i >= 0) used.add(i);
      add(c.kind, prior[i], c);
    }
    prior.forEach((p, i) => {
      if (!used.has(i)) add(p.kind, p);
    });
    if (
      start === edits.length &&
      a &&
      b &&
      a.kind === "Function" &&
      a.bodyId !== b.bodyId &&
      !f.signals?.includes("Same syntax tree")
    )
      add("Body", undefined, signature(b));
  }
  return edits;
}

export function matchesEdit(e: Edit, kind: string) {
  return (
    !kind ||
    e.kind === kind ||
    (kind === "Combine" &&
      Math.max(e.prior?.inputs.length ?? 0, e.current?.inputs.length ?? 0) > 1)
  );
}
export function dependents<T>(
  root: T | undefined,
  edges: { a: T; b: T; label: string }[],
) {
  const seen = new Set<T>();
  if (root === undefined) return seen;
  const next = new Map<T, Set<T>>();
  for (const { a, b, label } of edges) {
    const labels = label.split(", ");
    const connect = (from: T, to: T) => {
      if (!next.has(from)) next.set(from, new Set());
      next.get(from)!.add(to);
    };
    // A caller depends on the callee. Result transfers point in the opposite direction.
    if (labels.some((l) => l.replace(/^[+−] /, "") === "result")) connect(a, b);
    if (labels.some((l) => l.replace(/^[+−] /, "") !== "result")) connect(b, a);
  }
  seen.add(root);
  for (const id of seen) for (const to of next.get(id) ?? []) seen.add(to);
  seen.delete(root);
  return seen;
}

export function edgeTint(label: string) {
  const added = /(^|, )\+ /.test(label),
    removed = /(^|, )− /.test(label);
  return added && removed
    ? "#d4adff"
    : added
      ? "#54deb9"
      : removed
        ? "#ff8497"
        : undefined;
}
