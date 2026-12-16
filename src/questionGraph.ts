import type { ReviewQuestion } from "./groups";
import type { Feature, Unit } from "./features";
import type { FileInfo } from "./model";

// Keep the exact requested line even if multiple checks touch one function.
export function questionGraph(
  questions: ReviewQuestion[],
  rows: Feature[],
  files: FileInfo[],
  hidden: Set<number>,
) {
  const byFile = new Map<number, Unit[]>();
  for (const u of new Set(rows.flatMap((r) => [r.anchor, ...r.support]))) {
    if (!byFile.has(u.file)) byFile.set(u.file, []);
    byFile.get(u.file)!.push(u);
  }
  const targets = new Map<string, Unit>();
  const result: Feature[] = [];
  questions.forEach((q, k) => {
    const support = new Set<Unit>();
    for (const { id, line } of q.items) {
      if (hidden.has(id)) continue;
      const key = id + ":" + line;
      if (!targets.has(key)) {
        const f = files[id];
        const sym = line
          ? f.symbols
              .filter((s) => s.line <= line && (s.end ?? s.line) >= line)
              .at(-1)
          : undefined;
        const hit = line
          ? byFile.get(id)?.find((u) => u.add && u.line === line)
          : undefined;
        const [a, d] = f.stats ?? ["0", "0"];
        targets.set(key, {
          module: "",
          scope: hit?.scope ?? "",
          file: id,
          name: hit?.name ?? sym?.name ?? f.path.split("/").pop()!,
          kind:
            hit?.kind ??
            (sym?.kind === "Function" ? "Function" : line ? "Line" : "File"),
          line,
          offset: hit?.offset ?? 0,
          add: hit?.add ?? (line ? 0 : Number(a) || 0),
          del: hit?.del ?? (line ? 0 : Number(d) || 0),
          sample:
            hit?.sample ??
            sym?.signature ??
            (line ? "Open source" : "Open file"),
          refs: [],
          edited: new Set(),
        });
      }
      support.add(targets.get(key)!);
    }
    if (!support.size) return;
    const anchor: Unit = {
      file: -1,
      question: k,
      name: q.title,
      kind: "Question",
      scope: "",
      module: "",
      sample: q.check,
      line: 0,
      offset: 0,
      add: 0,
      del: 0,
      edited: new Set(),
      refs: [],
    };
    result.push({ anchor, support: [...support], edited: support });
  });
  return result;
}
