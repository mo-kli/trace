import type { FileInfo } from "./model";
export type Link = { from: number; to: number; label: string };
export function atBase(files: FileInfo[]) {
  return files.map((f) =>
    f.status === "Added"
      ? { ...f, status: "Deleted" }
      : f.status === "Deleted"
        ? { ...f, status: "Unchanged" }
        : f.prior
          ? { ...f, ...f.prior, symbols: f.before }
          : f,
  );
}
export function compareEdges(left: Link[][], right: Link[][]) {
  function collect(edges: Link[][]) {
    const result = new Map<string, Link>();
    edges.forEach((list, i) =>
      list.forEach((e) => {
        if (i === e.from) result.set(JSON.stringify([i, e.to, e.label]), e);
      }),
    );
    return result;
  }
  const a = collect(left),
    b = collect(right);
  return [...a]
    .filter(([k]) => !b.has(k))
    .map(([, e]) => ({ ...e, delta: "−" }))
    .concat(
      [...b].filter(([k]) => !a.has(k)).map(([, e]) => ({ ...e, delta: "+" })),
    );
}
