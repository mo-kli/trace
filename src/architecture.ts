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

// Restrict to inbound calls/imports and outbound ROS message links. A match is
// a lead for the reviewer, not proof of a breaking change.
export function consumers(
  files: FileInfo[],
  before: Link[][],
  after: Link[][],
  i: number,
) {
  const f = files[i];
  if (!f.stats || f.status === "Added") return [];
  const current = new Set(
    f.status === "Deleted"
      ? []
      : f.symbols.map((s) => s.name + " " + s.signature),
  );
  const changed = (f.status === "Deleted" ? f.symbols : f.before).filter(
    (s) => !current.has(s.name + " " + s.signature),
  );
  if (!changed.length) return [];
  const names = new Set(changed.map((s) => s.name.split("::").pop() + "()"));
  const result = new Map<number, string>();
  for (const e of [...before[i], ...after[i]]) {
    const other = e.from === i ? e.to : e.from;
    if (files[other].status !== "Unchanged") continue;
    if (
      f.path.endsWith(".msg") ||
      (e.to === i &&
        (names.has(e.label) || /import|include|header/.test(e.label)))
    )
      result.set(other, e.label);
  }
  return [...result];
}

// Preserve both revisions for graph rendering without changing the review index.
export function diffLinks(
  before: Link[][],
  after: Link[][],
  hidden: Set<number>,
) {
  return after.map((list, i) => {
    if (hidden.has(i)) return [];
    const key = (e: Link) => e.from + "-" + e.to + " " + e.label;
    const prior = new Map(
      before[i]
        .filter((e) => !hidden.has(e.from) && !hidden.has(e.to))
        .map((e) => [key(e), e]),
    );
    const result = list
      .filter((e) => !hidden.has(e.from) && !hidden.has(e.to))
      .map((e) => (prior.delete(key(e)) ? e : { ...e, label: "+ " + e.label }));
    for (const e of prior.values())
      result.push({ ...e, label: "− " + e.label });
    return result;
  });
}
