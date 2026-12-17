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
  score: number;
};
function methods(symbols: Sym[]) {
  const table = new Map<string, { name: string; s: Sym }>(),
    counts = new Map<string, number>(),
    stack: Sym[] = [];
  for (const s of symbols) {
    while (stack.length && (stack.at(-1)!.end ?? 0) < s.line) stack.pop();
    if (s.kind === "Class") {
      stack.push(s);
      continue;
    }
    if (s.kind !== "Function") continue;
    const name = [...stack.map((c) => c.name), s.name].join(".");
    const ordinal = counts.get(name) ?? 0;
    counts.set(name, ordinal + 1);
    table.set(name + "#" + ordinal, { s, name });
  }
  return table;
}
export function logicEdits(f: FileInfo, file: number, reach: number) {
  if (!f.stats) return [];
  const old = methods(f.status === "Deleted" ? f.symbols : f.before);
  const next = methods(f.status === "Deleted" ? [] : f.symbols);
  const edits: Edit[] = [];
  const penalty = /(^|\/)(tests?|vendor|generated)\/|(^|\/)test_|_test\./i.test(
    f.path,
  )
    ? 50
    : 0;
  for (const key of new Set([...old.keys(), ...next.keys()])) {
    const a = old.get(key)?.s,
      b = next.get(key)?.s;
    if (a && b && a.bodyId === b.bodyId && a.signature === b.signature)
      continue;
    const name = (next.get(key) ?? old.get(key))!.name;
    function add(kind: Edit["kind"], prior?: Fact, current?: Fact) {
      const sources = Math.max(
        prior?.inputs.length ?? 0,
        current?.inputs.length ?? 0,
      );
      const score =
        { Decision: 90, Combine: 85, Output: 60, Signature: 50, Body: 20 }[
          kind
        ] +
        Math.min(12, sources * 4) +
        Math.min(12, Math.log2(1 + reach) * 3) +
        (a && b ? 8 : 0) -
        penalty;
      edits.push({
        name,
        file,
        prior,
        current,
        kind,
        oldStart: a?.line,
        start: b?.line,
        score,
      });
    }
    const start = edits.length;
    const signature = (s?: Sym): Fact | undefined =>
      s && { line: s.line, text: s.signature, inputs: [], kind: "Output" };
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
      a.bodyId !== b.bodyId &&
      !f.signals?.includes("Same syntax tree")
    )
      add("Body", undefined, signature(b));
  }
  return edits;
}
export function rankLogic(
  files: FileInfo[],
  ids: number[],
  links: { to: number }[][],
) {
  const ranked = ids
    .flatMap((i) =>
      logicEdits(files[i], i, links[i].filter((e) => e.to === i).length),
    )
    .sort((a, b) => b.score - a.score || a.file - b.file);
  const first = new Map<number, Edit>();
  for (const e of ranked) if (!first.has(e.file)) first.set(e.file, e);
  return { ranked, first };
}
