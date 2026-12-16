import type { Feature } from "./features";
import type { FileInfo } from "./model";
import type { Link } from "./architecture";
export function featureMap(rows: Feature[], files: FileInfo[]) {
  const units = [...new Set(rows.flatMap((r) => [r.anchor, ...r.support]))];
  const ids = new Map(units.map((u, i) => [u, i]));
  const links: Link[][] = units.map(() => []);
  const nodes: FileInfo[] = units.map((u) => ({
    path: files[u.file]?.path ?? u.name,
    status: files[u.file]?.status ?? "Modified",
    stats: [String(u.add), String(u.del)],
    symbols: [],
    before: [],
    topics: [],
    calls: [],
    signals:
      u.kind === "Function" || u.kind === "Question" ? ["Decision logic"] : [],
  }));
  for (const r of rows)
    for (const u of r.support) {
      const from = ids.get(r.anchor)!,
        to = ids.get(u)!;
      const edge = {
        from,
        to,
        label: r.edited.has(u) ? "reference" : "context",
      };
      links[from].push(edge);
      links[to].push(edge);
    }
  return {
    units,
    links,
    nodes,
    cluster: { members: units.map((_, i) => i), number: 0 },
  };
}
